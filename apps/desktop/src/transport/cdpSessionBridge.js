import { sanitizeAutomationErrorMessage } from '../domain/automationPolicy.js';
import {
    extractCdpResponseId,
    getRawFrameByteLength,
} from '../domain/cdpGuardPolicy.js';
import { pickInitialCursorPoint } from '../domain/humanPointerPolicy.js';
import { startCdpCommandWatchdog } from './cdpCommandWatchdog.js';
import { createCdpClientMessageHandler } from './cdpInputShaper.js';

/**
 * Attaches the slow-command watchdog, bidirectional message forwarding, input
 * shaping, and lifecycle cleanup handlers to an upgraded CDP Guard session.
 */
export function attachCdpSessionBridge({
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
}) {
    const { clientWs, upstreamWs } = entry;
    const { closeSessionPair, flushSessionTypingSummary } = registry;

    startCdpCommandWatchdog({
        entry,
        slowCommandWarnMs,
        watchdogIntervalMs,
        emitAudit,
    });

    const initialHumanizeEnabled = Boolean(
        isHumanizeInputEnabled?.(),
    );
    emitAudit({
        level: 'info',
        category: 'automation',
        actor: 'cdp',
        action: 'cdp.session.open',
        outcome: 'ok',
        profileId: entry.profileId,
        profileName: entry.profileName,
        sessionId: entry.auditSessionId,
        message: `CDP 会话已建立（${wsRoute.isActiveSlot ? '默认活跃端口' : '环境专属端点'} · ${wsRoute.targetType} · 拟人输入${initialHumanizeEnabled ? '已开启' : '已关闭'}）`,
        details: {
            targetType: wsRoute.targetType,
            isActiveSlot: wsRoute.isActiveSlot,
            humanizeInput: initialHumanizeEnabled,
        },
    });


    function trackPendingClientReply(meta, phase = 'upstream') {
        if (!meta || meta.id === undefined || meta.id === null) {
            return;
        }
        const nowMs = Date.now();
        entry.pendingClientReplies.set(meta.id, {
            id: meta.id,
            method: meta.method || 'unknown',
            sessionId: meta.sessionId || undefined,
            receivedAt: nowMs,
            sentAt: nowMs,
            phase,
            warned: false,
            targetDetached: false,
        });
    }

    function forwardToUpstream(frameData, isBinary, meta = null) {
        if (meta && meta.id !== undefined && meta.id !== null) {
            const existing = entry.pendingClientReplies.get(meta.id);
            if (existing) {
                existing.phase = 'upstream';
                existing.sentAt = Date.now();
            } else {
                trackPendingClientReply(meta, 'upstream');
            }
        }
        if (upstreamWs.readyState !== WebSocketImpl.OPEN) {
            if (meta && meta.id !== undefined && meta.id !== null) {
                entry.pendingClientReplies.delete(meta.id);
                sendClientErrorReply(
                    meta.id,
                    meta.sessionId,
                    new Error(
                        `Upstream browser CDP socket is not open while forwarding ${meta.method || 'CDP command'}`,
                    ),
                );
            }
            closeSessionPair(
                entry,
                1011,
                'Upstream browser CDP socket is not open',
            );
            return false;
        }
        try {
            upstreamWs.send(frameData, { binary: Boolean(isBinary) });
            return true;
        } catch (sendErr) {
            const safeMsg = sanitizeAutomationErrorMessage(
                sendErr,
                'Failed to forward CDP command to browser',
            );
            if (meta && meta.id !== undefined && meta.id !== null) {
                entry.pendingClientReplies.delete(meta.id);
                sendClientErrorReply(
                    meta.id,
                    meta.sessionId,
                    new Error(
                        `Failed to forward ${meta.method || 'CDP command'} to browser: ${safeMsg}`,
                    ),
                );
            }
            emitAudit({
                level: 'warn',
                category: 'automation',
                actor: 'cdp',
                action: 'cdp.forward.error',
                outcome: 'error',
                profileId: entry.profileId,
                profileName: entry.profileName,
                sessionId: entry.auditSessionId,
                message: `转发 CDP 命令到浏览器失败（${meta?.method || 'unknown'}）：${safeMsg}`,
                details: {
                    method: meta?.method || 'unknown',
                    cdpSessionId: meta?.sessionId || undefined,
                },
            });
            closeSessionPair(
                entry,
                1011,
                `Browser forward error: ${safeMsg}`,
            );
            return false;
        }
    }

    function isEntryHealthy() {
        if (entry.closed) return false;
        if (
            clientWs.readyState !== WebSocketImpl.OPEN ||
            upstreamWs.readyState !== WebSocketImpl.OPEN
        ) {
            return false;
        }
        if (
            typeof backend.isProfileProxyHealthy === 'function' &&
            !backend.isProfileProxyHealthy(entry.profileId)
        ) {
            closeSessionPair(
                entry,
                1011,
                'Bound proxy disconnected (Fail-Closed)',
            );
            return false;
        }
        return true;
    }

    function sendClientReply(payload) {
        if (payload && payload.id !== undefined && payload.id !== null) {
            entry.pendingClientReplies.delete(payload.id);
        }
        try {
            if (
                !entry.closed &&
                clientWs.readyState === WebSocketImpl.OPEN
            ) {
                clientWs.send(JSON.stringify(payload));
            }
        } catch (sendErr) {
            logger?.warn?.(
                `[CDPGuard] Reply failed: ${sanitizeAutomationErrorMessage(sendErr)}`,
            );
        }
    }

    function sleepAbortable(ms) {
        if (!isEntryHealthy()) return Promise.resolve(false);
        if (!Number.isFinite(ms) || ms <= 0) {
            return Promise.resolve(true);
        }
        return new Promise((resolve) => {
            let remaining = Math.round(ms);
            let timer = null;
            let finished = false;

            const finish = (ok) => {
                if (finished) return;
                finished = true;
                if (timer !== null) {
                    clearTimeout(timer);
                    timer = null;
                }
                entry.abortListeners.delete(onAbort);
                resolve(ok);
            };

            const onAbort = () => finish(false);
            entry.abortListeners.add(onAbort);

            const tick = () => {
                if (!isEntryHealthy()) {
                    finish(false);
                    return;
                }
                if (remaining <= 0) {
                    finish(true);
                    return;
                }
                const slice = Math.min(remaining, 35);
                remaining -= slice;
                timer = setTimeout(tick, slice);
            };

            tick();
        });
    }

    function nextSyntheticCallId() {
        entry.syntheticSeq += 1;
        if (entry.syntheticSeq > 1900000000) {
            entry.syntheticSeq = 1000000001;
        }
        return entry.syntheticSeq;
    }

    function sendSyntheticUpstream(method, params, sessionId) {
        if (!isEntryHealthy()) {
            return Promise.reject(new Error('CDP session closed'));
        }
        const callId = nextSyntheticCallId();
        const startedAt = Date.now();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (entry.pendingSynthetic.has(callId)) {
                    entry.pendingSynthetic.delete(callId);
                    const elapsedMs = Math.max(
                        0,
                        Date.now() - startedAt,
                    );
                    reject(
                        new Error(
                            `Synthetic CDP command timed out: ${method} after ${elapsedMs}ms (limit 5000ms)`,
                        ),
                    );
                }
            }, 5000);
            entry.pendingSynthetic.set(callId, {
                resolve,
                reject,
                timer,
            });
            try {
                const frame = {
                    id: callId,
                    method,
                    params,
                    ...(sessionId ? { sessionId } : {}),
                };
                upstreamWs.send(JSON.stringify(frame));
            } catch (err) {
                clearTimeout(timer);
                entry.pendingSynthetic.delete(callId);
                reject(err);
            }
        });
    }

    function sendClientErrorReply(id, sessionId, err) {
        if (id === undefined || id === null) return;
        const cdpError =
            err &&
            typeof err === 'object' &&
            err.cdpError &&
            typeof err.cdpError === 'object'
                ? err.cdpError
                : {
                      code: -32000,
                      message: sanitizeAutomationErrorMessage(
                          err,
                          'CDP Guard input shaping failed',
                      ),
                  };
        sendClientReply({
            id,
            ...(sessionId ? { sessionId } : {}),
            error: cdpError,
        });
    }

    async function sendSyntheticChecked(method, params, sessionId) {
        const ack = await sendSyntheticUpstream(
            method,
            params,
            sessionId,
        );
        if (ack?.error) {
            const wrapped = new Error(
                typeof ack.error.message === 'string'
                    ? ack.error.message
                    : `Synthetic CDP command failed: ${method}`,
            );
            wrapped.cdpError = ack.error;
            throw wrapped;
        }
        return ack;
    }

    async function dispatchPipelinedSyntheticSteps(
        stepDescriptors,
        sessionId,
    ) {
        let firstError = null;
        const inflight = [];
        let dispatched = 0;

        for (const step of stepDescriptors) {
            if (firstError) break;
            if (step.delayBeforeMs > 0) {
                const ok = await sleepAbortable(step.delayBeforeMs);
                if (!ok) {
                    return { completed: false, dispatched };
                }
            } else if (!isEntryHealthy()) {
                return { completed: false, dispatched };
            }
            if (firstError) break;
            const pending = sendSyntheticChecked(
                step.method,
                step.params,
                sessionId,
            ).catch((err) => {
                if (!firstError) firstError = err;
            });
            inflight.push(pending);
            dispatched += 1;
        }

        if (inflight.length > 0) {
            await Promise.all(inflight);
        }
        if (firstError) {
            throw firstError;
        }
        return { completed: isEntryHealthy(), dispatched };
    }

    function getSessionState(sessionKey) {
        let state = entry.sessionStates.get(sessionKey);
        if (!state) {
            const initialCursor = pickInitialCursorPoint(randInt);
            state = {
                queueTail: Promise.resolve(),
                pendingCount: 0,
                burstStartedAt: 0,
                lastKeyDownAt: 0,
                lastKeyDownToken: '',
                lastDownPauseBoundary: false,
                lastCharCompletedAt: 0,
                lastWasPause: false,
                streakCount: 0,
                pacedKeyCount: 0,
                pacedBurstStartAt: 0,
                cursorX: initialCursor.x,
                cursorY: initialCursor.y,
                lastMouseMoveAt: 0,
                lastMoveSummary: null,
                activePress: null,
                lastClickRawX: -999,
                lastClickRawY: -999,
                lastClickAdjusted: null,
                lastWheelAt: 0,
            };
            entry.sessionStates.set(sessionKey, state);
        }
        return state;
    }

    function resetTypingBurstState(state, trigger = 'transition') {
        flushSessionTypingSummary(entry, state, trigger);
        state.streakCount = 0;
        state.burstStartedAt = 0;
        state.lastCharCompletedAt = 0;
        state.lastKeyDownAt = 0;
        state.lastWasPause = false;
    }

    function enqueueSessionWork(
        sessionKey,
        workFn,
        replyMeta = null,
    ) {
        const state = getSessionState(sessionKey);
        state.pendingCount += 1;
        state.queueTail = state.queueTail
            .then(() => workFn(state))
            .catch((err) => {
                if (!entry.closed) {
                    const safeMsg =
                        sanitizeAutomationErrorMessage(err);
                    entry.stats.inputErrors += 1;
                    logger?.warn?.(
                        `[CDPGuard] Input shaper error: ${safeMsg}`,
                    );
                    emitAudit({
                        level: 'warn',
                        category: 'automation',
                        actor: 'cdp',
                        action: 'cdp.input.error',
                        outcome: 'error',
                        profileId: entry.profileId,
                        profileName: entry.profileName,
                        sessionId: entry.auditSessionId,
                        message: `CDP 输入整形失败: ${safeMsg}`,
                        details: {
                            action: replyMeta?.action || 'unknown',
                        },
                    });
                    if (
                        replyMeta &&
                        replyMeta.id !== undefined &&
                        replyMeta.id !== null
                    ) {
                        sendClientErrorReply(
                            replyMeta.id,
                            replyMeta.sessionId,
                            err,
                        );
                    }
                }
            })
            .finally(() => {
                state.pendingCount = Math.max(
                    0,
                    state.pendingCount - 1,
                );
            });
    }

    clientWs.on(
        'message',
        createCdpClientMessageHandler({
            entry,
            WebSocketImpl,
            isHumanizeInputEnabled,
            humanizeSpeed,
            humanizeMaxBudgetMs,
            randInt,
            emitAudit,
            isEntryHealthy,
            trackPendingClientReply,
            forwardToUpstream,
            sendClientReply,
            sleepAbortable,
            sendSyntheticUpstream,
            sendSyntheticChecked,
            dispatchPipelinedSyntheticSteps,
            enqueueSessionWork,
            resetTypingBurstState,
            flushSessionTypingSummary,
        }),
    );

    upstreamWs.on('message', (data, isBinary) => {
        const nowMs = Date.now();
        entry.lastUpstreamMessageAt = nowMs;

        if (!isBinary) {
            const responseId = extractCdpResponseId(data);
            if (
                responseId !== null &&
                entry.pendingSynthetic.size > 0 &&
                entry.pendingSynthetic.has(responseId)
            ) {
                const byteLen = getRawFrameByteLength(data);
                if (byteLen <= 262144) {
                    try {
                        const text = Buffer.isBuffer(data)
                            ? data.toString('utf8')
                            : String(data);
                        const parsed = JSON.parse(text);
                        const pending =
                            entry.pendingSynthetic.get(responseId);
                        entry.pendingSynthetic.delete(responseId);
                        clearTimeout(pending.timer);
                        pending.resolve(parsed);
                        return;
                    } catch {
                        // fall through to pass-through
                    }
                }
            }

            if (
                responseId !== null &&
                entry.pendingClientReplies.has(responseId)
            ) {
                const reqInfo =
                    entry.pendingClientReplies.get(responseId);
                entry.pendingClientReplies.delete(responseId);
                const byteLen = getRawFrameByteLength(data);
                if (byteLen > 0 && byteLen <= 8192) {
                    const text = Buffer.isBuffer(data)
                        ? data.toString('utf8')
                        : typeof data === 'string'
                          ? data
                          : '';
                    if (text.includes('"error"')) {
                        try {
                            const parsed = JSON.parse(text);
                            if (parsed && parsed.error) {
                                entry.stats.upstreamErrors += 1;
                                entry.lastUpstreamError = {
                                    at: new Date(nowMs).toISOString(),
                                    method: reqInfo.method,
                                    ...(reqInfo.sessionId
                                        ? {
                                              cdpSessionId:
                                                  reqInfo.sessionId,
                                          }
                                        : {}),
                                    code:
                                        typeof parsed.error.code ===
                                        'number'
                                            ? parsed.error.code
                                            : undefined,
                                    message:
                                        sanitizeAutomationErrorMessage(
                                            parsed.error.message,
                                            'Upstream CDP error',
                                        ),
                                };
                            }
                        } catch {
                            // ignore malformed frame
                        }
                    }
                }
            } else if (
                responseId === null &&
                entry.pendingClientReplies.size > 0
            ) {
                const byteLen = getRawFrameByteLength(data);
                if (byteLen > 0 && byteLen <= 4096) {
                    const text = Buffer.isBuffer(data)
                        ? data.toString('utf8')
                        : typeof data === 'string'
                          ? data
                          : '';
                    if (text.includes('"Target.detachedFromTarget"')) {
                        try {
                            const parsed = JSON.parse(text);
                            const detachedId =
                                parsed?.params?.sessionId;
                            if (
                                typeof detachedId === 'string' &&
                                detachedId
                            ) {
                                for (const reqInfo of entry.pendingClientReplies.values()) {
                                    if (
                                        reqInfo.sessionId ===
                                        detachedId
                                    ) {
                                        reqInfo.targetDetached = true;
                                    }
                                }
                            }
                        } catch {
                            // ignore malformed event
                        }
                    }
                }
            }
        }

        if (clientWs.readyState === WebSocketImpl.OPEN) {
            try {
                clientWs.send(data, { binary: Boolean(isBinary) });
            } catch {
                // close handler will clean up the broken socket pair
            }
        }
    });

    clientWs.once('close', () => {
        closeSessionPair(entry, 1000, 'Client disconnected');
    });
    clientWs.once('error', () => {
        closeSessionPair(entry, 1011, 'Client socket error');
    });
    upstreamWs.once('close', () => {
        closeSessionPair(entry, 1001, 'Browser disconnected');
    });
    upstreamWs.once('error', () => {
        closeSessionPair(entry, 1011, 'Browser socket error');
    });
}
