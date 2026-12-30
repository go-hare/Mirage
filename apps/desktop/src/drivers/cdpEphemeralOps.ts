import WebSocket from 'ws';
import { fetchLocalDevToolsJson } from './cdpDiscoveryClient.js';

export interface HumanTypingKeyStepSpec {
    kind: 'key' | 'control-key' | 'insert-text';
    code?: string;
    key?: string;
    text: string;
    unmodified?: string;
    keyCode?: number;
    shift?: boolean;
}

export interface HumanTypingStep {
    spec: HumanTypingKeyStepSpec;
    delayBeforeMs: number;
    dwellMs: number;
}

export interface HumanTypingPlanPayload {
    startDelayMs: number;
    characterCount: number;
    steps: HumanTypingStep[];
}

export type EphemeralCdpCall = (
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
) => Promise<Record<string, unknown>>;

export type EphemeralClientRunner = <T>(
    debugPort: number,
    fn: (call: EphemeralCdpCall) => Promise<T>,
) => Promise<T>;

export type DebugTargetFetcher = (
    debugPort: number,
) => Promise<Array<{ id?: string; type?: string; url?: string }>>;

export interface EphemeralOpsDeps {
    fetchDebugTargets: DebugTargetFetcher;
    withClient: EphemeralClientRunner;
}

/**
 * 通过短连接执行一次性浏览器级 CDP 操作（Cookie 读写 / 窗口网格排列）
 */
export async function runWithEphemeralBrowserClient<T>(
    debugPort: number,
    fetchWsUrl: (port: number) => Promise<string | null>,
    fn: (call: EphemeralCdpCall) => Promise<T>,
): Promise<T> {
    let wsUrl: string | null = null;
    const waitDeadline = Date.now() + 6000;
    while (Date.now() < waitDeadline) {
        wsUrl = await fetchWsUrl(debugPort);
        if (wsUrl) break;
        await new Promise((resolve) => setTimeout(resolve, 120));
    }
    if (!wsUrl) {
        throw new Error('浏览器调试端口暂不可达，请确认环境仍在运行');
    }
    const ws = new WebSocket(wsUrl);
    const wsConnectStart = Date.now();
    await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            const elapsedMs = Math.max(0, Date.now() - wsConnectStart);
            reject(
                new Error(
                    `连接浏览器 CDP WebSocket 超时（已等待 ${elapsedMs}ms，上限 4000ms）`,
                ),
            );
        }, 4000);
        ws.once('open', () => {
            clearTimeout(timer);
            resolve();
        });
        ws.once('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });
    });

    let nextId = 1;
    const pending = new Map<
        number,
        {
            resolve: (value: Record<string, unknown>) => void;
            reject: (err: Error) => void;
            timer: NodeJS.Timeout;
        }
    >();

    ws.on('message', (raw) => {
        try {
            const msg = JSON.parse(raw.toString()) as {
                id?: number;
                result?: Record<string, unknown>;
                error?: { message?: string };
            };
            if (msg.id) {
                const entry = pending.get(msg.id);
                if (entry) {
                    clearTimeout(entry.timer);
                    pending.delete(msg.id);
                    if (msg.error) {
                        entry.reject(
                            new Error(msg.error.message || 'CDP 命令执行失败'),
                        );
                    } else {
                        entry.resolve(msg.result || {});
                    }
                }
            }
        } catch {
            /* ignore malformed frame */
        }
    });

    const call: EphemeralCdpCall = (
        method: string,
        params: Record<string, unknown> = {},
        sessionId?: string,
    ): Promise<Record<string, unknown>> =>
        new Promise((resolve, reject) => {
            if (ws.readyState !== WebSocket.OPEN) {
                reject(new Error('CDP 连接已关闭'));
                return;
            }
            const id = nextId++;
            const callStart = Date.now();
            const timer = setTimeout(() => {
                pending.delete(id);
                const elapsedMs = Math.max(0, Date.now() - callStart);
                reject(
                    new Error(
                        `CDP 命令超时: ${method}（已等待 ${elapsedMs}ms，上限 5000ms）`,
                    ),
                );
            }, 5000);
            pending.set(id, { resolve, reject, timer });
            try {
                const payload: Record<string, unknown> = {
                    id,
                    method,
                    params,
                };
                if (sessionId) {
                    payload.sessionId = sessionId;
                }
                ws.send(JSON.stringify(payload));
            } catch (err) {
                clearTimeout(timer);
                pending.delete(id);
                reject(
                    err instanceof Error ? err : new Error('CDP 命令发送失败'),
                );
            }
        });

    try {
        return await fn(call);
    } finally {
        for (const entry of pending.values()) {
            clearTimeout(entry.timer);
        }
        pending.clear();
        try {
            ws.close();
        } catch {
            /* ignore */
        }
    }
}

