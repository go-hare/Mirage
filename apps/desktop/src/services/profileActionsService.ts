import log from 'electron-log';
import type { CDPManager } from '../drivers/cdpManager.js';
import {
    activateProcessWindowByPid,
    allowForegroundForPid,
} from '../drivers/nativeWindowFocus.js';
import {
    parseCookiesInput,
    serializeCookiesJson,
    serializeCookiesNetscape,
} from '../domain/cookieCodec.js';
import {
    buildHumanTypingPlan,
    type normalizeHumanTypingOptions,
} from '../domain/humanTypingPolicy.js';
import type { SettingsRepository } from '../repositories/settingsRepository.js';
import type { RunningEnvironmentRecord } from './browserLaunchService.js';
import type { ProxyService } from './proxyService.js';

interface ManagedProxySummary {
    id: string;
    status?: string;
}

export interface ProfileActionsServiceDeps {
    runningProcesses: Map<string, RunningEnvironmentRecord>;
    cdpManager: CDPManager;
    proxyService: ProxyService;
    settingsRepository: SettingsRepository;
}

/**
 * In-profile runtime actions (Layer 2 Application Service).
 *
 * Handles opening URLs, Cookie import/export, and native CDP human typing
 * on already-running browser profiles.
 */
export class ProfileActionsService {
    private readonly activeTypingAborters: Map<string, () => void> = new Map();

    constructor(private readonly deps: ProfileActionsServiceDeps) {}

    public async openUrlInEnvironment(id: string, url: string): Promise<boolean> {
        let parsed: URL;
        try {
            parsed = new URL(url);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                throw new Error('仅支持 HTTP 或 HTTPS 链接');
            }
        } catch (err) {
            throw new Error('无效的检测页面链接', { cause: err });
        }
        if (!this.deps.runningProcesses.has(id)) {
            throw new Error('请先启动此环境，再在环境内打开检测页面');
        }
        return this.deps.cdpManager.openUrl(id, parsed.toString());
    }

    public async exportEnvironmentCookies(
        id: string,
        format: 'json' | 'netscape' = 'json',
    ): Promise<{ count: number; format: 'json' | 'netscape'; content: string }> {
        const procRecord = this.deps.runningProcesses.get(id);
        if (!procRecord) {
            throw new Error('请先启动该浏览器环境后再导出 Cookie');
        }
        const debugPort =
            procRecord.debugPort ||
            this.deps.cdpManager.getConnectionInfo(id)?.debugPort;
        if (!debugPort) {
            throw new Error('未能获取该环境的原生 CDP 通道');
        }
        const rawCookies = await this.deps.cdpManager.getBrowserCookies(debugPort);
        const safeFormat = format === 'netscape' ? 'netscape' : 'json';
        const content =
            safeFormat === 'netscape'
                ? serializeCookiesNetscape(rawCookies)
                : serializeCookiesJson(rawCookies);
        return {
            count: rawCookies.length,
            format: safeFormat,
            content,
        };
    }

    public async importEnvironmentCookies(
        id: string,
        rawText: string,
    ): Promise<{ importedCount: number }> {
        const procRecord = this.deps.runningProcesses.get(id);
        if (!procRecord) {
            throw new Error('请先启动该浏览器环境后再导入 Cookie');
        }
        const debugPort =
            procRecord.debugPort ||
            this.deps.cdpManager.getConnectionInfo(id)?.debugPort;
        if (!debugPort) {
            throw new Error('未能获取该环境的原生 CDP 通道');
        }
        const parsed = parseCookiesInput(rawText);
        const importedCount = await this.deps.cdpManager.setBrowserCookies(
            debugPort,
            parsed,
        );
        return { importedCount };
    }

    public cancelHumanTypingInEnvironment(id: string): boolean {
        const aborter = this.activeTypingAborters.get(id);
        if (!aborter) return false;
        aborter();
        this.activeTypingAborters.delete(id);
        return true;
    }

    public async typeHumanTextInEnvironment(
        id: string,
        rawOptions: Parameters<typeof normalizeHumanTypingOptions>[0],
    ): Promise<{
        typedCount: number;
        totalSteps: number;
        characterCount: number;
        aborted: boolean;
    }> {
        const isEn =
            this.deps.settingsRepository.getSettings().locale !== 'zh-CN';
        const procRecord = this.deps.runningProcesses.get(id);
        if (!procRecord) {
            throw new Error(
                isEn
                    ? 'Launch this browser profile before using human typing'
                    : '请先启动该浏览器环境后再使用拟人输入',
            );
        }
        const debugPort =
            procRecord.debugPort ||
            this.deps.cdpManager.getConnectionInfo(id)?.debugPort;
        if (!debugPort) {
            throw new Error(
                isEn
                    ? 'Native CDP channel is not ready for this profile'
                    : '未能获取该环境的原生 CDP 通道',
            );
        }

        // Fail-Closed check if bound to a managed proxy
        const isBoundProxyDropped = (): boolean => {
            if (!procRecord.proxyId) return false;
            const list = this.deps.proxyService?.list?.() as
                | ManagedProxySummary[]
                | undefined;
            if (!Array.isArray(list)) return false;
            const found = list.find((item) => item.id === procRecord.proxyId);
            return !found || found.status !== 'running';
        };

        if (isBoundProxyDropped()) {
            throw new Error(
                isEn
                    ? 'Bound proxy is not running (Fail-Closed). Typing aborted.'
                    : '绑定代理未在运行（Fail-Closed 保护），已阻断拟人输入',
            );
        }

        const plan = buildHumanTypingPlan(rawOptions);
        this.cancelHumanTypingInEnvironment(id);

        let userCancelled = false;
        const cancelFn = () => {
            userCancelled = true;
        };
        this.activeTypingAborters.set(id, cancelFn);

        const pid =
            typeof procRecord.pid === 'number' && procRecord.pid > 0
                ? procRecord.pid
                : null;
        if (pid) {
            allowForegroundForPid(pid);
            activateProcessWindowByPid(pid);
        }

        try {
            const res = await this.deps.cdpManager.typeHumanPlanForPort(
                debugPort,
                plan,
                {
                    bringToFront: true,
                    shouldAbort: () =>
                        userCancelled ||
                        this.deps.runningProcesses.get(id) !== procRecord ||
                        isBoundProxyDropped(),
                },
            );
            log.info(
                `[${id.substring(0, 8)}] 零扩展拟人输入结束: steps=${res.typedCount}/${plan.steps.length}, aborted=${res.aborted}`,
            );
            return {
                typedCount: res.typedCount,
                totalSteps: plan.steps.length,
                characterCount: plan.characterCount,
                aborted: res.aborted,
            };
        } finally {
            if (this.activeTypingAborters.get(id) === cancelFn) {
                this.activeTypingAborters.delete(id);
            }
        }
    }
}
