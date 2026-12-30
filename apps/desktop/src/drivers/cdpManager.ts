import WebSocket from 'ws';
import log from 'electron-log';
import { fetchLocalDevToolsWsEndpoint } from './cdpDiscoveryClient.js';
import {
    ensureDefaultGoogleSearchOnConnection,
    ensureStartupUrlOnConnection,
} from './cdpBootstrapOps.js';
import {
    fetchDebugTargetsForPort,
    focusWindowForPort as focusWindowForPortOp,
    getBrowserCookiesForPort,
    runWithEphemeralBrowserClient,
    setBrowserCookiesForPort,
    setWindowBoundsForPort as setWindowBoundsForPortOp,
    setWindowStateForPort as setWindowStateForPortOp,
    typeHumanPlanForPort as typeHumanPlanForPortOp,
    type EphemeralCdpCall,
    type HumanTypingKeyStepSpec,
    type HumanTypingPlanPayload,
    type HumanTypingStep,
} from './cdpEphemeralOps.js';

export type {
    HumanTypingKeyStepSpec,
    HumanTypingStep,
    HumanTypingPlanPayload,
};

export interface StartupGateController {
    isReleased: () => boolean;
    release: () => number;
    dropHeldAndRelease: () => { droppedCount: number };
}

// CDP 连接信息
interface CDPConnection {
    ws: WebSocket;
    debugUrl: string;
    debugPort: number;
    envId: string;
    browserPID: number | null;
    connected: boolean;
    autoAttachEnabled: boolean;
    autoAttachPromise: Promise<void> | null;
    manualDisconnect: boolean;
    reconnectAttempts: number;
    reconnectTimer: NodeJS.Timeout | null;
    onDisconnect: () => void;
    isProfileAlive?: () => Promise<boolean>;
}

// 跟踪已附加的页面 session
interface AttachedSession {
    sessionId: string;
    targetId: string;
    type: string;
    url: string;
    injected: boolean;
}

interface PendingResponse {
    resolve: (msg: Record<string, unknown> | null) => void;
    timer: NodeJS.Timeout;
    envId: string;
    sessionId?: string;
}

interface ProfileCdpRuntime {
    connection: CDPConnection | null;
    timezone?: string;
    locale?: string;
    geolocation?: { latitude: number; longitude: number; accuracy: number };
    sessions: Map<string, AttachedSession>;
    injectionTasks: Set<Promise<void>>;
    parkedStartupTabs: Map<
        string,
        { targetUrl: string; wasPreCommitted: boolean }
    >;
}

// CDP 管理器类
export class CDPManager {
    private runtimes: Map<string, ProfileCdpRuntime> = new Map();
    private pendingResponses: Map<number, PendingResponse> = new Map();
    private messageId = 0;

    private readonly MAX_RECONNECT_ATTEMPTS = 3;
    private readonly MAX_ALIVE_RECONNECT_ATTEMPTS = 12;
    private readonly BASE_RECONNECT_DELAY = 1000;

    private getOrCreateRuntime(envId: string): ProfileCdpRuntime {
        let runtime = this.runtimes.get(envId);
        if (!runtime) {
            runtime = {
                connection: null,
                sessions: new Map(),
                injectionTasks: new Set(),
                parkedStartupTabs: new Map(),
            };
            this.runtimes.set(envId, runtime);
        }
        return runtime;
    }

    private getConnection(envId: string): CDPConnection | null {
        return this.runtimes.get(envId)?.connection ?? null;
    }

    /**
     * 获取 WebSocket 调试 URL
     */
    private async getBrowserWebSocketUrl(port: number): Promise<string | null> {
        return fetchLocalDevToolsWsEndpoint(port, 2000);
    }