export async function fetchDebugTargetsForPort(
    debugPort: number,
): Promise<Array<{ id?: string; type?: string; url?: string }>> {
    try {
        const parsed = await fetchLocalDevToolsJson(
            debugPort,
            '/json/list',
            2000,
        );
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export async function getBrowserCookiesForPort(
    debugPort: number,
    withClient: EphemeralClientRunner,
): Promise<Record<string, unknown>[]> {
    return withClient(debugPort, async (call) => {
        const res = await call('Storage.getCookies');
        return Array.isArray(res.cookies)
            ? (res.cookies as Record<string, unknown>[])
            : [];
    });
}

export async function setBrowserCookiesForPort(
    debugPort: number,
    cookies: Record<string, unknown>[],
    withClient: EphemeralClientRunner,
): Promise<number> {
    if (!Array.isArray(cookies) || cookies.length === 0) return 0;
    const cdpCookies = cookies.map((item) => {
        const rawDomain =
            typeof item.domain === 'string' ? item.domain.trim() : '';
        const cleanHost = rawDomain.replace(/^\./, '');
        const cookiePath =
            typeof item.path === 'string' && item.path.startsWith('/')
                ? item.path
                : '/';
        const scheme = item.secure ? 'https' : 'http';
        const url = `${scheme}://${cleanHost}${cookiePath}`;
        const isIpOrLocalhost =
            cleanHost === 'localhost' ||
            /^(?:\d{1,3}\.){3}\d{1,3}$/.test(cleanHost) ||
            cleanHost.includes(':');
        if (isIpOrLocalhost) {
            const clone: Record<string, unknown> = {
                ...item,
                path: cookiePath,
                url,
            };
            delete clone.domain;
            return clone;
        }
        return { ...item, domain: rawDomain, path: cookiePath, url };
    });
    await withClient(debugPort, async (call) => {
        await call('Storage.setCookies', { cookies: cdpCookies });
    });
    return cdpCookies.length;
}

export async function setWindowBoundsForPort(
    debugPort: number,
    bounds: { left: number; top: number; width: number; height: number },
    deps: EphemeralOpsDeps,
): Promise<boolean> {
    let pageTarget: { id?: string; type?: string } | undefined;
    const waitDeadline = Date.now() + 8000;
    while (Date.now() < waitDeadline) {
        const targets = await deps.fetchDebugTargets(debugPort);
        pageTarget =
            targets.find((item) => item.type === 'page' && item.id) ||
            targets.find((item) => item.id);
        if (pageTarget?.id) break;
        await new Promise((resolve) => setTimeout(resolve, 120));
    }
    if (!pageTarget?.id) return false;

    const targetId = pageTarget.id;
    return deps.withClient(debugPort, async (call) => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                const winInfo = await call('Browser.getWindowForTarget', {
                    targetId,
                });
                const windowId = Number(winInfo.windowId);
                if (!Number.isInteger(windowId)) {
                    await new Promise((resolve) => setTimeout(resolve, 200));
                    continue;
                }
                await call('Browser.setWindowBounds', {
                    windowId,
                    bounds: { windowState: 'normal' },
                });
                await call('Browser.setWindowBounds', {
                    windowId,
                    bounds: {
                        left: Math.round(bounds.left),
                        top: Math.round(bounds.top),
                        width: Math.round(bounds.width),
                        height: Math.round(bounds.height),
                        windowState: 'normal',
                    },
                });
                return true;
            } catch {
                if (attempt === 2) return false;
                await new Promise((resolve) => setTimeout(resolve, 250));
            }
        }
        return false;
    });
}

