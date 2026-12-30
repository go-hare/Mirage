import log from 'electron-log';
import type { CDPManager } from '../drivers/cdpManager.js';
import {
    activateProcessWindowByPid,
    allowForegroundForPid,
    getForegroundWindowPid,
} from '../drivers/nativeWindowFocus.js';
import {
    computeWindowArrangement,
    normalizeWindowArrangeMode,
} from '../domain/windowTiling.js';
import type { EnvironmentRepository } from '../repositories/environmentRepository.js';
import type { RunningEnvironmentRecord } from './browserLaunchService.js';

export interface WindowLayoutServiceDeps {
    runningProcesses: Map<string, RunningEnvironmentRecord>;
    cdpManager: CDPManager;
    repository: EnvironmentRepository;
}

/**
 * Multi-window tiling, state management, and foreground focus service (Layer 2).
 */
export class WindowLayoutService {
    constructor(private readonly deps: WindowLayoutServiceDeps) {}

    public async arrangeRunningWindows(
        workArea: {
            x: number;
            y: number;
            width: number;
            height: number;
        },
        options?: {
            mode?: string;
            envIds?: string[];
            platform?: string;
        },
    ): Promise<{
        mode: string;
        tiledCount: number;
        consoleBounds: {
            x: number;
            y: number;
            width: number;
            height: number;
        } | null;
    }> {
        const mode = normalizeWindowArrangeMode(options?.mode);
        const filterSet =
            Array.isArray(options?.envIds) && options.envIds.length > 0
                ? new Set(options.envIds)
                : null;
        const entries = Array.from(this.deps.runningProcesses.values())
            .filter(
                (item) =>
                    item.debugPort &&
                    item.debugPort > 0 &&
                    (!filterSet || filterSet.has(item.envId)),
            )
            .sort((a, b) => a.launchedAt - b.launchedAt);
        if (entries.length === 0) {
            return { mode, tiledCount: 0, consoleBounds: null };
        }

        if (mode === 'minimize' || mode === 'restore') {
            const targetState = mode === 'minimize' ? 'minimized' : 'normal';
            const outcomes = await Promise.all(
                entries.map(async (entry) => {
                    if (!entry.debugPort) return false;
                    try {
                        return await this.deps.cdpManager.setWindowStateForPort(
                            entry.debugPort,
                            targetState,
                        );
                    } catch {
                        return false;
                    }
                }),
            );
            return {
                mode,
                tiledCount: outcomes.filter(Boolean).length,
                consoleBounds: null,
            };
        }

        const plan = computeWindowArrangement(mode, entries.length, workArea, {
            platform: options?.platform ?? process.platform,
        });
        const outcomes = await Promise.all(
            entries.map(async (entry, index) => {
                const port = entry.debugPort;
                if (!port) return false;
                try {
                    return await this.deps.cdpManager.setWindowBoundsForPort(
                        port,
                        plan.boundsList[index],
                    );
                } catch (err) {
                    log.warn(
                        `[${entry.envId.substring(0, 8)}] 窗口排列跳过:`,
                        err,
                    );
                    return false;
                }
            }),
        );
        return {
            mode: plan.mode,
            tiledCount: outcomes.filter(Boolean).length,
            consoleBounds: plan.consoleBounds,
        };
    }

    public async tileRunningWindows(workArea: {
        x: number;
        y: number;
        width: number;
        height: number;
    }): Promise<{ tiledCount: number }> {
        const res = await this.arrangeRunningWindows(workArea, {
            mode: 'grid',
            platform: process.platform,
        });
        return { tiledCount: res.tiledCount };
    }

    public async focusEnvironmentWindow(
        id: string,
        options?: { highlightOnly?: boolean },
    ): Promise<{
        focused: boolean;
        bounds: {
            left: number;
            top: number;
            width: number;
            height: number;
            windowState?: string;
        } | null;
        label: string;
        pid: number | null;
        foregroundConfirmed: boolean;
    }> {
        const record = this.deps.runningProcesses.get(id);
        if (!record) {
            return {
                focused: false,
                bounds: null,
                label: '',
                pid: null,
                foregroundConfirmed: false,
            };
        }
        const debugPort =
            record.debugPort ||
            this.deps.cdpManager.getConnectionInfo(id)?.debugPort;
        const pid =
            typeof record.pid === 'number' && record.pid > 0
                ? record.pid
                : null;
        const envMeta = this.deps.repository.findAnyById(id, true);
        const label = envMeta?.name || '';
        const highlightOnly = Boolean(options?.highlightOnly);

        if (!debugPort) {
            if (!highlightOnly && pid) {
                const nativeOk = activateProcessWindowByPid(pid);
                return {
                    focused: nativeOk,
                    bounds: null,
                    label,
                    pid,
                    foregroundConfirmed:
                        nativeOk || getForegroundWindowPid() === pid,
                };
            }
            return {
                focused: false,
                bounds: null,
                label,
                pid,
                foregroundConfirmed: false,
            };
        }

        if (!highlightOnly && pid) {
            allowForegroundForPid(pid);
        }

        let cdpRes: {
            focused: boolean;
            bounds: {
                left: number;
                top: number;
                width: number;
                height: number;
                windowState?: string;
            } | null;
        } = { focused: false, bounds: null };
        try {
            cdpRes = await this.deps.cdpManager.focusWindowForPort(debugPort, {
                bringToFront: !highlightOnly,
            });
        } catch (err) {
            log.warn(`[${id.substring(0, 8)}] CDP 定位窗口异常:`, err);
        }

        let foregroundConfirmed = false;
        if (!highlightOnly && pid) {
            if (getForegroundWindowPid() === pid) {
                foregroundConfirmed = true;
            } else {
                const nativeFocused = activateProcessWindowByPid(pid);
                foregroundConfirmed =
                    nativeFocused || getForegroundWindowPid() === pid;
            }
        }

        return {
            focused: Boolean(cdpRes.focused || foregroundConfirmed),
            bounds: cdpRes.bounds,
            label,
            pid,
            foregroundConfirmed,
        };
    }
}