    /**
     * 发送 CDP 命令并等待响应（带超时自动清理，避免 pendingResponses 泄漏）
     */
    private sendCommand(
        envId: string,
        ws: WebSocket,
        method: string,
        params: Record<string, unknown> = {},
        sessionId?: string,
        timeoutMs = 1500,
    ): Promise<Record<string, unknown> | null> {
        if (ws.readyState !== WebSocket.OPEN) {
            return Promise.resolve(null);
        }

        const id = ++this.messageId;
        const payload: Record<string, unknown> = { id, method, params };
        if (sessionId) {
            payload.sessionId = sessionId;
        }

        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                this.pendingResponses.delete(id);
                resolve(null);
            }, timeoutMs);

            this.pendingResponses.set(id, { resolve, timer, envId, sessionId });

            try {
                ws.send(JSON.stringify(payload));
            } catch (err) {
                clearTimeout(timer);
                this.pendingResponses.delete(id);
                log.warn(`[CDP] 命令发送失败: ${method} (${err})`);
                resolve(null);
            }
        });
    }

    private clearPendingForSession(envId: string, sessionId: string): void {
        for (const [id, entry] of this.pendingResponses.entries()) {
            if (entry.envId === envId && entry.sessionId === sessionId) {
                clearTimeout(entry.timer);
                this.pendingResponses.delete(id);
                entry.resolve(null);
            }
        }
    }

    private clearPendingForEnv(envId: string): void {
        for (const [id, entry] of this.pendingResponses.entries()) {
            if (entry.envId === envId) {
                clearTimeout(entry.timer);
                this.pendingResponses.delete(id);
                entry.resolve(null);
            }
        }
    }

    private shouldEnableOverrides(envId: string): boolean {
        const runtime = this.runtimes.get(envId);
        if (!runtime) return false;
        return Boolean(
            runtime.timezone || runtime.locale || runtime.geolocation,
        );
    }

    /**
     * 仅在需要首帧前注入时区/语言（系统 Chrome）时启用 waitForDebuggerOnStart；
     * C++ 指纹内核仅覆盖 Geolocation 时无需暂停目标，避免运行中途挂起 Gmail 等重度应用的 iframe/SW。
     */
    private shouldPauseOnAutoAttach(envId: string): boolean {
        const runtime = this.runtimes.get(envId);
        if (!runtime) return false;
        return Boolean(runtime.timezone || runtime.locale);
    }

    private trackInjectionTask(envId: string, task: Promise<void>): void {
        const runtime = this.getOrCreateRuntime(envId);
        runtime.injectionTasks.add(task);
        void task.finally(() => {
            runtime.injectionTasks.delete(task);
        });
    }

    private async awaitPendingInjections(envId: string): Promise<void> {
        const tasks = this.runtimes.get(envId)?.injectionTasks;
        if (!tasks || tasks.size === 0) return;
        await Promise.allSettled(Array.from(tasks));
    }

    /**
     * 尝试重连 CDP；若提供 isProfileAlive，则在浏览器确认仍存活时继续指数退避重连，
     * 防止因短暂卡顿误判浏览器已关闭。
     */
    private async attemptReconnect(
        envId: string,
        debugPort: number,
        onDisconnect: () => void,
    ): Promise<void> {
        const connection = this.getConnection(envId);
        if (!connection || connection.manualDisconnect) return;

        const wsUrl = await this.getBrowserWebSocketUrl(debugPort);
        if (wsUrl) {
            if (!this.getConnection(envId) || connection.manualDisconnect) return;
            this.createWebSocketConnection(
                envId,
                debugPort,
                wsUrl,
                onDisconnect,
                connection.isProfileAlive,
            );
            return;
        }

        // DevTools 端点暂不可达：先用本地文件锁/端口快速确认浏览器是否真的已退出
        let stillAlive = false;
        if (connection.isProfileAlive) {
            try {
                stillAlive = await connection.isProfileAlive();
            } catch {
                stillAlive = false;
            }
        }

        const maxAttempts = stillAlive
            ? this.MAX_ALIVE_RECONNECT_ATTEMPTS
            : this.MAX_RECONNECT_ATTEMPTS;

        if ((!stillAlive && connection.isProfileAlive) || connection.reconnectAttempts >= maxAttempts) {
            this.clearPendingForEnv(envId);
            const runtime = this.runtimes.get(envId);
            if (runtime) {
                runtime.connection = null;
                runtime.sessions.clear();
            }
            onDisconnect();
            return;
        }

        connection.reconnectAttempts += 1;
        const delay = Math.min(
            5000,
            this.BASE_RECONNECT_DELAY * Math.pow(1.5, connection.reconnectAttempts - 1),
        );
        if (connection.reconnectTimer) clearTimeout(connection.reconnectTimer);
        connection.reconnectTimer = setTimeout(() => {
            void this.attemptReconnect(envId, debugPort, onDisconnect);
        }, delay);
    }

    /**
     * 创建 WebSocket 连接
     */
    private createWebSocketConnection(
        envId: string,
        debugPort: number,
        wsUrl: string,
        onDisconnect: () => void,
        isProfileAlive?: () => Promise<boolean>,
    ): void {
        const ws = new WebSocket(wsUrl);

        const runtime = this.getOrCreateRuntime(envId);
        let connection = runtime.connection;
        if (!connection) {
            connection = {
                ws,
                debugUrl: wsUrl,
                debugPort,
                envId,
                browserPID: null,
                connected: false,
                autoAttachEnabled: false,
                autoAttachPromise: null,
                manualDisconnect: false,
                reconnectAttempts: 0,
                reconnectTimer: null,
                onDisconnect,
                isProfileAlive,
            };
            runtime.connection = connection;
        } else {
            connection.ws = ws;
            connection.debugUrl = wsUrl;
            connection.autoAttachEnabled = false;
            connection.autoAttachPromise = null;
            connection.manualDisconnect = false;
            connection.isProfileAlive = isProfileAlive ?? connection.isProfileAlive;
        }

        ws.on('open', () => {
            if (!connection || connection.ws !== ws) return;
            connection.connected = true;
            connection.reconnectAttempts = 0;

            if (this.shouldEnableOverrides(envId)) {
                void this.enableAutoAttach(envId, ws);
            }
        });

        ws.on('message', (data) => {
            try {
                const message = JSON.parse(data.toString());

                if (message.id) {
                    const entry = this.pendingResponses.get(message.id);
                    if (entry) {
                        clearTimeout(entry.timer);
                        this.pendingResponses.delete(message.id);
                        entry.resolve(message);
                    }
                }

                if (message.method) {
                    this.handleCDPEvent(envId, message.method, message.params, ws);
                }
            } catch {
                /* ignore malformed CDP frame */
            }
        });

        ws.on('close', () => {
            if (!connection || connection.ws !== ws) return;
            connection.connected = false;
            connection.autoAttachEnabled = false;
            connection.autoAttachPromise = null;
            this.clearPendingForEnv(envId);

            if (connection.manualDisconnect) return;

            if (connection.reconnectTimer) clearTimeout(connection.reconnectTimer);
            connection.reconnectTimer = setTimeout(() => {
                void this.attemptReconnect(envId, debugPort, onDisconnect);
            }, this.BASE_RECONNECT_DELAY);
        });

        ws.on('error', () => {
            /* close 事件会统一处理 */
        });
    }

    /**
     * 在 browser-level WebSocket 上启用 Target.setAutoAttach（幂等去重）
     */
    private enableAutoAttach(envId: string, ws: WebSocket): Promise<void> {
        const connection = this.getConnection(envId);
        if (!connection || connection.ws !== ws || ws.readyState !== WebSocket.OPEN) {
            return Promise.resolve();
        }
        if (connection.autoAttachEnabled && connection.autoAttachPromise) {
            return connection.autoAttachPromise;
        }

        connection.autoAttachEnabled = true;
        const waitForDebuggerOnStart = this.shouldPauseOnAutoAttach(envId);
        const autoAttachParams: Record<string, unknown> = {
            autoAttach: true,
            waitForDebuggerOnStart,
            flatten: true,
            // 显式排除 service_worker / browser / tab，彻底避免暂停 Gmail 等重度 SW 应用的 ServiceWorker
            filter: [
                { type: 'browser', exclude: true },
                { type: 'tab', exclude: true },
                { type: 'service_worker', exclude: true },
                {},
            ],
        };
        const promise = this.sendCommand(
            envId,
            ws,
            'Target.setAutoAttach',
            autoAttachParams,
            undefined,
            2000,
        ).then(async (resp) => {
            if (resp && 'error' in resp && resp.error) {
                // 兼容不支持 filter 参数的旧版 Chromium：回退不带 filter 再试一次
                const fallbackResp = await this.sendCommand(
                    envId,
                    ws,
                    'Target.setAutoAttach',
                    {
                        autoAttach: true,
                        waitForDebuggerOnStart,
                        flatten: true,
                    },
                    undefined,
                    2000,
                );
                if (
                    fallbackResp &&
                    'error' in fallbackResp &&
                    fallbackResp.error
                ) {
                    if (this.getConnection(envId)?.ws === ws) {
                        connection.autoAttachEnabled = false;
                    }
                    log.warn(
                        `[CDP] Target.setAutoAttach 返回错误:`,
                        fallbackResp.error,
                    );
                } else {
                    log.info(
                        `[CDP] 已启用 Target.setAutoAttach (compat): ${envId.substring(0, 8)}`,
                    );
                }
            } else {
                log.info(
                    `[CDP] 已启用 Target.setAutoAttach: ${envId.substring(0, 8)}`,
                );
            }
        });

        connection.autoAttachPromise = promise;
        return promise;
    }

    /**
     * 等待 browser-level WebSocket 真正进入 open 状态
     */
    private async waitForConnectionOpen(envId: string, timeoutMs = 3000): Promise<boolean> {
        const deadline = Date.now() + timeoutMs;

        while (Date.now() < deadline) {
            const connection = this.getConnection(envId);
            if (connection?.connected) {
                return true;
            }
            await new Promise((resolve) => setTimeout(resolve, 25));
        }

        return false;
    }

    /**
     * 连接到 Chrome CDP
     */
    public async connect(
        envId: string,
        debugPort: number,
        onDisconnect: () => void,
        isProfileAlive?: () => Promise<boolean>,
    ): Promise<boolean> {
        try {
            const wsUrl = await this.getBrowserWebSocketUrl(debugPort);
            if (!wsUrl) return false;
            this.createWebSocketConnection(envId, debugPort, wsUrl, onDisconnect, isProfileAlive);
            return await this.waitForConnectionOpen(envId);
        } catch {
            return false;
        }
    }

    /**
     * 在 CDP 建连前预注册环境的原生 V8/Blink Emulation 覆盖配置（零 JS Hook）。
     */
    public primeEnvironment(
        envId: string,
        options: {
            timezone?: string;
            locale?: string;
            geolocation?: {
                latitude: number;
                longitude: number;
                accuracy?: number;
            };
        },
    ): void {
        const runtime = this.getOrCreateRuntime(envId);
        if (options.timezone) {
            runtime.timezone = options.timezone;
        } else {
            delete runtime.timezone;
        }

        if (options.locale) {
            runtime.locale = options.locale;
        } else {
            delete runtime.locale;
        }

        if (
            options.geolocation &&
            Number.isFinite(options.geolocation.latitude) &&
            Number.isFinite(options.geolocation.longitude)
        ) {
            runtime.geolocation = {
                latitude: options.geolocation.latitude,
                longitude: options.geolocation.longitude,
                accuracy:
                    typeof options.geolocation.accuracy === 'number' &&
                    options.geolocation.accuracy > 0
                        ? options.geolocation.accuracy
                        : 100,
            };
        } else {
            delete runtime.geolocation;
        }
    }

    /**
     * 处理 CDP 事件
     */
    private handleCDPEvent(
        envId: string,
        method: string,
        params: Record<string, unknown> | undefined,
        ws: WebSocket,
    ): void {
        if (method === 'Inspector.targetCrashed') {
            log.warn(`浏览器崩溃: ${envId.substring(0, 8)}`);
        }

        if (method === 'Target.attachedToTarget') {
            const targetInfo = params?.targetInfo as
                | { targetId?: string; type?: string; url?: string }
                | undefined;
            const sessionId = params?.sessionId as string | undefined;
            const waitingForDebugger = Boolean(params?.waitingForDebugger);

            if (targetInfo && sessionId) {
                const targetType = targetInfo.type || 'other';
                const runtime = this.getOrCreateRuntime(envId);
                runtime.sessions.set(sessionId, {
                    sessionId,
                    targetId: targetInfo.targetId || '',
                    type: targetType,
                    url: targetInfo.url || '',
                    injected: false,
                });

                if (targetType === 'page' || targetType === 'iframe') {
                    if (this.shouldEnableOverrides(envId)) {
                        log.info(
                            `[CDP] 页面已附加，施加原生覆盖: ${targetInfo.url?.substring(0, 60) || 'new tab'} (session: ${sessionId.substring(0, 8)})`,
                        );
                        this.trackInjectionTask(
                            envId,
                            this.injectToSession(
                                envId,
                                sessionId,
                                ws,
                                waitingForDebugger,
                            ).then(() => undefined),
                        );
                    } else if (waitingForDebugger) {
                        this.resumeTarget(ws, sessionId);
                    }
                } else if (
                    (targetType === 'worker' || targetType === 'shared_worker') &&
                    (runtime.timezone || runtime.locale)
                ) {
                    // 同步覆盖 Dedicated / Shared Web Worker 的 V8 引擎时区与语言区域
                    //（ServiceWorker 宿主不支持 Emulation 域，避免拦截暂停导致 Gmail 等重度 SW 应用卡加载屏）
                    this.trackInjectionTask(
                        envId,
                        this.injectTimezoneToWorker(envId, sessionId, ws, waitingForDebugger),
                    );
                } else if (waitingForDebugger) {
                    this.resumeTarget(ws, sessionId);
                }
            }
        }

        if (method === 'Target.detachedFromTarget') {
            const sessionId = params?.sessionId as string | undefined;
            if (sessionId) {
                this.clearPendingForSession(envId, sessionId);
                this.runtimes.get(envId)?.sessions.delete(sessionId);
            }
        }
    }

    private isEmulationCommandAcked(
        resp: Record<string, unknown> | null,
    ): boolean {
        if (!resp) return false;
        if (!('error' in resp && resp.error)) return true;
        const errMsg = String(
            (resp.error as { message?: unknown } | undefined)?.message || '',
        );
        // Blink's process-wide TimeZoneController returns this when a sibling frame/worker
        // in the same RendererProcess already activated the timezone override.
        return errMsg.includes('Timezone override is already in effect');
    }

    /**
     * 对 Worker 目标施加 V8 时区覆盖并在确认响应后立即恢复执行
     */
    private async injectTimezoneToWorker(
        envId: string,
        sessionId: string,
        ws: WebSocket,
        waitingForDebugger: boolean,
    ): Promise<void> {
        try {
            const runtime = this.runtimes.get(envId);
            const timezone = runtime?.timezone;
            const locale = runtime?.locale;
            const tasks: Array<Promise<Record<string, unknown> | null>> = [];
            if (timezone) {
                tasks.push(
                    this.sendCommand(
                        envId,
                        ws,
                        'Emulation.setTimezoneOverride',
                        { timezoneId: timezone },
                        sessionId,
                        4500,
                    ),
                );
            }
            if (locale) {
                tasks.push(
                    this.sendCommand(
                        envId,
                        ws,
                        'Emulation.setLocaleOverride',
                        { locale },
                        sessionId,
                        4500,
                    ),
                );
            }
            if (tasks.length > 0) {
                await Promise.all(tasks);
            }
        } finally {
            if (waitingForDebugger) {
                this.resumeTarget(ws, sessionId);
            }
        }
    }

    /**
     * 向指定 session 施加纯原生 V8/Blink Emulation 覆盖（零 JS Hook），等待全部命令 ACK 后再恢复执行
     */
    private async injectToSession(
        envId: string,
        sessionId: string,
        ws: WebSocket,
        waitingForDebugger: boolean,
    ): Promise<boolean> {
        const runtime = this.runtimes.get(envId);
        const timezone = runtime?.timezone;
        const locale = runtime?.locale;
        const geolocation = runtime?.geolocation;

        const cmds: Array<{ method: string; params: Record<string, unknown> }> = [];

        if (timezone) {
            cmds.push({
                method: 'Emulation.setTimezoneOverride',
                params: { timezoneId: timezone },
            });
        }

        if (locale) {
            cmds.push({
                method: 'Emulation.setLocaleOverride',
                params: { locale },
            });
        }

        if (geolocation) {
            cmds.push({
                method: 'Emulation.setGeolocationOverride',
                params: {
                    latitude: geolocation.latitude,
                    longitude: geolocation.longitude,
                    accuracy: geolocation.accuracy,
                },
            });
        }

        let allAcked = true;
        try {
            if (cmds.length > 0) {
                const responses = await Promise.all(
                    cmds.map((cmd) =>
                        this.sendCommand(
                            envId,
                            ws,
                            cmd.method,
                            cmd.params,
                            sessionId,
                            4500,
                        ),
                    ),
                );
                allAcked = responses.every((resp) =>
                    this.isEmulationCommandAcked(resp),
                );
            }
        } finally {
            if (waitingForDebugger) {
                this.resumeTarget(ws, sessionId);
            }
        }

        const session = this.runtimes.get(envId)?.sessions.get(sessionId);
        if (!session) {
            return true;
        }
        if (!allAcked) {
            if (!session.injected) {
                session.injected = false;
                log.warn(
                    `[CDP] 原生 Emulation 命令未完全确认 (session ${sessionId.substring(0, 8)})`,
                );
            }
            return session.injected;
        }

        session.injected = true;
        log.info(
            `[CDP] 已施加 ${cmds.length} 条原生 Emulation 命令到 session ${sessionId.substring(0, 8)}`,
        );
        return true;
    }

    /**
     * 恢复被 waitForDebuggerOnStart 暂停的目标
     */
    private resumeTarget(ws: WebSocket, sessionId: string): void {
        if (ws.readyState !== WebSocket.OPEN) return;
        try {
            ws.send(
                JSON.stringify({
                    id: ++this.messageId,
                    sessionId,
                    method: 'Runtime.runIfWaitingForDebugger',
                    params: {},
                }),
            );
        } catch (err) {
            log.warn(`[CDP] 恢复目标失败: ${err}`);
        }
    }

    /**
     * 优雅关闭浏览器（通过 CDP Browser.close，快速落盘并释放 lockfile）
     */
    public async closeBrowser(envId: string): Promise<boolean> {
        const connection = this.getConnection(envId);
        if (!connection || !connection.connected || connection.ws.readyState !== WebSocket.OPEN) {
            return false;
        }
        try {
            const resp = await this.sendCommand(envId, connection.ws, 'Browser.close', {}, undefined, 1000);
            return resp !== null;
        } catch {
            return false;
        }
    }

    /**
     * 断开 CDP 连接
     */
    public disconnect(envId: string): void {
        const connection = this.getConnection(envId);
        if (connection) {
            connection.manualDisconnect = true;
            if (connection.reconnectTimer) {
                clearTimeout(connection.reconnectTimer);
                connection.reconnectTimer = null;
            }
            try {
                connection.ws.close();
            } catch {
                /* ignore */
            }
        }

        this.clearPendingForEnv(envId);
        this.runtimes.delete(envId);
    }

    /**
     * 通过 CDP 设置时区并刷新到所有已有页面/Worker sessions
     */
    public async setTimezone(envId: string, timezone: string): Promise<boolean> {
        const runtime = this.getOrCreateRuntime(envId);
        runtime.timezone = timezone;
        const connection = runtime.connection;
        const sessions = runtime.sessions;
        if (connection?.connected && sessions.size > 0) {
            for (const [sessionId, session] of sessions) {
                if (session.type === 'page' || session.type === 'iframe') {
                    void this.injectToSession(envId, sessionId, connection.ws, false);
                } else if (
                    session.type === 'worker' ||
                    session.type === 'shared_worker'
                ) {
                    void this.injectTimezoneToWorker(envId, sessionId, connection.ws, false);
                }
            }
            return true;
        }
        return this.applyOverrides(envId);
    }

    /**
     * 通过 CDP 设置 Geolocation 经纬度并刷新到所有已有页面 sessions
     */
    public async setGeolocation(
        envId: string,
        geolocation: { latitude: number; longitude: number; accuracy?: number },
    ): Promise<boolean> {
        if (
            !Number.isFinite(geolocation.latitude) ||
            !Number.isFinite(geolocation.longitude)
        ) {
            return false;
        }
        const runtime = this.getOrCreateRuntime(envId);
        runtime.geolocation = {
            latitude: geolocation.latitude,
            longitude: geolocation.longitude,
            accuracy:
                typeof geolocation.accuracy === 'number' &&
                geolocation.accuracy > 0
                    ? geolocation.accuracy
                    : 100,
        };
        const connection = runtime.connection;
        const sessions = runtime.sessions;
        if (connection?.connected && sessions.size > 0) {
            for (const [sessionId, session] of sessions) {
                if (session.type === 'page' || session.type === 'iframe') {
                    void this.injectToSession(envId, sessionId, connection.ws, false);
                }
            }
            return true;
        }
        return this.applyOverrides(envId);
    }

    /**
     * 在运行中的环境里新建标签页打开指定 URL
     */
    public async openUrl(envId: string, url: string): Promise<boolean> {
        const connection = this.getConnection(envId);
        if (
            !connection ||
            !connection.connected ||
            connection.ws.readyState !== WebSocket.OPEN
        ) {
            return false;
        }
        try {
            const resp = await this.sendCommand(
                envId,
                connection.ws,
                'Target.createTarget',
                { url },
                undefined,
                2000,
            );
            return Boolean(resp && !('error' in resp && resp.error));
        } catch {
            return false;
        }
    }

    /**
     * 在启动闸门关闭期间，先将所有 pre-CDP 恢复或首开的 HTTP(S) 页面通过 Browser 侧 PageHandler
     * 中止并切到 about:blank，解除后台恢复标签页在挂起代理连接或 SessionRestore 队列上的死锁，
     * 使 Blink 主线程立即就绪并确认原生时区与语言覆盖。
     */
    private async parkPreGateHttpSessions(
        envId: string,
        ws: WebSocket,
    ): Promise<void> {
        const runtime = this.runtimes.get(envId);
        const sessions = runtime?.sessions;
        if (!runtime || !sessions || sessions.size === 0) return;

        const parkedMap = runtime.parkedStartupTabs;

        const pageSessions = Array.from(sessions.values()).filter(
            (s) => s.type === 'page' && !parkedMap.has(s.sessionId),
        );
        if (pageSessions.length === 0) return;

        const toPark: Array<{
            session: AttachedSession;
            targetUrl: string;
            wasPreCommitted: boolean;
        }> = [];

        await Promise.all(
            pageSessions.map(async (session) => {
                let committedHref = '';
                // Only probe Runtime.evaluate before parking if Blink already responded on this session;
                // otherwise an uncached restored background tab blocked on the closed gate would stall in Blink.
                if (session.injected) {
                    try {
                        const resp = await this.sendCommand(
                            envId,
                            ws,
                            'Runtime.evaluate',
                            {
                                expression: 'location.href',
                                returnByValue: true,
                            },
                            session.sessionId,
                            400,
                        );
                        const val = (
                            resp?.result as
                                | { result?: { value?: unknown } }
                                | undefined
                        )?.result?.value;
                        if (typeof val === 'string') {
                            committedHref = val;
                        }
                    } catch {
                        committedHref = '';
                    }
                }

                const isPreCommittedHttp = /^https?:\/\//i.test(committedHref);
                let targetUrl = isPreCommittedHttp
                    ? committedHref
                    : /^https?:\/\//i.test(session.url || '')
                      ? session.url
                      : '';

                if (!targetUrl && session.targetId) {
                    const infoResp = await this.sendCommand(
                        envId,
                        ws,
                        'Target.getTargetInfo',
                        { targetId: session.targetId },
                        undefined,
                        800,
                    );
                    const liveUrl = (
                        infoResp?.result as
                            | { targetInfo?: { url?: unknown } }
                            | undefined
                    )?.targetInfo?.url;
                    if (
                        typeof liveUrl === 'string' &&
                        /^https?:\/\//i.test(liveUrl)
                    ) {
                        targetUrl = liveUrl;
                    }
                }

                if (targetUrl) {
                    toPark.push({
                        session,
                        targetUrl,
                        wasPreCommitted: isPreCommittedHttp,
                    });
                }
            }),
        );

        if (toPark.length === 0) return;

        await Promise.allSettled(
            toPark.map(async ({ session, targetUrl, wasPreCommitted }) => {
                parkedMap.set(session.sessionId, {
                    targetUrl,
                    wasPreCommitted,
                });
                session.url = 'about:blank';
                this.clearPendingForSession(envId, session.sessionId);

                await this.sendCommand(
                    envId,
                    ws,
                    'Page.stopLoading',
                    {},
                    session.sessionId,
                    800,
                );
                await this.sendCommand(
                    envId,
                    ws,
                    'Page.navigate',
                    { url: 'about:blank' },
                    session.sessionId,
                    2000,
                );
                const blankDeadline = Date.now() + 800;
                while (Date.now() < blankDeadline) {
                    const check = await this.sendCommand(
                        envId,
                        ws,
                        'Runtime.evaluate',
                        { expression: 'location.href', returnByValue: true },
                        session.sessionId,
                        300,
                    );
                    const cur = (
                        check?.result as
                            | { result?: { value?: unknown } }
                            | undefined
                    )?.result?.value;
                    if (cur === 'about:blank') break;
                    await new Promise((r) => setTimeout(r, 20));
                }
                if (this.shouldEnableOverrides(envId)) {
                    await this.injectToSession(
                        envId,
                        session.sessionId,
                        ws,
                        false,
                    );
                }
            }),
        );
    }

    /**
     * 应用当前环境已缓存的原生 V8/Blink Emulation 覆盖到现有页面和后续页面。
     */
    public async applyOverrides(
        envId: string,
        options?: { parkPreGateHttpTabs?: boolean },
    ): Promise<boolean> {
        try {
            const connection = this.getConnection(envId);
            if (!connection || !connection.connected) {
                log.warn(`CDP 连接不存在，无法应用覆盖: ${envId.substring(0, 8)}`);
                return false;
            }

            if (!this.shouldEnableOverrides(envId)) {
                return true;
            }

            const ws = connection.ws;
            await this.enableAutoAttach(envId, ws);

            // 若已有页面 session 附加则无需盲等；否则短轮询最多 1500ms
            const deadline = Date.now() + 1500;
            let pageSessionCount = this.countPageSessions(envId);
            while (pageSessionCount === 0 && Date.now() < deadline) {
                await new Promise((resolve) => setTimeout(resolve, 30));
                pageSessionCount = this.countPageSessions(envId);
            }

            if (options?.parkPreGateHttpTabs) {
                await this.parkPreGateHttpSessions(envId, ws);
            }

            // 等待所有已附加页面与 Worker 完成原生 Emulation ACK
            await this.awaitPendingInjections(envId);

            // 对尚未确认 ACK 的页面与 iframe session 补发一次确认；若关键时区与语言仍未确认则 Fail-Closed 拒绝放行
            const runtime = this.runtimes.get(envId);
            const sessions = runtime?.sessions;
            if (sessions && sessions.size > 0) {
                const uninjected = Array.from(sessions.values()).filter(
                    (s) =>
                        (s.type === 'page' || s.type === 'iframe') &&
                        !s.injected,
                );
                if (uninjected.length > 0) {
                    await Promise.all(
                        uninjected.map((s) =>
                            this.injectToSession(envId, s.sessionId, ws, false),
                        ),
                    );
                }
                if (this.shouldPauseOnAutoAttach(envId)) {
                    const stillUninjected = Array.from(sessions.values()).some(
                        (s) => s.type === 'page' && !s.injected,
                    );
                    if (stillUninjected) {
                        log.error(
                            `[CDP] 存在未确认时区与语言覆盖的页面 session，拒绝放行: ${envId.substring(0, 8)}`,
                        );
                        return false;
                    }
                }
            }

            pageSessionCount = this.countPageSessions(envId);
            const timezone = runtime?.timezone;
            const locale = runtime?.locale;
            if (pageSessionCount > 0) {
                log.info(
                    `[CDP] 原生 Emulation 覆盖已就绪 (${pageSessionCount} 个页面，零 JS Hook): tz=${timezone || 'none'}, locale=${locale || 'none'}`,
                );
                return true;
            }

            log.warn(`[CDP] 应用覆盖时暂未发现页面 session，后续新标签页仍将自动附加`);
            return true;
        } catch (error) {
            log.error(`CDP 应用覆盖失败:`, error);
            return false;
        }
    }

    /**
     * 在全部恢复标签页完成原生 V8 时区与语言挂载后，安全放行代理启动闸门：
     * - 若没有任何 HTTP(S) 标签页在 CDP 挂载前发起或提交加载，直接放行（0 重载、0 丢包）；
     * - 若存在已停靠到 about:blank 的恢复或抢跑 HTTP(S) 标签页，先物理销毁闸门内全部 pre-CDP 旧连接并打开闸门，
     *   再统一用 Page.navigate 重新加载目标 URL，杜绝跨进程投机渲染帧或离线缓存抢跑泄露宿主机时区。
     */
    public async flushStartupGate(
        envId: string,
        gate: StartupGateController,
    ): Promise<{
        preCommittedCount: number;
        reloadedCount: number;
        droppedCount: number;
        forwardedCount: number;
    }> {
        const runtime = this.runtimes.get(envId);
        if (gate.isReleased()) {
            runtime?.parkedStartupTabs.clear();
            return {
                preCommittedCount: 0,
                reloadedCount: 0,
                droppedCount: 0,
                forwardedCount: 0,
            };
        }

        const connection = runtime?.connection ?? null;
        const sessions = runtime?.sessions;
        if (
            !runtime ||
            !connection ||
            !connection.connected ||
            connection.ws.readyState !== WebSocket.OPEN ||
            !sessions ||
            sessions.size === 0
        ) {
            runtime?.parkedStartupTabs.clear();
            const forwardedCount = gate.release();
            return {
                preCommittedCount: 0,
                reloadedCount: 0,
                droppedCount: 0,
                forwardedCount,
            };
        }

        const ws = connection.ws;
        await this.parkPreGateHttpSessions(envId, ws);

        const parkedEntries = Array.from(runtime.parkedStartupTabs.entries());
        runtime.parkedStartupTabs.clear();

        const restoredEntries = parkedEntries.filter(([sid]) =>
            sessions.has(sid),
        );

        if (restoredEntries.length === 0) {
            const forwardedCount = gate.release();
            log.info(
                `[CDP] 启动闸门已放行（无抢跑 HTTP 标签页）: forwarded=${forwardedCount}`,
            );
            return {
                preCommittedCount: 0,
                reloadedCount: 0,
                droppedCount: 0,
                forwardedCount,
            };
        }

        const preCommittedCount = restoredEntries.filter(
            ([, info]) => info.wasPreCommitted,
        ).length;

        // 等待 Network Service 进程完全处理完旧 Document 与挂起请求的 URLLoader 取消 IPC
        await new Promise((r) => setTimeout(r, 40));

        // 物理销毁闸门内全部 pre-CDP 旧 TCP 连接并打开闸门
        const { droppedCount } = gate.dropHeldAndRelease();

        // 在 DevToolsSession 原生时区与语言已确认且闸门已打开状态下，统一用 Page.navigate 重新加载目标 URL
        await Promise.allSettled(
            restoredEntries.map(([sessionId, { targetUrl }]) =>
                this.sendCommand(
                    envId,
                    ws,
                    'Page.navigate',
                    { url: targetUrl },
                    sessionId,
                    2500,
                ),
            ),
        );

        const reloadedCount = restoredEntries.length;
        log.info(
            `[CDP] 启动闸门已对齐 ${reloadedCount} 个恢复标签页（离线抢跑=${preCommittedCount}），丢弃 ${droppedCount} 条旧连接并受控重载`,
        );
        return {
            preCommittedCount,
            reloadedCount,
            droppedCount,
            forwardedCount: 0,
        };
    }

    private countPageSessions(envId: string): number {
        const sessions = this.runtimes.get(envId)?.sessions;
        if (!sessions) return 0;
        let count = 0;
        for (const session of sessions.values()) {
            if (session.type === 'page') count += 1;
        }
        return count;
    }

    /**
     * 为 Ungoogled Chromium（fingerprint-chromium）把默认搜索引擎从 "No Search" 升级为 Google。
     * 通过后台静默打开 chrome://settings/searchEngines 调用 Chromium 原生 SearchEnginesHandler，
     * 由内核自身生成带合法 url_hash 与 Secure Preferences HMAC 的持久化记录，仅首次执行一次。
     * 若用户已改为其他搜索引擎（如 DuckDuckGo / Bing），则保持用户选择不变。
     */
    public async ensureDefaultGoogleSearch(envId: string): Promise<boolean> {
        const connection = this.getConnection(envId);
        if (
            !connection ||
            !connection.connected ||
            connection.ws.readyState !== WebSocket.OPEN
        ) {
            return false;
        }
        return ensureDefaultGoogleSearchOnConnection(
            envId,
            connection.ws,
            this.sendCommand.bind(this),
        );
    }

    /**
     * 启动页智能去重：
     * 仅在当前未恢复任何旧业务标签页、且未已打开相同启动页时，才复用空白页导航到启动页。
     * 避免每次重启因 `--restore-last-session` 导致启动页（如 ip125.com）越开越多。
     */
    public async ensureStartupUrl(
        envId: string,
        startupUrl: string,
    ): Promise<boolean> {
        const connection = this.getConnection(envId);
        if (
            !connection ||
            !connection.connected ||
            connection.ws.readyState !== WebSocket.OPEN
        ) {
            return false;
        }
        return ensureStartupUrlOnConnection(
            envId,
            connection.ws,
            startupUrl,
            this.sendCommand.bind(this),
        );
    }

    /**
     * 检查连接状态
     */
    public isConnected(envId: string): boolean {
        const connection = this.getConnection(envId);
        return connection ? connection.connected : false;
    }

    /**
     * 获取指定环境当前缓存的 CDP 连接元数据（只读快照）
     */
    public getConnectionInfo(envId: string): {
        debugPort: number;
        debugUrl: string;
        connected: boolean;
    } | null {
        const connection = this.getConnection(envId);
        if (!connection) {
            return null;
        }
        return {
            debugPort: connection.debugPort,
            debugUrl: connection.debugUrl,
            connected: connection.connected,
        };
    }

    /**
     * 查询运行中 Chrome 调试端口当前的浏览器级 WebSocket 端点
     */
    public async fetchLiveWsEndpoint(port: number): Promise<string | null> {
        if (!Number.isInteger(port) || port <= 0) {
            return null;
        }
        return this.getBrowserWebSocketUrl(port);
    }

    private ephemeralOpsDeps() {
        return {
            fetchDebugTargets: (port: number) => this.fetchDebugTargets(port),
            withClient: <T>(
                port: number,
                fn: (call: EphemeralCdpCall) => Promise<T>,
            ) => this.withEphemeralBrowserClient(port, fn),
        };
    }

    /**
     * 通过短连接执行一次性浏览器级 CDP 操作（Cookie 读写 / 窗口网格排列）
     */
    private async withEphemeralBrowserClient<T>(
        debugPort: number,
        fn: (call: EphemeralCdpCall) => Promise<T>,
    ): Promise<T> {
        return runWithEphemeralBrowserClient(
            debugPort,
            (port) => this.getBrowserWebSocketUrl(port),
            fn,
        );
    }

    public async getBrowserCookies(
        debugPort: number,
    ): Promise<Record<string, unknown>[]> {
        return getBrowserCookiesForPort(debugPort, (port, fn) =>
            this.withEphemeralBrowserClient(port, fn),
        );
    }

    public async setBrowserCookies(
        debugPort: number,
        cookies: Record<string, unknown>[],
    ): Promise<number> {
        return setBrowserCookiesForPort(debugPort, cookies, (port, fn) =>
            this.withEphemeralBrowserClient(port, fn),
        );
    }

    private async fetchDebugTargets(
        debugPort: number,
    ): Promise<Array<{ id?: string; type?: string; url?: string }>> {
        return fetchDebugTargetsForPort(debugPort);
    }

    public async setWindowBoundsForPort(
        debugPort: number,
        bounds: { left: number; top: number; width: number; height: number },
    ): Promise<boolean> {
        return setWindowBoundsForPortOp(
            debugPort,
            bounds,
            this.ephemeralOpsDeps(),
        );
    }

    public async setWindowStateForPort(
        debugPort: number,
        windowState: 'minimized' | 'normal' | 'maximized',
    ): Promise<boolean> {
        return setWindowStateForPortOp(
            debugPort,
            windowState,
            this.ephemeralOpsDeps(),
        );
    }

    public async focusWindowForPort(
        debugPort: number,
        options?: { bringToFront?: boolean },
    ): Promise<{
        focused: boolean;
        bounds: {
            left: number;
            top: number;
            width: number;
            height: number;
            windowState?: string;
        } | null;
    }> {
        return focusWindowForPortOp(
            debugPort,
            options,
            this.ephemeralOpsDeps(),
        );
    }

    /**
     * 通过内部私有 CDP 向当前活动标签页的聚焦输入框执行零扩展拟人按键输入（不触发 paste 事件）
     */
    public async typeHumanPlanForPort(
        debugPort: number,
        plan: HumanTypingPlanPayload,
        options?: {
            bringToFront?: boolean;
            shouldAbort?: () => boolean;
        },
    ): Promise<{ typedCount: number; aborted: boolean }> {
        return typeHumanPlanForPortOp(
            debugPort,
            plan,
            options,
            this.ephemeralOpsDeps(),
        );
    }

    /**
     * 清理所有连接
     */
    public cleanup(): void {
        for (const envId of [...this.runtimes.keys()]) {
            this.disconnect(envId);
        }
        for (const entry of this.pendingResponses.values()) {
            clearTimeout(entry.timer);
        }
        this.pendingResponses.clear();
        this.runtimes.clear();
    }
}