export async function setWindowStateForPort(
    debugPort: number,
    windowState: 'minimized' | 'normal' | 'maximized',
    deps: EphemeralOpsDeps,
): Promise<boolean> {
    let pageTarget: { id?: string; type?: string } | undefined;
    const waitDeadline = Date.now() + 4000;
    while (Date.now() < waitDeadline) {
        const targets = await deps.fetchDebugTargets(debugPort);
        pageTarget =
            targets.find((item) => item.type === 'page' && item.id) ||
            targets.find((item) => item.id);
        if (pageTarget?.id) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!pageTarget?.id) return false;
    const targetId = pageTarget.id;

    return deps.withClient(debugPort, async (call) => {
        const winInfo = await call('Browser.getWindowForTarget', {
            targetId,
        });
        const windowId = Number(winInfo.windowId);
        if (!Number.isInteger(windowId)) return false;
        await call('Browser.setWindowBounds', {
            windowId,
            bounds: { windowState },
        });
        return true;
    });
}

export async function focusWindowForPort(
    debugPort: number,
    options: { bringToFront?: boolean } | undefined,
    deps: EphemeralOpsDeps,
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
    const bringToFront = options?.bringToFront !== false;
    let pageTarget: { id?: string; type?: string } | undefined;
    const waitDeadline = Date.now() + 4000;
    while (Date.now() < waitDeadline) {
        const targets = await deps.fetchDebugTargets(debugPort);
        pageTarget =
            targets.find((item) => item.type === 'page' && item.id) ||
            targets.find((item) => item.id);
        if (pageTarget?.id) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!pageTarget?.id) return { focused: false, bounds: null };
    const targetId = pageTarget.id;

    const normalizeBounds = (raw: unknown) => {
        if (!raw || typeof raw !== 'object') return null;
        const b = raw as {
            left?: unknown;
            top?: unknown;
            width?: unknown;
            height?: unknown;
            windowState?: unknown;
        };
        if (
            typeof b.left !== 'number' ||
            typeof b.top !== 'number' ||
            typeof b.width !== 'number' ||
            typeof b.height !== 'number'
        ) {
            return null;
        }
        return {
            left: b.left,
            top: b.top,
            width: b.width,
            height: b.height,
            windowState:
                typeof b.windowState === 'string' ? b.windowState : undefined,
        };
    };

    return deps.withClient(debugPort, async (call) => {
        let winInfo = await call('Browser.getWindowForTarget', {
            targetId,
        });
        const windowId = Number(winInfo.windowId);
        let bounds = normalizeBounds(winInfo.bounds);

        if (!bringToFront) {
            return { focused: Boolean(bounds), bounds };
        }

        if (
            Number.isInteger(windowId) &&
            bounds?.windowState === 'minimized'
        ) {
            await call('Browser.setWindowBounds', {
                windowId,
                bounds: { windowState: 'normal' },
            });
            const refreshed = await call('Browser.getWindowForTarget', {
                targetId,
            }).catch(() => winInfo);
            winInfo = refreshed;
            bounds = normalizeBounds(refreshed.bounds) || bounds;
        }

        await call('Target.activateTarget', { targetId }).catch(
            () => undefined,
        );

        const attached = await call('Target.attachToTarget', {
            targetId,
            flatten: true,
        });
        const sessionId =
            typeof attached.sessionId === 'string' ? attached.sessionId : '';
        if (sessionId) {
            try {
                await call('Page.bringToFront', {}, sessionId);
            } finally {
                await call('Target.detachFromTarget', { sessionId }).catch(
                    () => undefined,
                );
            }
        }
        return { focused: true, bounds };
    });
}

