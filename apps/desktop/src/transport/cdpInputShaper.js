import {
    SHIFT_LEFT_UP_PARAMS,
    buildCdpCommandsForTypingStep,
    extractCdpFrameSessionKey,
    extractCdpRequestMeta,
    inspectClientCdpMessage,
} from '../domain/cdpGuardPolicy.js';
import {
    computeCdpKeyPacingDelayMs,
    isPauseBoundaryChar,
} from '../domain/humanTypingPolicy.js';
import {
    buildHumanMouseApproachSteps,
    buildHumanWheelSteps,
    computeHumanClickDwellMs,
    computeHumanPointerSettleMs,
    computeHumanPreClickPauseMs,
    computeSafeClickJitterPoint,
} from '../domain/humanPointerPolicy.js';

/**
 * Builds the clientWs 'message' handler implementing CDP Guard policy checks
 * and humanized pointer/keyboard/wheel shaping.
 */
export function createCdpClientMessageHandler({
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
}) {
    const { upstreamWs } = entry;

    return (data, isBinary) => {
        if (!isEntryHealthy()) {
            return;
        }
        entry.lastClientMessageAt = Date.now();
        let requestMeta = null;

        if (!isBinary) {
            const humanizeActive = Boolean(
                isHumanizeInputEnabled?.(),
            );
            const verdict = inspectClientCdpMessage(data, {
                humanizeInput: humanizeActive,
                speed: humanizeSpeed,
                maxBudgetMs: humanizeMaxBudgetMs,
                randInt,
            });

            if (verdict.action === 'reply') {
                entry.stats.guardBlocks += 1;
                emitAudit({
                    level:
                        verdict.reason ===
                        'blocked_incognito_context'
                            ? 'warn'
                            : 'info',
                    category: 'automation',
                    actor: 'cdp',
                    action: 'cdp.guard.block',
                    outcome: 'blocked',
                    profileId: entry.profileId,
                    profileName: entry.profileName,
                    sessionId: entry.auditSessionId,
                    message:
                        verdict.reason ===
                        'blocked_incognito_context'
                            ? `CDP 守卫已拦截新建无痕上下文 (${verdict.method})`
                            : `CDP 守卫已忽略外部覆盖指令 (${verdict.method})`,
                    details: {
                        reason: verdict.reason,
                        method: verdict.method,
                    },
                });
                sendClientReply(verdict.payload);
                return;
            }

            if (verdict.action === 'humanize_insert_text') {
                const sessionKey = verdict.sessionId || '__root__';
                trackPendingClientReply(
                    {
                        id: verdict.id,
                        method: 'Input.insertText',
                        sessionId: verdict.sessionId,
                    },
                    'shaping',
                );
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        const startedAt = Date.now();
                        let shiftDown = false;
                        try {
                            for (const step of verdict.plan.steps) {
                                if (step.delayBeforeMs > 0) {
                                    const ok = await sleepAbortable(
                                        step.delayBeforeMs,
                                    );
                                    if (!ok) return;
                                } else if (!isEntryHealthy()) {
                                    return;
                                }

                                const {
                                    beforeDwell,
                                    afterDwell,
                                    nextShiftDown,
                                } = buildCdpCommandsForTypingStep(
                                    step,
                                    shiftDown,
                                );
                                shiftDown = nextShiftDown;

                                for (const cmd of beforeDwell) {
                                    if (!isEntryHealthy()) return;
                                    await sendSyntheticChecked(
                                        cmd.method,
                                        cmd.params,
                                        verdict.sessionId,
                                    );
                                }

                                if (step.dwellMs > 0) {
                                    const ok = await sleepAbortable(
                                        step.dwellMs,
                                    );
                                    if (!ok) return;
                                }

                                for (const cmd of afterDwell) {
                                    if (!isEntryHealthy()) return;
                                    await sendSyntheticChecked(
                                        cmd.method,
                                        cmd.params,
                                        verdict.sessionId,
                                    );
                                }
                            }
                        } finally {
                            if (
                                shiftDown &&
                                !entry.closed &&
                                upstreamWs.readyState ===
                                    WebSocketImpl.OPEN
                            ) {
                                await sendSyntheticUpstream(
                                    'Input.dispatchKeyEvent',
                                    { ...SHIFT_LEFT_UP_PARAMS },
                                    verdict.sessionId,
                                ).catch(() => undefined);
                            }
                        }

                        if (!isEntryHealthy()) return;
                        const durationMs = Math.max(
                            0,
                            Date.now() - startedAt,
                        );
                        const steps = verdict.plan.steps;
                        state.lastCharCompletedAt = Date.now();
                        const lastStep = steps[steps.length - 1];
                        const lastChar =
                            lastStep?.spec?.text ||
                            lastStep?.spec?.key ||
                            '';
                        state.lastWasPause = Boolean(
                            lastChar &&
                                isPauseBoundaryChar(lastChar),
                        );
                        entry.stats.typingBursts += 1;
                        entry.stats.typingChars += steps.length;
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
                            message: `拟人文本输入展开 · ${steps.length} 步按键 · 耗时 ${durationMs}ms`,
                            details: {
                                mode: 'insert_text',
                                steps: steps.length,
                            },
                        });
                        sendClientReply({
                            id: verdict.id,
                            result: {},
                            ...(verdict.sessionId
                                ? { sessionId: verdict.sessionId }
                                : {}),
                        });
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            if (verdict.action === 'pace_single_insert') {
                const sessionKey = verdict.sessionId || '__root__';
                const meta = {
                    id: verdict.id,
                    method: 'Input.insertText',
                    sessionId: verdict.sessionId,
                };
                trackPendingClientReply(meta, 'shaping');
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        const now = Date.now();
                        if (
                            state.lastCharCompletedAt === 0 ||
                            now - state.lastCharCompletedAt > 350
                        ) {
                            if (state.pacedKeyCount > 0) {
                                flushSessionTypingSummary(
                                    entry,
                                    state,
                                    'idle_gap',
                                );
                            }
                            state.streakCount = 0;
                            state.burstStartedAt = now;
                        }
                        if (!state.pacedBurstStartAt) {
                            state.pacedBurstStartAt = now;
                        }
                        const elapsed =
                            state.lastCharCompletedAt > 0
                                ? now - state.lastCharCompletedAt
                                : Infinity;
                        const burstElapsedMs =
                            state.burstStartedAt > 0
                                ? Math.max(
                                      0,
                                      now - state.burstStartedAt,
                                  )
                                : 0;
                        const delayMs = computeCdpKeyPacingDelayMs(
                            {
                                phase: 'flight',
                                elapsedMs: elapsed,
                                streakCount: state.streakCount,
                                burstElapsedMs,
                                afterPauseBoundary:
                                    state.lastWasPause,
                                speed: humanizeSpeed,
                            },
                            randInt,
                        );
                        if (delayMs > 0) {
                            const ok =
                                await sleepAbortable(delayMs);
                            if (!ok) return;
                        } else if (!isEntryHealthy()) {
                            return;
                        }
                        state.streakCount += 1;
                        state.pacedKeyCount += 1;
                        state.lastCharCompletedAt = Date.now();
                        state.lastWasPause = Boolean(
                            verdict.isPauseBoundary,
                        );
                        forwardToUpstream(data, false, meta);
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            if (verdict.action === 'pace_key_event') {
                const sessionKey = verdict.sessionId || '__root__';
                const meta = {
                    id: verdict.id,
                    method: 'Input.dispatchKeyEvent',
                    sessionId: verdict.sessionId,
                };
                trackPendingClientReply(meta, 'shaping');
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        const now = Date.now();
                        if (verdict.eventType === 'keyDown') {
                            if (
                                state.lastCharCompletedAt === 0 ||
                                now - state.lastCharCompletedAt >
                                    350
                            ) {
                                if (state.pacedKeyCount > 0) {
                                    flushSessionTypingSummary(
                                        entry,
                                        state,
                                        'idle_gap',
                                    );
                                }
                                state.streakCount = 0;
                                state.burstStartedAt = now;
                            }
                            if (!state.pacedBurstStartAt) {
                                state.pacedBurstStartAt = now;
                            }
                            const elapsed =
                                state.lastCharCompletedAt > 0
                                    ? now -
                                      state.lastCharCompletedAt
                                    : Infinity;
                            const burstElapsedMs =
                                state.burstStartedAt > 0
                                    ? Math.max(
                                          0,
                                          now -
                                              state.burstStartedAt,
                                      )
                                    : 0;
                            const delayMs =
                                computeCdpKeyPacingDelayMs(
                                    {
                                        phase: 'flight',
                                        elapsedMs: elapsed,
                                        streakCount:
                                            state.streakCount,
                                        burstElapsedMs,
                                        afterPauseBoundary:
                                            state.lastWasPause,
                                        speed: humanizeSpeed,
                                    },
                                    randInt,
                                );
                            if (delayMs > 0) {
                                const ok =
                                    await sleepAbortable(delayMs);
                                if (!ok) return;
                            } else if (!isEntryHealthy()) {
                                return;
                            }
                            state.lastKeyDownAt = Date.now();
                            state.lastKeyDownToken =
                                verdict.keyToken;
                            state.lastDownPauseBoundary = Boolean(
                                verdict.isPauseBoundary,
                            );
                            forwardToUpstream(data, false, meta);
                            return;
                        }

                        // eventType === 'keyUp'
                        const matchesDown =
                            state.lastKeyDownAt > 0 &&
                            (!state.lastKeyDownToken ||
                                state.lastKeyDownToken ===
                                    verdict.keyToken);
                        const elapsed = matchesDown
                            ? now - state.lastKeyDownAt
                            : Infinity;
                        const burstElapsedMs =
                            state.burstStartedAt > 0
                                ? Math.max(
                                      0,
                                      now - state.burstStartedAt,
                                  )
                                : 0;
                        const delayMs = computeCdpKeyPacingDelayMs(
                            {
                                phase: 'dwell',
                                elapsedMs: elapsed,
                                streakCount: state.streakCount,
                                burstElapsedMs,
                                speed: humanizeSpeed,
                            },
                            randInt,
                        );
                        if (delayMs > 0) {
                            const ok =
                                await sleepAbortable(delayMs);
                            if (!ok) return;
                        } else if (!isEntryHealthy()) {
                            return;
                        }
                        state.streakCount += 1;
                        state.pacedKeyCount += 1;
                        state.lastCharCompletedAt = Date.now();
                        state.lastWasPause = Boolean(
                            state.lastDownPauseBoundary ||
                                verdict.isPauseBoundary,
                        );
                        state.lastKeyDownAt = 0;
                        forwardToUpstream(data, false, meta);
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            // Preserve strict FIFO ordering if a typing burst is currently draining on this session
            if (verdict.action === 'track_mouse_drag') {
                const sessionKey = verdict.sessionId || '__root__';
                const meta = {
                    id: verdict.id,
                    method: 'Input.dispatchMouseEvent',
                    sessionId: verdict.sessionId,
                };
                trackPendingClientReply(meta, 'shaping');
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        if (!isEntryHealthy()) return;
                        state.cursorX = verdict.x;
                        state.cursorY = verdict.y;
                        state.lastMouseMoveAt = Date.now();
                        forwardToUpstream(data, false, meta);
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            if (verdict.action === 'humanize_mouse_move') {
                const sessionKey = verdict.sessionId || '__root__';
                const meta = {
                    id: verdict.id,
                    method: 'Input.dispatchMouseEvent',
                    sessionId: verdict.sessionId,
                };
                trackPendingClientReply(meta, 'shaping');
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        const startedAt = Date.now();
                        const fromX = state.cursorX;
                        const fromY = state.cursorY;
                        const distancePx = Math.round(
                            Math.hypot(
                                verdict.x - fromX,
                                verdict.y - fromY,
                            ),
                        );
                        let syntheticSteps = 0;
                        let skipReason = null;

                        if (startedAt - state.lastMouseMoveAt >= 18) {
                            const steps =
                                buildHumanMouseApproachSteps(
                                    {
                                        fromX,
                                        fromY,
                                        toX: verdict.x,
                                        toY: verdict.y,
                                    },
                                    randInt,
                                );
                            if (steps.length > 1) {
                                const descriptors = steps
                                    .slice(0, -1)
                                    .map((s) => ({
                                        delayBeforeMs:
                                            s.delayBeforeMs,
                                        method: 'Input.dispatchMouseEvent',
                                        params: {
                                            ...verdict.params,
                                            type: 'mouseMoved',
                                            x: s.x,
                                            y: s.y,
                                        },
                                    }));
                                const pipeRes =
                                    await dispatchPipelinedSyntheticSteps(
                                        descriptors,
                                        verdict.sessionId,
                                    );
                                if (!pipeRes.completed) return;
                                syntheticSteps = pipeRes.dispatched;
                                const finalDelay =
                                    steps[steps.length - 1]
                                        .delayBeforeMs;
                                if (finalDelay > 0) {
                                    const ok = await sleepAbortable(
                                        finalDelay,
                                    );
                                    if (!ok) return;
                                }
                            } else {
                                skipReason = 'short_hop';
                            }
                        } else {
                            skipReason = 'recent_stream';
                        }
                        if (!isEntryHealthy()) return;
                        const completedAt = Date.now();
                        const durationMs = Math.max(
                            0,
                            completedAt - startedAt,
                        );
                        state.cursorX = verdict.x;
                        state.cursorY = verdict.y;
                        state.lastMouseMoveAt = completedAt;
                        state.lastMoveSummary = {
                            at: completedAt,
                            toX: verdict.x,
                            toY: verdict.y,
                            fromX,
                            fromY,
                            distancePx,
                            syntheticSteps,
                            durationMs,
                        };
                        entry.stats.mouseMoves += 1;
                        entry.stats.mouseMoveSyntheticSteps +=
                            syntheticSteps;
                        if (syntheticSteps > 0) {
                            emitAudit({
                                level: 'debug',
                                category: 'automation',
                                actor: 'cdp',
                                action: 'cdp.humanize.mouse_move',
                                outcome: 'ok',
                                profileId: entry.profileId,
                                profileName: entry.profileName,
                                sessionId: entry.auditSessionId,
                                durationMs,
                                message: `模拟鼠标移动 (${Math.round(fromX)}, ${Math.round(fromY)}) -> (${Math.round(verdict.x)}, ${Math.round(verdict.y)}) · 贝塞尔 ${syntheticSteps + 1} 步 · ${distancePx}px`,
                                details: {
                                    fromX,
                                    fromY,
                                    toX: verdict.x,
                                    toY: verdict.y,
                                    distancePx,
                                    bezierSteps: syntheticSteps + 1,
                                },
                            });
                        } else if (
                            skipReason &&
                            distancePx >= 24
                        ) {
                            emitAudit({
                                level: 'debug',
                                category: 'automation',
                                actor: 'cdp',
                                action: 'cdp.humanize.mouse_move',
                                outcome: 'skipped',
                                profileId: entry.profileId,
                                profileName: entry.profileName,
                                sessionId: entry.auditSessionId,
                                durationMs,
                                message: `鼠标移动透传 (${Math.round(verdict.x)}, ${Math.round(verdict.y)}) · 跳过插值 (${skipReason})`,
                                details: {
                                    toX: verdict.x,
                                    toY: verdict.y,
                                    distancePx,
                                    skipReason,
                                },
                            });
                        }
                        forwardToUpstream(data, false, meta);
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            if (verdict.action === 'humanize_mouse_press') {
                const sessionKey = verdict.sessionId || '__root__';
                const meta = {
                    id: verdict.id,
                    method: 'Input.dispatchMouseEvent',
                    sessionId: verdict.sessionId,
                };
                trackPendingClientReply(meta, 'shaping');
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        const startedAt = Date.now();
                        const isRepeatMultiClick =
                            verdict.clickCount >= 2 &&
                            state.lastClickAdjusted &&
                            Math.hypot(
                                verdict.x - state.lastClickRawX,
                                verdict.y - state.lastClickRawY,
                            ) < 4;
                        const adjusted = isRepeatMultiClick
                            ? state.lastClickAdjusted
                            : computeSafeClickJitterPoint(
                                  verdict.x,
                                  verdict.y,
                                  randInt,
                              );

                        const dist = Math.hypot(
                            adjusted.x - state.cursorX,
                            adjusted.y - state.cursorY,
                        );
                        const moveModifiers =
                            Number(verdict.params.modifiers) || 0;
                        let pressApproachSteps = 0;
                        let settled = false;

                        if (dist >= 24) {
                            const steps =
                                buildHumanMouseApproachSteps(
                                    {
                                        fromX: state.cursorX,
                                        fromY: state.cursorY,
                                        toX: adjusted.x,
                                        toY: adjusted.y,
                                    },
                                    randInt,
                                );
                            const descriptors = steps.map((s) => ({
                                delayBeforeMs: s.delayBeforeMs,
                                method: 'Input.dispatchMouseEvent',
                                params: {
                                    type: 'mouseMoved',
                                    x: s.x,
                                    y: s.y,
                                    button: 'none',
                                    buttons: 0,
                                    modifiers: moveModifiers,
                                },
                            }));
                            const pipeRes =
                                await dispatchPipelinedSyntheticSteps(
                                    descriptors,
                                    verdict.sessionId,
                                );
                            if (!pipeRes.completed) return;
                            pressApproachSteps = pipeRes.dispatched;
                            state.cursorX = adjusted.x;
                            state.cursorY = adjusted.y;
                            state.lastMouseMoveAt = Date.now();
                        } else if (dist > 0.05) {
                            // Smoothly settle pointer onto the exact jittered click point
                            // so the final mousemove coordinate always matches mousedown.
                            const settleMs =
                                computeHumanPointerSettleMs(
                                    randInt,
                                );
                            const ok =
                                await sleepAbortable(settleMs);
                            if (!ok) return;
                            await sendSyntheticChecked(
                                'Input.dispatchMouseEvent',
                                {
                                    type: 'mouseMoved',
                                    x: adjusted.x,
                                    y: adjusted.y,
                                    button: 'none',
                                    buttons: 0,
                                    modifiers: moveModifiers,
                                },
                                verdict.sessionId,
                            );
                            settled = true;
                            pressApproachSteps += 1;
                            state.cursorX = adjusted.x;
                            state.cursorY = adjusted.y;
                            state.lastMouseMoveAt = Date.now();
                        }
                        if (!isEntryHealthy()) return;

                        const elapsedSinceMoveMs =
                            state.lastMouseMoveAt > 0
                                ? Math.max(
                                      0,
                                      Date.now() -
                                          state.lastMouseMoveAt,
                                  )
                                : Infinity;
                        const preClickPauseMs =
                            computeHumanPreClickPauseMs(
                                {
                                    clickCount: verdict.clickCount,
                                    elapsedSinceMoveMs,
                                },
                                randInt,
                            );
                        if (preClickPauseMs > 0) {
                            const ok =
                                await sleepAbortable(
                                    preClickPauseMs,
                                );
                            if (!ok) return;
                        } else if (!isEntryHealthy()) {
                            return;
                        }

                        // Clicking starts a fresh field focus context so subsequent typing
                        // resumes at natural normal cadence instead of inheriting prior field speed.
                        resetTypingBurstState(state, 'mouse_click');

                        const priorMove =
                            state.lastMoveSummary &&
                            Date.now() - state.lastMoveSummary.at <
                                1000 &&
                            Math.hypot(
                                verdict.x -
                                    state.lastMoveSummary.toX,
                                verdict.y -
                                    state.lastMoveSummary.toY,
                            ) < 4
                                ? state.lastMoveSummary
                                : null;

                        entry.stats.mouseClickSyntheticSteps +=
                            pressApproachSteps;
                        state.activePress = {
                            rawX: verdict.x,
                            rawY: verdict.y,
                            x: adjusted.x,
                            y: adjusted.y,
                            startedAt,
                            pressedAt: Date.now(),
                            clickCount: verdict.clickCount,
                            preClickPauseMs,
                            pressApproachSteps,
                            priorMoveSteps:
                                priorMove?.syntheticSteps || 0,
                            priorMoveDurationMs:
                                priorMove?.durationMs || 0,
                            settled,
                        };
                        state.lastClickRawX = verdict.x;
                        state.lastClickRawY = verdict.y;
                        state.lastClickAdjusted = adjusted;
                        state.cursorX = adjusted.x;
                        state.cursorY = adjusted.y;
                        state.lastMouseMoveAt = Date.now();

                        const rewritten = {
                            id: verdict.id,
                            method: 'Input.dispatchMouseEvent',
                            params: {
                                ...verdict.params,
                                x: adjusted.x,
                                y: adjusted.y,
                            },
                            ...(verdict.sessionId
                                ? { sessionId: verdict.sessionId }
                                : {}),
                        };
                        forwardToUpstream(
                            JSON.stringify(rewritten),
                            false,
                            meta,
                        );
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            if (verdict.action === 'humanize_mouse_release') {
                const sessionKey = verdict.sessionId || '__root__';
                const meta = {
                    id: verdict.id,
                    method: 'Input.dispatchMouseEvent',
                    sessionId: verdict.sessionId,
                };
                trackPendingClientReply(meta, 'shaping');
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        const press = state.activePress;
                        const now = Date.now();
                        const elapsed = press
                            ? now - press.pressedAt
                            : Infinity;
                        const dwellMs = computeHumanClickDwellMs(
                            {
                                clickCount: verdict.clickCount,
                                elapsedMs: elapsed,
                            },
                            randInt,
                        );
                        if (dwellMs > 0) {
                            const ok =
                                await sleepAbortable(dwellMs);
                            if (!ok) return;
                        } else if (!isEntryHealthy()) {
                            return;
                        }

                        const sameSpot =
                            press &&
                            Math.hypot(
                                verdict.x - press.rawX,
                                verdict.y - press.rawY,
                            ) < 4;
                        const outX = sameSpot ? press.x : verdict.x;
                        const outY = sameSpot ? press.y : verdict.y;
                        const releasedAt = Date.now();
                        const totalDwellMs = press
                            ? Math.max(
                                  0,
                                  releasedAt - press.pressedAt,
                              )
                            : dwellMs;
                        const totalDurationMs = press
                            ? Math.max(
                                  0,
                                  releasedAt - press.startedAt,
                              ) + (press.priorMoveDurationMs || 0)
                            : dwellMs;
                        const totalTrajectorySteps =
                            (press?.priorMoveSteps || 0) +
                            (press?.pressApproachSteps || 0);
                        state.activePress = null;
                        state.cursorX = outX;
                        state.cursorY = outY;

                        entry.stats.mouseClicks += 1;
                        emitAudit({
                            level: 'info',
                            category: 'automation',
                            actor: 'cdp',
                            action: 'cdp.humanize.mouse_click',
                            outcome: 'ok',
                            profileId: entry.profileId,
                            profileName: entry.profileName,
                            sessionId: entry.auditSessionId,
                            durationMs: totalDurationMs,
                            message: `模拟鼠标点击 (${Math.round(press?.rawX ?? verdict.x)}, ${Math.round(press?.rawY ?? verdict.y)}) -> (${outX}, ${outY}) · 合成移动 ${totalTrajectorySteps} 步 · 点击前停顿 ${press?.preClickPauseMs ?? 0}ms · 按压驻留 ${totalDwellMs}ms`,
                            details: {
                                rawX: press?.rawX ?? verdict.x,
                                rawY: press?.rawY ?? verdict.y,
                                x: outX,
                                y: outY,
                                clickCount: verdict.clickCount,
                                trajectorySteps:
                                    totalTrajectorySteps,
                                priorMoveSteps:
                                    press?.priorMoveSteps || 0,
                                pressApproachSteps:
                                    press?.pressApproachSteps || 0,
                                settled: Boolean(press?.settled),
                                preClickPauseMs:
                                    press?.preClickPauseMs ?? 0,
                                dwellMs: totalDwellMs,
                            },
                        });

                        const rewritten = {
                            id: verdict.id,
                            method: 'Input.dispatchMouseEvent',
                            params: {
                                ...verdict.params,
                                x: outX,
                                y: outY,
                            },
                            ...(verdict.sessionId
                                ? { sessionId: verdict.sessionId }
                                : {}),
                        };
                        forwardToUpstream(
                            JSON.stringify(rewritten),
                            false,
                            meta,
                        );
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            if (verdict.action === 'humanize_mouse_wheel') {
                const sessionKey = verdict.sessionId || '__root__';
                const meta = {
                    id: verdict.id,
                    method: 'Input.dispatchMouseEvent',
                    sessionId: verdict.sessionId,
                };
                trackPendingClientReply(meta, 'shaping');
                enqueueSessionWork(
                    sessionKey,
                    async (state) => {
                        const startedAt = Date.now();
                        const steps =
                            startedAt - state.lastWheelAt >= 28
                                ? buildHumanWheelSteps(
                                      {
                                          deltaX: verdict.deltaX,
                                          deltaY: verdict.deltaY,
                                      },
                                      randInt,
                                  )
                                : [
                                      {
                                          deltaX: verdict.deltaX,
                                          deltaY: verdict.deltaY,
                                          delayBeforeMs: 0,
                                      },
                                  ];
                        state.lastWheelAt = startedAt;
                        entry.stats.mouseWheels += 1;

                        if (steps.length <= 1) {
                            if (!isEntryHealthy()) return;
                            forwardToUpstream(data, false, meta);
                            return;
                        }

                        const descriptors = steps
                            .slice(0, -1)
                            .map((s) => ({
                                delayBeforeMs: s.delayBeforeMs,
                                method: 'Input.dispatchMouseEvent',
                                params: {
                                    ...verdict.params,
                                    type: 'mouseWheel',
                                    deltaX: s.deltaX,
                                    deltaY: s.deltaY,
                                },
                            }));
                        const pipeRes =
                            await dispatchPipelinedSyntheticSteps(
                                descriptors,
                                verdict.sessionId,
                            );
                        if (!pipeRes.completed) return;
                        const syntheticFrames = pipeRes.dispatched;

                        const lastStep = steps[steps.length - 1];
                        if (lastStep.delayBeforeMs > 0) {
                            const ok = await sleepAbortable(
                                lastStep.delayBeforeMs,
                            );
                            if (!ok) return;
                        } else if (!isEntryHealthy()) {
                            return;
                        }

                        const durationMs = Math.max(
                            0,
                            Date.now() - startedAt,
                        );
                        entry.stats.mouseWheelSyntheticSteps +=
                            syntheticFrames;
                        emitAudit({
                            level: 'info',
                            category: 'automation',
                            actor: 'cdp',
                            action: 'cdp.humanize.mouse_wheel',
                            outcome: 'ok',
                            profileId: entry.profileId,
                            profileName: entry.profileName,
                            sessionId: entry.auditSessionId,
                            durationMs,
                            message: `模拟滚轮动量拆分 · delta(${verdict.deltaX}, ${verdict.deltaY}) · ${steps.length} 帧 · 耗时 ${durationMs}ms`,
                            details: {
                                deltaX: verdict.deltaX,
                                deltaY: verdict.deltaY,
                                frames: steps.length,
                            },
                        });

                        const finalFrame = {
                            id: verdict.id,
                            method: 'Input.dispatchMouseEvent',
                            params: {
                                ...verdict.params,
                                type: 'mouseWheel',
                                deltaX: lastStep.deltaX,
                                deltaY: lastStep.deltaY,
                            },
                            ...(verdict.sessionId
                                ? { sessionId: verdict.sessionId }
                                : {}),
                        };
                        forwardToUpstream(
                            JSON.stringify(finalFrame),
                            false,
                            meta,
                        );
                    },
                    {
                        id: verdict.id,
                        sessionId: verdict.sessionId,
                        action: verdict.action,
                    },
                );
                return;
            }

            requestMeta = extractCdpRequestMeta(data);

            const rawFrameText = Buffer.isBuffer(data)
                ? data.toString('utf8')
                : typeof data === 'string'
                  ? data
                  : '';
            if (
                (requestMeta &&
                    (requestMeta.method === 'Runtime.evaluate' ||
                        requestMeta.method ===
                            'Runtime.callFunctionOn')) ||
                (rawFrameText &&
                    (rawFrameText.includes('"Runtime.evaluate"') ||
                        rawFrameText.includes(
                            '"Runtime.callFunctionOn"',
                        )))
            ) {
                entry.stats.scriptEvalCalls += 1;
            }

            if (entry.sessionStates.size > 0) {
                const sessionKey =
                    verdict.sessionId ||
                    requestMeta?.sessionId ||
                    extractCdpFrameSessionKey(data);
                const existingState =
                    entry.sessionStates.get(sessionKey);
                if (existingState) {
                    // Field transitions during multi-field `fill_form` emit `DOM.focus` or
                    // `Runtime.callFunctionOn` between fields; reset typing burst state so each
                    // field gets its own natural cadence and independent timeout budget.
                    const isFieldTransition =
                        requestMeta?.method === 'DOM.focus' ||
                        requestMeta?.method ===
                            'Runtime.callFunctionOn' ||
                        (Boolean(rawFrameText) &&
                            (rawFrameText.includes('"DOM.focus"') ||
                                rawFrameText.includes(
                                    '"Runtime.callFunctionOn"',
                                )));

                    if (existingState.pendingCount > 0) {
                        trackPendingClientReply(
                            requestMeta,
                            'shaping',
                        );
                        enqueueSessionWork(
                            sessionKey,
                            async (state) => {
                                if (!isEntryHealthy()) return;
                                if (isFieldTransition) {
                                    resetTypingBurstState(
                                        state,
                                        'field_transition',
                                    );
                                }
                                forwardToUpstream(
                                    data,
                                    false,
                                    requestMeta,
                                );
                            },
                            requestMeta
                                ? {
                                      id: requestMeta.id,
                                      sessionId:
                                          requestMeta.sessionId,
                                      action: 'queued_passthrough',
                                  }
                                : null,
                        );
                        return;
                    }
                    if (isFieldTransition) {
                        resetTypingBurstState(
                            existingState,
                            'field_transition',
                        );
                    }
                }
            }
        }

        forwardToUpstream(data, Boolean(isBinary), requestMeta);
    };
}
