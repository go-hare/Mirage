import { sanitizeAutomationErrorMessage } from '../domain/automationPolicy.js';

/**
 * Manages active CDP Guard sessions, in-flight upgrade claims, recent closure
 * history, and occupancy/diagnostic snapshots.
 */
export function createCdpSessionRegistry({
    onSessionsChanged = null,
    emitAudit,
    WebSocketImpl,
    slowCommandWarnMs = 10000,
    maxRecentClosures = 30,
}) {
    /** @type {Set<any>} */
    const sessions = new Set();
    /** @type {Set<{ profileId: string, targetType: string, targetId?: string, isActiveSlot: boolean, abort?: (reason: string, statusCode: number, errorCode: string) => void }>} */
    const connectingClaims = new Set();
    /** @type {Array<Record<string, any>>} */
    const recentClosures = [];
    const MAX_RECENT_CLOSURES = maxRecentClosures;

    function countProfileSessions(profileId) {
        let count = 0;
        for (const entry of sessions) {
            if (!entry.closed && entry.profileId === profileId) {
                count += 1;
            }
        }
        for (const claim of connectingClaims) {
            if (claim.profileId === profileId) {
                count += 1;
            }
        }
        return count;
    }

    function hasConflictingOccupancy(profileId, wsRoute) {
        const targetType = wsRoute.targetType;
        const targetId = wsRoute.targetId || '';
        for (const entry of sessions) {
            if (entry.closed || entry.profileId !== profileId) continue;
            if (targetType === 'browser' || entry.targetType === 'browser') {
                return true;
            }
            if (targetId && entry.targetId === targetId) {
                return true;
            }
        }
        for (const claim of connectingClaims) {
            if (claim.profileId !== profileId) continue;
            if (targetType === 'browser' || claim.targetType === 'browser') {
                return true;
            }
            if (targetId && claim.targetId === targetId) {
                return true;
            }
        }
        return false;
    }

    function getActiveSlotProfileIds() {
        const ids = new Set();
        for (const entry of sessions) {
            if (!entry.closed && entry.isActiveSlot && entry.profileId) {
                ids.add(entry.profileId);
            }
        }
        for (const claim of connectingClaims) {
            if (claim.isActiveSlot && claim.profileId) {
                ids.add(claim.profileId);
            }
        }
        return Array.from(ids);
    }

    function recordSessionClosure(summary) {
        recentClosures.unshift(summary);
        if (recentClosures.length > MAX_RECENT_CLOSURES) {
            recentClosures.length = MAX_RECENT_CLOSURES;
        }
    }

    function snapshotPendingCommands(entry, nowMs = Date.now(), limit = 10) {
        if (!entry?.pendingClientReplies || entry.pendingClientReplies.size === 0) {
            return [];
        }
        return Array.from(entry.pendingClientReplies.values())
            .map((reqInfo) => ({
                method: reqInfo.method || 'unknown',
                ...(reqInfo.sessionId ? { cdpSessionId: reqInfo.sessionId } : {}),
                phase: reqInfo.phase || 'upstream',
                elapsedMs: Math.max(0, nowMs - (reqInfo.sentAt || reqInfo.receivedAt || nowMs)),
                ...(reqInfo.targetDetached ? { targetDetached: true } : {}),
            }))
            .sort((a, b) => b.elapsedMs - a.elapsedMs)
            .slice(0, limit);
    }

    function buildActiveSessionDiagnostics(entry, nowMs = Date.now()) {
        const pending = snapshotPendingCommands(entry, nowMs, 10);
        const stalled =
            slowCommandWarnMs > 0
                ? pending.filter((cmd) => cmd.elapsedMs >= slowCommandWarnMs)
                : [];
        return {
            sessionId: entry.auditSessionId,
            profileId: entry.profileId,
            profileName: entry.profileName || undefined,
            targetType: entry.targetType,
            isActiveSlot: Boolean(entry.isActiveSlot),
            connectedMs: Math.max(0, nowMs - (entry.startedAt || nowMs)),
            lastUpstreamActivityMs: Math.max(
                0,
                nowMs - (entry.lastUpstreamMessageAt || entry.startedAt || nowMs),
            ),
            inFlightCount: entry.pendingClientReplies?.size || 0,
            inFlightCommands: pending,
            stalledCommands: stalled,
            inputErrors: entry.stats?.inputErrors || 0,
            upstreamErrors: entry.stats?.upstreamErrors || 0,
            ...(entry.lastUpstreamError
                ? { lastUpstreamError: { ...entry.lastUpstreamError } }
                : {}),
        };
    }

    function getDiagnosticsSnapshot(profileId = null) {
        const nowMs = Date.now();
        const activeSessions = [];
        for (const entry of sessions) {
            if (entry.closed) continue;
            if (profileId && entry.profileId !== profileId) continue;
            activeSessions.push(buildActiveSessionDiagnostics(entry, nowMs));
        }
        const closures = profileId
            ? recentClosures.filter((item) => item.profileId === profileId)
            : recentClosures;
        return {
            activeSessions,
            recentClosures: closures.slice(0, profileId ? 5 : 15).map((item) => structuredClone(item)),
        };
    }

    function getProfileDiagnostics(profileId) {
        const snap = getDiagnosticsSnapshot(profileId);
        return {
            activeSessions: snap.activeSessions,
            lastSessionClose: snap.recentClosures[0] || null,
        };
    }

    function getAllProfileSessionCounts() {
        /** @type {Record<string, number>} */
        const counts = {};
        for (const entry of sessions) {
            if (!entry.closed && entry.profileId) {
                counts[entry.profileId] =
                    (counts[entry.profileId] || 0) + 1;
            }
        }
        for (const claim of connectingClaims) {
            if (claim.profileId) {
                counts[claim.profileId] =
                    (counts[claim.profileId] || 0) + 1;
            }
        }
        return counts;
    }

    function notifySessionsChanged() {
        if (typeof onSessionsChanged === 'function') {
            try {
                onSessionsChanged(getAllProfileSessionCounts());
            } catch {
                // ignore listener error
            }
        }
    }

    function flushSessionTypingSummary(entry, state, trigger = 'transition') {
        if (!state || !state.pacedKeyCount) return;
        const keys = state.pacedKeyCount;
        const startedAt = state.pacedBurstStartAt || Date.now();
        const durationMs = Math.max(0, Date.now() - startedAt);
        state.pacedKeyCount = 0;
        state.pacedBurstStartAt = 0;
        entry.stats.typingBursts += 1;
        entry.stats.typingChars += keys;
        emitAudit({
            level: 'info',
            category: 'automation',
            actor: 'cdp',
            action: 'cdp.humanize.typing',
            outcome: 'ok',
            profileId: entry.profileId,
            profileName: entry.profileName,
            sessionId: entry.auditSessionId,
            durationMs,
            message: `拟人键盘节奏整形 · ${keys} 次按键 · 耗时 ${durationMs}ms`,
            details: {
                mode: 'key_pacing',
                keys,
                trigger,
            },
        });
    }

    function closeSessionPair(entry, code = 1001, reason = 'Session closed') {
        if (!sessions.has(entry)) return;
        sessions.delete(entry);
        entry.closed = true;
        if (entry.watchdogTimer) {
            clearInterval(entry.watchdogTimer);
            entry.watchdogTimer = null;
        }
        notifySessionsChanged();

        if (entry.sessionStates && entry.sessionStates.size > 0) {
            for (const state of entry.sessionStates.values()) {
                flushSessionTypingSummary(entry, state, 'session_close');
            }
        }

        const nowMs = Date.now();
        const durationMs = Math.max(
            0,
            nowMs - (entry.startedAt || nowMs),
        );
        const safeReason = sanitizeAutomationErrorMessage(reason, 'Session closed');
        const abandonedCommands = snapshotPendingCommands(entry, nowMs, 10);

        if (
            entry.pendingClientReplies &&
            entry.pendingClientReplies.size > 0 &&
            entry.clientWs.readyState === WebSocketImpl.OPEN
        ) {
            for (const reqInfo of entry.pendingClientReplies.values()) {
                const waitedMs = Math.max(
                    0,
                    nowMs - (reqInfo.sentAt || reqInfo.receivedAt || nowMs),
                );
                try {
                    entry.clientWs.send(
                        JSON.stringify({
                            id: reqInfo.id,
                            ...(reqInfo.sessionId
                                ? { sessionId: reqInfo.sessionId }
                                : {}),
                            error: {
                                code: -32000,
                                message: `Mirage CDP Relay closed while waiting for ${reqInfo.method || 'CDP command'} (${waitedMs}ms): ${safeReason}`,
                            },
                        }),
                    );
                } catch {
                    break;
                }
            }
        }
        entry.pendingClientReplies?.clear?.();

        const s = entry.stats || {};
        const possibleMouseBypass =
            (s.scriptEvalCalls || 0) >= 3 &&
            (s.mouseClicks || 0) === 0 &&
            (s.mouseMoves || 0) === 0;
        const topAbandoned = abandonedCommands[0] || null;
        const abandonedSummary = topAbandoned
            ? ` · 未响应命令 ${abandonedCommands.length} 条（${topAbandoned.method} 等待 ${topAbandoned.elapsedMs}ms${topAbandoned.targetDetached ? '，目标已分离' : ''}）`
            : '';

        recordSessionClosure({
            sessionId: entry.auditSessionId,
            profileId: entry.profileId,
            profileName: entry.profileName || undefined,
            closedAt: new Date(nowMs).toISOString(),
            closeCode: code,
            reason: safeReason,
            durationMs,
            targetType: entry.targetType,
            isActiveSlot: Boolean(entry.isActiveSlot),
            abandonedCommands,
            stalledCommands: s.stalledCommands || 0,
            inputErrors: s.inputErrors || 0,
            upstreamErrors: s.upstreamErrors || 0,
            ...(entry.lastUpstreamError
                ? { lastUpstreamError: { ...entry.lastUpstreamError } }
                : {}),
        });

        emitAudit({
            level: code === 1011 || abandonedCommands.length > 0 ? 'warn' : 'info',
            category: 'automation',
            actor: 'cdp',
            action: 'cdp.session.close',
            outcome: code === 1011 || abandonedCommands.length > 0 ? 'error' : 'ok',
            profileId: entry.profileId,
            profileName: entry.profileName,
            sessionId: entry.auditSessionId,
            durationMs,
            message:
                `CDP 会话结束（${safeReason}）${abandonedSummary} · 点击 ${s.mouseClicks || 0} 次（合成轨迹 ${(s.mouseMoveSyntheticSteps || 0) + (s.mouseClickSyntheticSteps || 0)} 步）· 滚轮 ${s.mouseWheels || 0} 次 · 输入 ${s.typingBursts || 0} 段 · 守卫拦截 ${s.guardBlocks || 0} 次` +
                (possibleMouseBypass ? ' · 检测到脚本调用但无原生鼠标事件' : ''),
            details: {
                closeCode: code,
                reason: safeReason,
                targetType: entry.targetType,
                isActiveSlot: entry.isActiveSlot,
                mouseMoves: s.mouseMoves || 0,
                mouseMoveSyntheticSteps: s.mouseMoveSyntheticSteps || 0,
                mouseClicks: s.mouseClicks || 0,
                mouseClickSyntheticSteps: s.mouseClickSyntheticSteps || 0,
                mouseWheels: s.mouseWheels || 0,
                mouseWheelSyntheticSteps: s.mouseWheelSyntheticSteps || 0,
                typingBursts: s.typingBursts || 0,
                typingChars: s.typingChars || 0,
                guardBlocks: s.guardBlocks || 0,
                scriptEvalCalls: s.scriptEvalCalls || 0,
                inputErrors: s.inputErrors || 0,
                stalledCommands: s.stalledCommands || 0,
                upstreamErrors: s.upstreamErrors || 0,
                abandonedCommands,
                ...(entry.lastUpstreamError
                    ? { lastUpstreamError: { ...entry.lastUpstreamError } }
                    : {}),
                possibleMouseBypass,
            },
        });

        if (entry.abortListeners && entry.abortListeners.size > 0) {
            for (const fn of Array.from(entry.abortListeners)) {
                try {
                    fn();
                } catch {
                    // ignore
                }
            }
            entry.abortListeners.clear();
        }

        if (entry.pendingSynthetic && entry.pendingSynthetic.size > 0) {
            for (const pending of entry.pendingSynthetic.values()) {
                clearTimeout(pending.timer);
                pending.reject(new Error(reason));
            }
            entry.pendingSynthetic.clear();
        }

        try {
            if (
                entry.clientWs.readyState === WebSocketImpl.OPEN ||
                entry.clientWs.readyState === WebSocketImpl.CONNECTING
            ) {
                entry.clientWs.close(code, reason);
            }
        } catch {
            try {
                entry.clientWs.terminate?.();
            } catch {
                // ignore
            }
        }
        try {
            if (
                entry.upstreamWs.readyState === WebSocketImpl.OPEN ||
                entry.upstreamWs.readyState === WebSocketImpl.CONNECTING
            ) {
                entry.upstreamWs.close();
            }
        } catch {
            try {
                entry.upstreamWs.terminate?.();
            } catch {
                // ignore
            }
        }
    }

    function disconnectProfileSessions(
        profileId,
        reason = 'Profile or bound proxy stopped (Fail-Closed)',
    ) {
        for (const entry of Array.from(sessions)) {
            if (entry.profileId === profileId) {
                closeSessionPair(entry, 1011, reason);
            }
        }
        for (const claim of Array.from(connectingClaims)) {
            if (claim.profileId === profileId) {
                claim.abort?.(reason, 503, 'PROFILE_STOPPED');
            }
        }
    }

    function disconnectActiveSlotSessions(
        exceptProfileId = null,
        reason = 'Active target profile switched',
    ) {
        for (const entry of Array.from(sessions)) {
            if (
                entry.isActiveSlot &&
                (!exceptProfileId || entry.profileId !== exceptProfileId)
            ) {
                closeSessionPair(entry, 1001, reason);
            }
        }
        for (const claim of Array.from(connectingClaims)) {
            if (
                claim.isActiveSlot &&
                (!exceptProfileId || claim.profileId !== exceptProfileId)
            ) {
                claim.abort?.(reason, 409, 'ACTIVE_PROFILE_CHANGED');
            }
        }
    }

    function closeAll() {
        for (const entry of Array.from(sessions)) {
            closeSessionPair(entry, 1001, 'CDP Guard shutting down');
        }
        for (const claim of Array.from(connectingClaims)) {
            claim.abort?.('CDP Guard shutting down', 503, 'SERVICE_STOPPED');
        }
    }

    return {
        addSession: (entry) => sessions.add(entry),
        addClaim: (claim) => connectingClaims.add(claim),
        removeClaim: (claim) => connectingClaims.delete(claim),
        countProfileSessions,
        hasConflictingOccupancy,
        getActiveSlotProfileIds,
        getAllProfileSessionCounts,
        getProfileDiagnostics,
        getDiagnosticsSnapshot,
        notifySessionsChanged,
        flushSessionTypingSummary,
        closeSessionPair,
        disconnectProfileSessions,
        disconnectActiveSlotSessions,
        closeAll,
        getActiveSessionCount: () => sessions.size + connectingClaims.size,
        getActiveSlotSessionCount: () => {
            let count = 0;
            for (const entry of sessions) {
                if (!entry.closed && entry.isActiveSlot) {
                    count += 1;
                }
            }
            for (const claim of connectingClaims) {
                if (claim.isActiveSlot) {
                    count += 1;
                }
            }
            return count;
        },
    };
}