async function sleepWithAbort(
    durationMs: number,
    shouldAbort?: () => boolean,
): Promise<boolean> {
    if (shouldAbort?.()) return true;
    if (!Number.isFinite(durationMs) || durationMs <= 0) return false;
    const deadline = Date.now() + durationMs;
    while (Date.now() < deadline) {
        if (shouldAbort?.()) return true;
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        await new Promise((resolve) =>
            setTimeout(resolve, Math.min(35, remaining)),
        );
    }
    return Boolean(shouldAbort?.());
}

function pickActivePageTarget(
    targets: Array<{ id?: string; type?: string; url?: string }>,
): { id: string; url?: string } | null {
    const regularPage = targets.find((item) => {
        if (item.type !== 'page' || !item.id) return false;
        const u = String(item.url || '');
        return (
            !u.startsWith('devtools://') &&
            !u.startsWith('chrome-extension://')
        );
    });
    if (regularPage?.id) {
        return { id: regularPage.id, url: regularPage.url };
    }
    const anyPage = targets.find((item) => item.type === 'page' && item.id);
    return anyPage?.id ? { id: anyPage.id, url: anyPage.url } : null;
}

/**
 * 通过内部私有 CDP 向当前活动标签页的聚焦输入框执行零扩展拟人按键输入（不触发 paste 事件）
 */
