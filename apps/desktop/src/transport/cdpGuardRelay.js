import { randomUUID } from 'node:crypto';
import WebSocket, { WebSocketServer } from 'ws';
import { fetchLocalDevToolsJson } from '../drivers/cdpDiscoveryClient.js';
import {
    authenticateAutomationRequest,
    createValidationError,
    sanitizeAutomationErrorDetails,
    sanitizeAutomationErrorMessage,
    verifyLoopbackRequestSecurity,
} from '../domain/automationPolicy.js';
import {
    BLOCKED_CDP_CONTEXT_METHODS,
    IGNORED_CDP_OVERRIDE_METHODS,
    MAX_CDP_HUMANIZE_INSERT_CHARS,
    buildCdpCommandsForTypingStep,
    buildGuardedBrowserWsUrl,
    buildGuardedPageWsUrl,
    extractCdpFrameSessionKey,
    inspectClientCdpMessage,
    parseCdpHttpRoute,
    parseCdpWsRoute,
    rewriteTargetList,
    rewriteVersionMetadata,
} from '../domain/cdpGuardPolicy.js';
import { createCdpSessionRegistry } from './cdpSessionRegistry.js';
import { attachCdpSessionBridge } from './cdpSessionBridge.js';

export {
    BLOCKED_CDP_CONTEXT_METHODS,
    IGNORED_CDP_OVERRIDE_METHODS,
    MAX_CDP_HUMANIZE_INSERT_CHARS,
    buildCdpCommandsForTypingStep,
    buildGuardedBrowserWsUrl,
    buildGuardedPageWsUrl,
    extractCdpFrameSessionKey,
    inspectClientCdpMessage,
    parseCdpHttpRoute,
    parseCdpWsRoute,
    rewriteTargetList,
    rewriteVersionMetadata,
};

function writeUpgradeError(
    socket,
    statusCode,
    statusText,
    message,
    errorCode = undefined,
    details = undefined,
) {
    try {
        const safeMessage = sanitizeAutomationErrorMessage(message, statusText);
        const safeDetails = sanitizeAutomationErrorDetails(details);
        const code =
            typeof errorCode === 'string' && errorCode
                ? errorCode
                : statusText.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
        const body = JSON.stringify({
            ok: false,
            error: {
                code,
                message: safeMessage,
                ...(safeDetails ? { details: safeDetails } : {}),
            },
        });
        socket.write(
            `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
                'Content-Type: application/json; charset=utf-8\r\n' +
                'Connection: close\r\n' +
                `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
                body,
        );
    } catch {
        // ignore socket write error
    } finally {
        try {
            socket.destroy();
        } catch {
            // ignore
        }
    }
}

