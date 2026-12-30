/**
 * Starts the slow-command watchdog interval for an active CDP Guard session.
 *
 * @returns {NodeJS.Timeout | null}
 */
export function startCdpCommandWatchdog({
    entry,
    slowCommandWarnMs,
    watchdogIntervalMs,
    emitAudit,
}) {
    if (slowCommandWarnMs > 0) {
        const intervalMs = Math.max(50, Number(watchdogIntervalMs) || 2000);
        entry.watchdogTimer = setInterval(() => {
            if (entry.closed || entry.pendingClientReplies.size === 0) {
                return;
            }
            const nowMs = Date.now();
            const newlySlowByMethod = new Map();
            for (const reqInfo of entry.pendingClientReplies.values()) {
                if (reqInfo.warned) continue;
                const elapsedMs = Math.max(
                    0,
                    nowMs - (reqInfo.sentAt || reqInfo.receivedAt || nowMs),
                );
                if (elapsedMs >= slowCommandWarnMs) {
                    reqInfo.warned = true;
                    entry.stats.stalledCommands += 1;
                    const methodKey = reqInfo.method || 'unknown';
                    let group = newlySlowByMethod.get(methodKey);
                    if (!group) {
                        group = {
                            method: methodKey,
                            count: 0,
                            maxElapsedMs: 0,
                            cdpSessionId: reqInfo.sessionId || undefined,
                            phase: reqInfo.phase,
                            targetDetached: false,
                        };
                        newlySlowByMethod.set(methodKey, group);
                    }
                    group.count += 1;
                    if (elapsedMs >= group.maxElapsedMs) {
                        group.maxElapsedMs = elapsedMs;
                        group.cdpSessionId =
                            reqInfo.sessionId || group.cdpSessionId;
                        group.phase = reqInfo.phase;
                    }
                    if (reqInfo.targetDetached) {
                        group.targetDetached = true;
                    }
                }
            }
            if (newlySlowByMethod.size > 0) {
                const lastUpstreamAgeMs = Math.max(
                    0,
                    nowMs - (entry.lastUpstreamMessageAt || entry.startedAt),
                );
                for (const group of newlySlowByMethod.values()) {
                    const countLabel =
                        group.count > 1
                            ? ` 等 ${group.count} 条并发请求`
                            : '';
                    emitAudit({
                        level: 'warn',
                        category: 'automation',
                        actor: 'cdp',
                        action: 'cdp.command.slow',
                        outcome: 'error',
                        profileId: entry.profileId,
                        profileName: entry.profileName,
                        sessionId: entry.auditSessionId,
                        durationMs: group.maxElapsedMs,
                        message: `CDP 命令长时间无响应：${group.method}${countLabel}（${group.count > 1 ? '最长' : ''}已等待 ${group.maxElapsedMs}ms${group.targetDetached ? '，目标已分离' : ''}）`,
                        details: {
                            method: group.method,
                            stalledCount: group.count,
                            cdpSessionId: group.cdpSessionId,
                            phase: group.phase,
                            elapsedMs: group.maxElapsedMs,
                            inFlightCount:
                                entry.pendingClientReplies.size,
                            lastUpstreamAgeMs,
                            targetDetached: group.targetDetached,
                        },
                    });
                }
            }
        }, intervalMs);
        entry.watchdogTimer.unref?.();
    }
    return entry.watchdogTimer;
}