export async function typeHumanPlanForPort(
    debugPort: number,
    plan: HumanTypingPlanPayload,
    options:
        | {
              bringToFront?: boolean;
              shouldAbort?: () => boolean;
          }
        | undefined,
    deps: EphemeralOpsDeps,
): Promise<{ typedCount: number; aborted: boolean }> {
    const shouldAbort = options?.shouldAbort;
    const bringToFront = options?.bringToFront !== false;

    if (shouldAbort?.()) {
        return { typedCount: 0, aborted: true };
    }

    if (bringToFront) {
        await focusWindowForPort(
            debugPort,
            { bringToFront: true },
            deps,
        ).catch(() => null);
    }

    const initialWaitMs =
        plan.startDelayMs > 0
            ? plan.startDelayMs
            : bringToFront
              ? 140
              : 0;
    if (initialWaitMs > 0) {
        const abortedDuringCountdown = await sleepWithAbort(
            initialWaitMs,
            shouldAbort,
        );
        if (abortedDuringCountdown) {
            return { typedCount: 0, aborted: true };
        }
    }

    let activePage: { id: string; url?: string } | null = null;
    const waitDeadline = Date.now() + 4000;
    while (Date.now() < waitDeadline) {
        if (shouldAbort?.()) {
            return { typedCount: 0, aborted: true };
        }
        const targets = await deps.fetchDebugTargets(debugPort);
        activePage = pickActivePageTarget(targets);
        if (activePage) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!activePage) {
        throw new Error('未找到可输入的活动浏览器标签页');
    }

    const targetId = activePage.id;

    return deps.withClient(debugPort, async (call) => {
        if (bringToFront) {
            await call('Target.activateTarget', { targetId }).catch(
                () => undefined,
            );
        }
        const attached = await call('Target.attachToTarget', {
            targetId,
            flatten: true,
        });
        const sessionId =
            typeof attached.sessionId === 'string' ? attached.sessionId : '';
        if (!sessionId) {
            throw new Error('无法附加到当前活动标签页');
        }

        let shiftDown = false;
        let typedCount = 0;

        try {
            if (bringToFront) {
                await call('Page.bringToFront', {}, sessionId).catch(
                    () => undefined,
                );
            }

            for (const step of plan.steps) {
                if (shouldAbort?.()) {
                    return { typedCount, aborted: true };
                }

                if (step.delayBeforeMs > 0) {
                    const aborted = await sleepWithAbort(
                        step.delayBeforeMs,
                        shouldAbort,
                    );
                    if (aborted) {
                        return { typedCount, aborted: true };
                    }
                }

                const { spec } = step;
                if (spec.kind === 'insert-text') {
                    if (shiftDown) {
                        await call(
                            'Input.dispatchKeyEvent',
                            {
                                type: 'keyUp',
                                modifiers: 0,
                                key: 'Shift',
                                code: 'ShiftLeft',
                                windowsVirtualKeyCode: 16,
                                nativeVirtualKeyCode: 16,
                                location: 1,
                            },
                            sessionId,
                        );
                        shiftDown = false;
                    }
                    await call(
                        'Input.insertText',
                        { text: spec.text },
                        sessionId,
                    );
                    typedCount += 1;
                    continue;
                }

                const needShift = Boolean(spec.shift);
                if (needShift && !shiftDown) {
                    await call(
                        'Input.dispatchKeyEvent',
                        {
                            type: 'rawKeyDown',
                            modifiers: 8,
                            key: 'Shift',
                            code: 'ShiftLeft',
                            windowsVirtualKeyCode: 16,
                            nativeVirtualKeyCode: 16,
                            location: 1,
                        },
                        sessionId,
                    );
                    shiftDown = true;
                } else if (!needShift && shiftDown) {
                    await call(
                        'Input.dispatchKeyEvent',
                        {
                            type: 'keyUp',
                            modifiers: 0,
                            key: 'Shift',
                            code: 'ShiftLeft',
                            windowsVirtualKeyCode: 16,
                            nativeVirtualKeyCode: 16,
                            location: 1,
                        },
                        sessionId,
                    );
                    shiftDown = false;
                }

                const modifiers = shiftDown ? 8 : 0;
                const keyCode = spec.keyCode || 0;

                await call(
                    'Input.dispatchKeyEvent',
                    {
                        type: 'rawKeyDown',
                        modifiers,
                        key: spec.key || '',
                        code: spec.code || '',
                        windowsVirtualKeyCode: keyCode,
                        nativeVirtualKeyCode: keyCode,
                    },
                    sessionId,
                );

                if (spec.text) {
                    await call(
                        'Input.dispatchKeyEvent',
                        {
                            type: 'char',
                            modifiers,
                            key: spec.key || '',
                            code: spec.code || '',
                            text: spec.text,
                            unmodifiedText: spec.unmodified ?? spec.text,
                            windowsVirtualKeyCode: keyCode,
                            nativeVirtualKeyCode: keyCode,
                        },
                        sessionId,
                    );
                }

                if (step.dwellMs > 0) {
                    await sleepWithAbort(step.dwellMs, shouldAbort);
                }

                await call(
                    'Input.dispatchKeyEvent',
                    {
                        type: 'keyUp',
                        modifiers,
                        key: spec.key || '',
                        code: spec.code || '',
                        windowsVirtualKeyCode: keyCode,
                        nativeVirtualKeyCode: keyCode,
                    },
                    sessionId,
                );

                typedCount += 1;
            }

            return { typedCount, aborted: false };
        } finally {
            if (shiftDown) {
                await call(
                    'Input.dispatchKeyEvent',
                    {
                        type: 'keyUp',
                        modifiers: 0,
                        key: 'Shift',
                        code: 'ShiftLeft',
                        windowsVirtualKeyCode: 16,
                        nativeVirtualKeyCode: 16,
                        location: 1,
                    },
                    sessionId,
                ).catch(() => undefined);
            }
            await call('Target.detachFromTarget', { sessionId }).catch(
                () => undefined,
            );
        }
    });
}