export function createCdpGuard({
    backend,
    getBoundPort,
    getRequiredToken = () => null,
    isHumanizeInputEnabled = () => true,
    humanizeSpeed = 'normal',
    humanizeMaxBudgetMs = 3000,
    slowCommandWarnMs = 10000,
    watchdogIntervalMs = 2000,
    randInt = undefined,
    onSessionsChanged = null,
    onAuditEvent = null,
    fetchJson = fetchLocalDevToolsJson,
    WebSocketImpl = WebSocket,
    logger = console,
}) {
    if (!backend || typeof backend !== 'object') {
        throw new Error('createCdpGuard requires backend');
    }

    const wss = new WebSocketServer({ noServer: true });
    /** @type {Set<any>} */

    function emitAudit(event) {
        if (typeof onAuditEvent === 'function') {
            try {
                onAuditEvent(event);
            } catch {
                // ignore audit listener error
            }
        }
    }

    const registry = createCdpSessionRegistry({
        onSessionsChanged,
        emitAudit,
        WebSocketImpl,
        slowCommandWarnMs,
        maxRecentClosures: 30,
    });
    const {
        addSession,
        addClaim,
        removeClaim,
        countProfileSessions,
        hasConflictingOccupancy,
        getActiveSlotProfileIds,
        getAllProfileSessionCounts,
        getProfileDiagnostics,
        getDiagnosticsSnapshot,
        notifySessionsChanged,
        disconnectProfileSessions,
        disconnectActiveSlotSessions,
        closeAll,
        getActiveSessionCount,
        getActiveSlotSessionCount,
    } = registry;

    async function handleHttpDiscovery(req, res, pathname) {
        const route = parseCdpHttpRoute(pathname);
        if (!route) {
            return false;
        }

        if (req.method !== 'GET') {
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.discovery.rejected',
                outcome: 'blocked',
                profileId: route.profileId || undefined,
                message: `CDP 发现接口拒绝不支持的方法 (${req.method})`,
                details: {
                    statusCode: 405,
                    errorCode: 'METHOD_NOT_ALLOWED',
                    method: req.method,
                    route: pathname,
                },
            });
            res.writeHead(405, {
                'Content-Type': 'application/json; charset=utf-8',
                Allow: 'GET',
            });
            res.end(
                JSON.stringify({
                    ok: false,
                    error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET' },
                }),
            );
            return true;
        }

        const boundPort = getBoundPort();
        let resolved;
        try {
            resolved = await backend.resolveGuardedCdpTarget(route.profileId);
        } catch (err) {
            const statusCode =
                err && typeof err === 'object' && Number.isInteger(err.statusCode)
                    ? err.statusCode
                    : 503;
            const errCode =
                err && typeof err === 'object' && typeof err.code === 'string'
                    ? err.code
                    : 'TARGET_UNAVAILABLE';
            const safeReason = sanitizeAutomationErrorMessage(err);
            logger?.warn?.(
                `[CDPGuard] Discovery rejected (${statusCode}): ${safeReason}`,
            );
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.discovery.rejected',
                outcome: 'blocked',
                profileId: route.profileId || undefined,
                message: `CDP 发现接口请求被拒绝 (${statusCode}): ${safeReason}`,
                details: {
                    statusCode,
                    errorCode: errCode,
                    route: pathname,
                    isActiveSlot: route.isActiveSlot,
                },
            });
            throw err;
        }

        const discoveryPath = route.kind === 'version' ? '/json/version' : '/json/list';
        let rawPayload;
        try {
            rawPayload = await fetchJson(
                resolved.internalDebugPort,
                discoveryPath,
            );
        } catch (err) {
            const safeMsg = sanitizeAutomationErrorMessage(
                err,
                'Failed to query upstream browser DevTools endpoint',
            );
            const isTimeout = /timed out/i.test(safeMsg);
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.discovery.error',
                outcome: 'error',
                profileId: resolved.profileId,
                profileName: resolved.name,
                message: `CDP 发现接口查询失败（${discoveryPath}）：${safeMsg}`,
                details: {
                    route: discoveryPath,
                    isActiveSlot: route.isActiveSlot,
                    errorCode: isTimeout
                        ? 'UPSTREAM_DEVTOOLS_TIMEOUT'
                        : 'UPSTREAM_DEVTOOLS_UNAVAILABLE',
                },
            });
            throw createValidationError(
                `Upstream browser DevTools endpoint failed on ${discoveryPath}: ${safeMsg}`,
                isTimeout
                    ? 'UPSTREAM_DEVTOOLS_TIMEOUT'
                    : 'UPSTREAM_DEVTOOLS_UNAVAILABLE',
                isTimeout ? 504 : 502,
                {
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                    route: discoveryPath,
                    hint: 'Check profile health via list_profiles or diagnostics; restart the profile if Chrome stopped responding.',
                },
            );
        }

        if (route.kind === 'version') {
            const payload = rewriteVersionMetadata(rawPayload, {
                boundPort,
                profileId: resolved.profileId,
                isActiveSlot: route.isActiveSlot,
            });
            res.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type': 'application/json; charset=utf-8',
            });
            res.end(JSON.stringify(payload));
            return true;
        }

        const payload = rewriteTargetList(rawPayload, {
            boundPort,
            profileId: resolved.profileId,
            isActiveSlot: route.isActiveSlot,
        });
        res.writeHead(200, {
            'Cache-Control': 'no-store',
            'Content-Type': 'application/json; charset=utf-8',
        });
        res.end(JSON.stringify(payload));
        return true;
    }

    async function handleUpgrade(req, socket, head) {
        const boundPort = getBoundPort();
        const securityCheck = verifyLoopbackRequestSecurity(req, boundPort);
        if (!securityCheck.ok) {
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.upgrade.rejected',
                outcome: 'blocked',
                message: `CDP 连接升级被安全策略拒绝 (${securityCheck.status}): ${securityCheck.message}`,
                details: {
                    statusCode: securityCheck.status,
                    errorCode: securityCheck.code,
                },
            });
            writeUpgradeError(
                socket,
                securityCheck.status,
                'Forbidden',
                securityCheck.message,
                securityCheck.code,
            );
            return;
        }

        const requiredToken =
            typeof getRequiredToken === 'function' ? getRequiredToken() : null;
        const authCheck = authenticateAutomationRequest(
            req,
            requiredToken,
            boundPort,
        );
        if (!authCheck.ok) {
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.upgrade.rejected',
                outcome: 'blocked',
                message: `CDP 连接升级鉴权失败 (${authCheck.status}): ${authCheck.code}`,
                details: {
                    statusCode: authCheck.status,
                    errorCode: authCheck.code,
                },
            });
            writeUpgradeError(
                socket,
                authCheck.status,
                authCheck.status === 401 ? 'Unauthorized' : 'Bad Request',
                authCheck.message,
                authCheck.code,
            );
            return;
        }

        const pathname = authCheck.pathname;

        const wsRoute = parseCdpWsRoute(pathname);
        if (!wsRoute) {
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.upgrade.rejected',
                outcome: 'blocked',
                message: `CDP 连接路径无效 (404): ${pathname}`,
                details: {
                    statusCode: 404,
                    errorCode: 'UNKNOWN_CDP_PATH',
                },
            });
            writeUpgradeError(
                socket,
                404,
                'Not Found',
                `Unknown CDP WebSocket path: ${pathname}`,
                'UNKNOWN_CDP_PATH',
            );
            return;
        }

        let resolved;
        try {
            resolved = await backend.resolveGuardedCdpTarget(
                wsRoute.isActiveSlot ? null : wsRoute.profileId,
            );
            if (wsRoute.isActiveSlot && wsRoute.profileId && wsRoute.profileId !== resolved.profileId) {
                emitAudit({
                    level: 'warn',
                    category: 'automation',
                    actor: 'cdp',
                    action: 'cdp.upgrade.rejected',
                    outcome: 'blocked',
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                    message: `CDP 默认槽连接拒绝 (409)：当前默认环境已切换为 [${resolved.name}]`,
                    details: {
                        statusCode: 409,
                        errorCode: 'ACTIVE_PROFILE_CHANGED',
                        requestedProfileId: wsRoute.profileId,
                        activeProfileId: resolved.profileId,
                    },
                });
                writeUpgradeError(
                    socket,
                    409,
                    'Conflict',
                    'Active profile changed. Refresh discovery.',
                    'ACTIVE_PROFILE_CHANGED',
                    {
                        requestedProfileId: wsRoute.profileId,
                        activeProfileId: resolved.profileId,
                        activeProfileName: resolved.name,
                    },
                );
                return;
            }
        } catch (err) {
            const statusCode =
                err &&
                typeof err === 'object' &&
                Number.isInteger(err.statusCode)
                    ? err.statusCode
                    : 503;
            const errCode =
                err && typeof err === 'object' && typeof err.code === 'string'
                    ? err.code
                    : statusCode === 409
                      ? 'CONFLICT'
                      : 'TARGET_UNAVAILABLE';
            const errDetails =
                err && typeof err === 'object' ? err.details : undefined;
            const safeReason = sanitizeAutomationErrorMessage(err);
            logger?.warn?.(
                `[CDPGuard] Upgrade rejected (${statusCode}): ${safeReason}`,
            );
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.upgrade.rejected',
                outcome: 'blocked',
                profileId: wsRoute.profileId || undefined,
                message: `CDP 连接升级被拒绝 (${statusCode}): ${safeReason}`,
                details: {
                    statusCode,
                    errorCode: errCode,
                    targetType: wsRoute.targetType,
                    isActiveSlot: wsRoute.isActiveSlot,
                },
            });
            writeUpgradeError(
                socket,
                statusCode,
                statusCode === 409 ? 'Conflict' : 'Service Unavailable',
                err instanceof Error ? err.message : 'Target unavailable',
                errCode,
                errDetails,
            );
            return;
        }

        // Atomic single-owner occupancy check before upstream handshake (no await between check & claim)
        if (hasConflictingOccupancy(resolved.profileId, wsRoute)) {
            const activeCount = countProfileSessions(resolved.profileId);
            const busyMsg = `Profile "${resolved.name}" is already occupied by an active AI CDP session. Pick another idle profile via list_profiles(status="idle") or disconnect the existing CDP session first.`;
            logger?.warn?.(
                `[CDPGuard] Upgrade rejected (409 PROFILE_BUSY): ${resolved.name}`,
            );
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.upgrade.rejected',
                outcome: 'blocked',
                profileId: resolved.profileId,
                profileName: resolved.name,
                message: `拒绝 CDP 接入 [${resolved.name}]：环境正被其他 AI 会话占用`,
                details: {
                    statusCode: 409,
                    errorCode: 'PROFILE_BUSY',
                    targetType: wsRoute.targetType,
                    isActiveSlot: wsRoute.isActiveSlot,
                    activeCdpSessions: activeCount,
                },
            });
            writeUpgradeError(
                socket,
                409,
                'Conflict',
                busyMsg,
                'PROFILE_BUSY',
                {
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                    activeCdpSessions: activeCount,
                    targetType: wsRoute.targetType,
                    hint: 'Select another available profile via list_profiles(status="idle") or close the active CDP client first.',
                },
            );
            return;
        }

        const claim = {
            profileId: resolved.profileId,
            targetType: wsRoute.targetType,
            targetId: wsRoute.targetId || '',
            isActiveSlot: Boolean(wsRoute.isActiveSlot),
            aborted: false,
            abort: null,
        };
        addClaim(claim);
        let claimReleased = false;
        const releaseClaim = () => {
            if (claimReleased) return;
            claimReleased = true;
            removeClaim(claim);
        };
        socket.once('close', releaseClaim);

        const upstreamUrl =
            wsRoute.targetType === 'browser'
                ? resolved.internalWsEndpoint
                : `ws://127.0.0.1:${resolved.internalDebugPort}/devtools/page/${encodeURIComponent(wsRoute.targetId)}`;

        let upstreamWs;
        try {
            upstreamWs = new WebSocketImpl(upstreamUrl, {
                perMessageDeflate: false,
                maxPayload: 128 * 1024 * 1024,
            });
        } catch (err) {
            releaseClaim();
            socket.off('close', releaseClaim);
            const safeMsg = sanitizeAutomationErrorMessage(
                err,
                'Upstream connect failed',
            );
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.upgrade.failed',
                outcome: 'error',
                profileId: resolved.profileId,
                profileName: resolved.name,
                message: `连接浏览器内部 CDP 端点失败：${safeMsg}`,
                details: {
                    errorCode: 'UPSTREAM_CONNECT_FAILED',
                    targetType: wsRoute.targetType,
                },
            });
            writeUpgradeError(
                socket,
                502,
                'Bad Gateway',
                safeMsg,
                'UPSTREAM_CONNECT_FAILED',
                {
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                    targetType: wsRoute.targetType,
                },
            );
            return;
        }

        let opened = false;
        const connectStartedAt = Date.now();
        const connectTimer = setTimeout(() => {
            if (!opened && !claim.aborted) {
                releaseClaim();
                socket.off('close', releaseClaim);
                const elapsedMs = Math.max(0, Date.now() - connectStartedAt);
                try {
                    upstreamWs.terminate?.();
                } catch {
                    // ignore
                }
                emitAudit({
                    level: 'warn',
                    category: 'automation',
                    actor: 'cdp',
                    action: 'cdp.upgrade.failed',
                    outcome: 'error',
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                    durationMs: elapsedMs,
                    message: `连接浏览器内部 CDP 端点超时（${wsRoute.targetType}，耗时 ${elapsedMs}ms，上限 5000ms）`,
                    details: {
                        errorCode: 'UPSTREAM_CONNECT_TIMEOUT',
                        targetType: wsRoute.targetType,
                        elapsedMs,
                        timeoutMs: 5000,
                    },
                });
                writeUpgradeError(
                    socket,
                    504,
                    'Gateway Timeout',
                    `Timed out connecting to browser CDP ${wsRoute.targetType} endpoint after ${elapsedMs}ms (limit 5000ms)`,
                    'UPSTREAM_CONNECT_TIMEOUT',
                    {
                        profileId: resolved.profileId,
                        profileName: resolved.name,
                        targetType: wsRoute.targetType,
                        elapsedMs,
                        timeoutMs: 5000,
                    },
                );
            }
        }, 5000);

        claim.abort = (reason, statusCode = 503, code = 'UPGRADE_ABORTED') => {
            if (claim.aborted || opened) return;
            claim.aborted = true;
            clearTimeout(connectTimer);
            releaseClaim();
            socket.off('close', releaseClaim);
            try {
                upstreamWs.terminate?.();
            } catch {
                // ignore
            }
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.upgrade.rejected',
                outcome: 'blocked',
                profileId: resolved.profileId,
                profileName: resolved.name,
                message: `CDP 握手被中止 (${statusCode}): ${reason}`,
                details: {
                    statusCode,
                    errorCode: code,
                    targetType: wsRoute.targetType,
                    isActiveSlot: wsRoute.isActiveSlot,
                },
            });
            writeUpgradeError(
                socket,
                statusCode,
                statusCode === 409 ? 'Conflict' : 'Service Unavailable',
                reason,
                code,
                {
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                },
            );
        };

        upstreamWs.once('error', (err) => {
            if (!opened && !claim.aborted) {
                clearTimeout(connectTimer);
                releaseClaim();
                socket.off('close', releaseClaim);
                const safeMsg = sanitizeAutomationErrorMessage(
                    err,
                    'Failed to connect to browser CDP endpoint',
                );
                emitAudit({
                    level: 'warn',
                    category: 'automation',
                    actor: 'cdp',
                    action: 'cdp.upgrade.failed',
                    outcome: 'error',
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                    message: `连接浏览器内部 CDP 端点失败：${safeMsg}`,
                    details: {
                        errorCode: 'UPSTREAM_CONNECT_ERROR',
                        targetType: wsRoute.targetType,
                    },
                });
                writeUpgradeError(
                    socket,
                    502,
                    'Bad Gateway',
                    safeMsg,
                    'UPSTREAM_CONNECT_ERROR',
                    {
                        profileId: resolved.profileId,
                        profileName: resolved.name,
                        targetType: wsRoute.targetType,
                    },
                );
            }
        });

        upstreamWs.once('open', () => {
            if (claim.aborted) {
                upstreamWs.terminate();
                return;
            }
            opened = true;
            clearTimeout(connectTimer);

            // Discovery and the upstream connection may straddle an active-target switch.
            const snapshot = wsRoute.isActiveSlot && backend.getActiveTargetSnapshot?.();
            if (snapshot && snapshot.activeProfileId !== resolved.profileId) {
                releaseClaim();
                socket.off('close', releaseClaim);
                upstreamWs.terminate();
                emitAudit({
                    level: 'warn',
                    category: 'automation',
                    actor: 'cdp',
                    action: 'cdp.upgrade.rejected',
                    outcome: 'blocked',
                    profileId: resolved.profileId,
                    profileName: resolved.name,
                    message: `CDP 默认槽握手期间目标环境已切换，连接已中止`,
                    details: {
                        statusCode: 409,
                        errorCode: 'ACTIVE_PROFILE_CHANGED',
                        requestedProfileId: resolved.profileId,
                        activeProfileId: snapshot.activeProfileId,
                    },
                });
                writeUpgradeError(
                    socket,
                    409,
                    'Conflict',
                    'Active profile changed. Refresh discovery.',
                    'ACTIVE_PROFILE_CHANGED',
                    {
                        requestedProfileId: resolved.profileId,
                        activeProfileId: snapshot.activeProfileId,
                        activeProfileName: snapshot.activeProfileName,
                    },
                );
                return;
            }
            if (socket.destroyed) {
                releaseClaim();
                socket.off('close', releaseClaim);
                upstreamWs.terminate();
                return;
            }
            wss.handleUpgrade(req, socket, head, (clientWs) => {
                const startedAt = Date.now();
                const entry = {
                    profileId: resolved.profileId,
                    profileName: resolved.name || '',
                    targetType: wsRoute.targetType,
                    targetId: wsRoute.targetId || '',
                    isActiveSlot: wsRoute.isActiveSlot,
                    auditSessionId: randomUUID().slice(0, 8),
                    startedAt,
                    lastClientMessageAt: startedAt,
                    lastUpstreamMessageAt: startedAt,
                    lastUpstreamError: null,
                    watchdogTimer: null,
                    clientWs,
                    upstreamWs,
                    closed: false,
                    syntheticSeq: 1000000000,
                    pendingSynthetic: new Map(),
                    pendingClientReplies: new Map(),
                    abortListeners: new Set(),
                    sessionStates: new Map(),
                    stats: {
                        mouseMoves: 0,
                        mouseMoveSyntheticSteps: 0,
                        mouseClicks: 0,
                        mouseClickSyntheticSteps: 0,
                        mouseWheels: 0,
                        mouseWheelSyntheticSteps: 0,
                        typingBursts: 0,
                        typingChars: 0,
                        guardBlocks: 0,
                        scriptEvalCalls: 0,
                        inputErrors: 0,
                        stalledCommands: 0,
                        upstreamErrors: 0,
                    },
                };
                addSession(entry);
                releaseClaim();
                socket.off('close', releaseClaim);
                notifySessionsChanged();


                attachCdpSessionBridge({
                    entry,
                    wsRoute,
                    backend,
                    registry,
                    WebSocketImpl,
                    isHumanizeInputEnabled,
                    humanizeSpeed,
                    humanizeMaxBudgetMs,
                    slowCommandWarnMs,
                    watchdogIntervalMs,
                    randInt,
                    emitAudit,
                    logger,
                });
            });
        });
    }

    return {
        handleHttpDiscovery,
        handleUpgrade,
        disconnectProfileSessions,
        disconnectActiveSlotSessions,
        closeAll,
        closeAllSessions: closeAll,
        getActiveSessionCount,
        getProfileSessionCount: (profileId) => countProfileSessions(profileId),
        getActiveSlotSessionCount,
        getActiveSlotProfileIds,
        getAllProfileSessionCounts,
        getProfileDiagnostics,
        getDiagnosticsSnapshot,
    };
}
