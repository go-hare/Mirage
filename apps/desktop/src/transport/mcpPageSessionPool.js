/**
 * Per-Profile Concurrent MCP Page Session Pool (Layer 3b Transport).
 *
 * Maintains one Guarded CDP browser-level WebSocket per active profile routed
 * through Mirage's own loopback relay (`/devtools/browser/<profileId>`), so
 * different profiles execute completely concurrently while each profile keeps
 * its own serialized command queue, Bezier input shaping, Fail-Closed proxy
 * drop behavior, and 409 PROFILE_BUSY occupancy isolation.
 */
import WebSocket from 'ws';
import {
    createValidationError,
    sanitizeAutomationErrorMessage,
} from '../domain/automationPolicy.js';
import {
    DEFAULT_PAGE_COMMAND_TIMEOUT_MS,
    DEFAULT_PAGE_IDLE_TIMEOUT_MS,
    buildDomSnapshotScript,
    buildResolveTargetPointScript,
    chunkTextForHumanizedInsert,
    formatSnapshotCompactText,
    resolveKeyboardKeyDescriptor,
} from '../domain/mcpPagePolicy.js';

function isStandardPageTarget(target) {
    if (!target || target.type !== 'page') return false;
    const url = typeof target.url === 'string' ? target.url : '';
    if (url.startsWith('devtools://') || url.startsWith('chrome-extension://')) {
        return false;
    }
    return true;
}

function parseUnexpectedUpgradeError(res, bodyText) {
    const statusCode = res?.statusCode || 502;
    let parsed = null;
    try {
        parsed = JSON.parse(bodyText);
    } catch {
        // ignore non-JSON body
    }
    const errObj = parsed && typeof parsed === 'object' ? parsed.error : null;
    const message =
        (typeof errObj?.message === 'string' && errObj.message) ||
        `Guarded CDP upgrade failed (HTTP ${statusCode})`;
    const code =
        (typeof errObj?.code === 'string' && errObj.code) ||
        (statusCode === 409 ? 'PROFILE_BUSY' : 'CDP_CONNECT_FAILED');
    const details = errObj?.details && typeof errObj.details === 'object'
        ? errObj.details
        : undefined;
    return createValidationError(message, code, statusCode, details);
}

export function createMcpPageSessionPool({
    backend,
    getBoundPort,
    getRequiredToken = () => null,
    WebSocketImpl = WebSocket,
    idleTimeoutMs = DEFAULT_PAGE_IDLE_TIMEOUT_MS,
    commandTimeoutMs = DEFAULT_PAGE_COMMAND_TIMEOUT_MS,
    onAuditEvent = null,
}) {
    /** @type {Map<string, any>} */
    const sessions = new Map();
    /** @type {Map<string, Promise<any>>} */
    const queues = new Map();

    function emitAudit(event) {
        if (typeof onAuditEvent !== 'function') return;
        try {
            onAuditEvent(event);
        } catch {
            // ignore audit sink error
        }
    }

    function clearIdleTimer(session) {
        if (session?.idleTimer) {
            clearTimeout(session.idleTimer);
            session.idleTimer = null;
        }
    }

    function touchIdleTimer(session) {
        if (!session || session.closed) return;
        clearIdleTimer(session);
        if (idleTimeoutMs <= 0) return;
        const timer = setTimeout(() => {
            if (session.closed || session.pending.size > 0) return;
            emitAudit({
                level: 'info',
                category: 'automation',
                actor: 'mcp',
                action: 'mcp.page_session.idle_closed',
                outcome: 'ok',
                profileId: session.profileId,
                profileName: session.profileName,
                message: `MCP 页面会话空闲超时（${idleTimeoutMs}ms），已自动断开释放`,
            });
            disposeSession(session, 'idle_timeout');
        }, idleTimeoutMs);
        timer.unref?.();
        session.idleTimer = timer;
    }

    function disposeSession(session, reason = 'released') {
        if (!session || session.closed) {
            return session?.closePromise || Promise.resolve();
        }
        session.closed = true;
        clearIdleTimer(session);
        if (sessions.get(session.profileId) === session) {
            sessions.delete(session.profileId);
        }
        for (const waiter of Array.from(session.eventWaiters)) {
            clearTimeout(waiter.timer);
            waiter.reject(
                createValidationError(
                    `CDP session closed while waiting for page event (${reason})`,
                    'CDP_SESSION_CLOSED',
                    503,
                    { profileId: session.profileId, profileName: session.profileName },
                ),
            );
        }
        session.eventWaiters.clear();
        for (const pending of session.pending.values()) {
            clearTimeout(pending.timer);
            pending.reject(
                createValidationError(
                    `CDP session closed while executing ${pending.method} (${reason})`,
                    'CDP_SESSION_CLOSED',
                    503,
                    { profileId: session.profileId, profileName: session.profileName },
                ),
            );
        }
        session.pending.clear();
        session.closePromise = new Promise((resolve) => {
            const ws = session.ws;
            if (!ws || ws.readyState === WebSocketImpl.CLOSED) {
                resolve();
                return;
            }
            const timer = setTimeout(() => {
                try {
                    ws.terminate?.();
                } catch {
                    // ignore
                }
                resolve();
            }, 500);
            timer.unref?.();
            ws.once('close', () => {
                clearTimeout(timer);
                resolve();
            });
            try {
                if (
                    ws.readyState === WebSocketImpl.OPEN ||
                    ws.readyState === WebSocketImpl.CONNECTING
                ) {
                    ws.close(1000, reason);
                }
            } catch {
                clearTimeout(timer);
                try {
                    ws.terminate?.();
                } catch {
                    // ignore
                }
                resolve();
            }
        });
        return session.closePromise;
    }

    async function resolveProfile(selector) {
        if (typeof backend.resolveProfileSelector === 'function') {
            return backend.resolveProfileSelector(selector);
        }
        const listRes = await backend.listProfiles({
            ...(selector.name ? { name: selector.name } : {}),
            ...(selector.profileId ? { query: selector.profileId } : {}),
            view: 'detail',
        });
        const match = (listRes?.profiles || []).find((p) =>
            selector.profileId
                ? p.id === selector.profileId
                : (p.name || '').toLowerCase() === (selector.name || '').toLowerCase(),
        );
        if (!match) {
            throw createValidationError('Profile not found', 'PROFILE_NOT_FOUND', 404);
        }
        return {
            id: match.id,
            name: match.name,
            browserEngine: match.browserEngine || 'fingerprint-chromium',
            isRunning: Boolean(match.isRunning),
        };
    }

    function resolveOwnerId(args, context) {
        if (typeof args?.agentId === 'string' && args.agentId.trim()) {
            return args.agentId.trim();
        }
        if (typeof context?.sessionId === 'string' && context.sessionId.trim()) {
            return context.sessionId.trim();
        }
        return '';
    }

    function assertOwnerAllowed(session, profile, ownerId) {
        if (!session || session.closed) return;
        const heldBy = session.ownerId || '';
        if ((heldBy || ownerId) && heldBy !== ownerId) {
            throw createValidationError(
                `Profile "${profile.name}" is already occupied by another AI agent (${heldBy || 'another-session'}). Call list_profiles(status="idle") to pick an available profile.`,
                'PROFILE_BUSY',
                409,
                {
                    profileId: profile.id,
                    profileName: profile.name,
                    occupiedBy: heldBy || 'another-session',
                    hint: 'Call list_profiles(status="idle") to pick an unoccupied profile, or wait until the current agent releases it.',
                },
            );
        }
    }

    async function openSession(profile, ownerId = '') {
        if (profile.browserEngine === 'camoufox') {
            throw createValidationError(
                `Profile "${profile.name}" uses Camoufox (Firefox), which does not support CDP page automation.`,
                'ENGINE_NOT_SUPPORTED',
                400,
                {
                    profileId: profile.id,
                    profileName: profile.name,
                    browserEngine: 'camoufox',
                },
            );
        }
        if (!profile.isRunning) {
            throw createValidationError(
                `Profile "${profile.name}" is not running. Call start_profile or batch_profiles first.`,
                'PROFILE_NOT_RUNNING',
                409,
                {
                    profileId: profile.id,
                    profileName: profile.name,
                    hint: 'Call start_profile or batch_profiles(action="start") first.',
                },
            );
        }

        const port = getBoundPort();
        if (!port) {
            throw createValidationError(
                'Local automation server is not listening',
                'SERVICE_UNAVAILABLE',
                503,
            );
        }
        const token = typeof getRequiredToken === 'function' ? getRequiredToken() : null;
        const wsUrl = `ws://127.0.0.1:${port}/devtools/browser/${encodeURIComponent(profile.id)}`;
        const headers = token ? { Authorization: `Bearer ${token}` } : undefined;

        const ws = await new Promise((resolve, reject) => {
            let settled = false;
            const socket = new WebSocketImpl(wsUrl, {
                ...(headers ? { headers } : {}),
                perMessageDeflate: false,
                maxPayload: 128 * 1024 * 1024,
            });
            const connectTimer = setTimeout(() => {
                if (settled) return;
                settled = true;
                try {
                    socket.terminate?.();
                } catch {
                    // ignore
                }
                reject(
                    createValidationError(
                        `Timed out connecting to Guarded CDP for profile "${profile.name}"`,
                        'CDP_CONNECT_TIMEOUT',
                        504,
                        { profileId: profile.id, profileName: profile.name },
                    ),
                );
            }, 8000);

            socket.once('open', () => {
                if (settled) return;
                settled = true;
                clearTimeout(connectTimer);
                resolve(socket);
            });
            socket.once('unexpected-response', (_req, res) => {
                if (settled) return;
                settled = true;
                clearTimeout(connectTimer);
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    reject(
                        parseUnexpectedUpgradeError(
                            res,
                            Buffer.concat(chunks).toString('utf8'),
                        ),
                    );
                });
                res.on('error', () => {
                    reject(parseUnexpectedUpgradeError(res, ''));
                });
            });
            socket.once('error', (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(connectTimer);
                reject(
                    createValidationError(
                        sanitizeAutomationErrorMessage(err, 'Failed to connect to Guarded CDP'),
                        'CDP_CONNECT_FAILED',
                        502,
                        { profileId: profile.id, profileName: profile.name },
                    ),
                );
            });
        });

        const session = {
            profileId: profile.id,
            profileName: profile.name,
            ownerId: ownerId || '',
            ws,
            nextId: 0,
            closed: false,
            idleTimer: null,
            activeTargetId: null,
            attachedSessions: new Map(), // targetId -> cdpSessionId
            pageEnabledSessions: new Set(),
            pending: new Map(),
            eventWaiters: new Set(),
        };

        ws.on('message', (rawData) => {
            let msg;
            try {
                msg = JSON.parse(rawData.toString('utf8'));
            } catch {
                return;
            }
            if (msg && msg.id !== undefined && session.pending.has(msg.id)) {
                const pending = session.pending.get(msg.id);
                session.pending.delete(msg.id);
                clearTimeout(pending.timer);
                if (msg.error) {
                    pending.reject(
                        createValidationError(
                            msg.error.message || `CDP error on ${pending.method}`,
                            'CDP_COMMAND_ERROR',
                            502,
                            {
                                profileId: session.profileId,
                                profileName: session.profileName,
                                method: pending.method,
                                cdpCode: msg.error.code,
                            },
                        ),
                    );
                } else {
                    pending.resolve(msg.result || {});
                }
                touchIdleTimer(session);
                return;
            }
            if (msg && typeof msg.method === 'string') {
                if (msg.method === 'Target.detachedFromTarget' && msg.params?.sessionId) {
                    const detachedSid = msg.params.sessionId;
                    session.pageEnabledSessions.delete(detachedSid);
                    for (const [tid, sid] of session.attachedSessions.entries()) {
                        if (sid === detachedSid) {
                            session.attachedSessions.delete(tid);
                            if (session.activeTargetId === tid) {
                                session.activeTargetId = null;
                            }
                        }
                    }
                } else if (msg.method === 'Target.targetDestroyed' && msg.params?.targetId) {
                    const destroyedTid = msg.params.targetId;
                    const sid = session.attachedSessions.get(destroyedTid);
                    if (sid) session.pageEnabledSessions.delete(sid);
                    session.attachedSessions.delete(destroyedTid);
                    if (session.activeTargetId === destroyedTid) {
                        session.activeTargetId = null;
                    }
                }
                for (const waiter of Array.from(session.eventWaiters)) {
                    if (waiter.matches(msg)) {
                        clearTimeout(waiter.timer);
                        session.eventWaiters.delete(waiter);
                        waiter.resolve(msg);
                    }
                }
            }
        });

        ws.once('close', () => {
            disposeSession(session, 'upstream_closed');
        });
        ws.once('error', () => {
            disposeSession(session, 'upstream_error');
        });

        sessions.set(profile.id, session);
        touchIdleTimer(session);
        return session;
    }

    async function getOrOpenSession(profile, ownerId = '') {
        const existing = sessions.get(profile.id);
        if (existing && !existing.closed && existing.ws.readyState === WebSocketImpl.OPEN) {
            existing.profileName = profile.name;
            if (!profile.isRunning) {
                disposeSession(existing, 'profile_stopped');
            } else {
                assertOwnerAllowed(existing, profile, ownerId);
                touchIdleTimer(existing);
                return existing;
            }
        }
        return openSession(profile, ownerId);
    }

    function sendCdp(session, method, params = {}, cdpSessionId = undefined, timeoutMs = commandTimeoutMs) {
        if (!session || session.closed || session.ws.readyState !== WebSocketImpl.OPEN) {
            return Promise.reject(
                createValidationError(
                    `CDP session for profile "${session?.profileName || ''}" is closed`,
                    'CDP_SESSION_CLOSED',
                    503,
                ),
            );
        }
        clearIdleTimer(session);
        const id = ++session.nextId;
        const payload = {
            id,
            method,
            params,
            ...(cdpSessionId ? { sessionId: cdpSessionId } : {}),
        };
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (session.pending.has(id)) {
                    session.pending.delete(id);
                    touchIdleTimer(session);
                    reject(
                        createValidationError(
                            `CDP command timed out: ${method} (${timeoutMs}ms)`,
                            'CDP_COMMAND_TIMEOUT',
                            504,
                            {
                                profileId: session.profileId,
                                profileName: session.profileName,
                                method,
                                timeoutMs,
                            },
                        ),
                    );
                }
            }, timeoutMs);
            session.pending.set(id, { resolve, reject, timer, method });
            try {
                session.ws.send(JSON.stringify(payload));
            } catch (err) {
                clearTimeout(timer);
                session.pending.delete(id);
                touchIdleTimer(session);
                reject(err);
            }
        });
    }

    function waitForEvent(session, matches, timeoutMs) {
        return new Promise((resolve, reject) => {
            const waiter = {
                matches,
                resolve,
                reject,
                timer: null,
            };
            waiter.timer = setTimeout(() => {
                session.eventWaiters.delete(waiter);
                resolve(null); // navigation continues cleanly even if slow subresource delays load
            }, timeoutMs);
            session.eventWaiters.add(waiter);
        });
    }

    async function listPageTargets(session) {
        const res = await sendCdp(session, 'Target.getTargets', {});
        const infos = Array.isArray(res?.targetInfos) ? res.targetInfos : [];
        return infos.filter(isStandardPageTarget);
    }

    async function ensureAttachedPage(session, requestedTargetId = undefined) {
        const pages = await listPageTargets(session);
        let targetId = requestedTargetId || session.activeTargetId;

        if (targetId && !pages.some((p) => p.targetId === targetId)) {
            if (requestedTargetId) {
                throw createValidationError(
                    `Tab targetId "${requestedTargetId}" not found in profile "${session.profileName}"`,
                    'TARGET_NOT_FOUND',
                    404,
                    { profileId: session.profileId, profileName: session.profileName, targetId: requestedTargetId },
                );
            }
            targetId = null;
        }

        if (!targetId) {
            if (pages.length > 0) {
                targetId = pages[0].targetId;
            } else {
                const created = await sendCdp(session, 'Target.createTarget', { url: 'about:blank' });
                targetId = created.targetId;
            }
        }

        session.activeTargetId = targetId;
        let cdpSessionId = session.attachedSessions.get(targetId);
        if (!cdpSessionId) {
            const attached = await sendCdp(session, 'Target.attachToTarget', {
                targetId,
                flatten: true,
            });
            cdpSessionId = attached.sessionId;
            session.attachedSessions.set(targetId, cdpSessionId);
        }
        if (!session.pageEnabledSessions.has(cdpSessionId)) {
            await sendCdp(session, 'Page.enable', {}, cdpSessionId);
            session.pageEnabledSessions.add(cdpSessionId);
        }
        return { targetId, cdpSessionId };
    }

    async function evaluateJson(session, cdpSessionId, expression, awaitPromise = true) {
        const res = await sendCdp(
            session,
            'Runtime.evaluate',
            {
                expression,
                awaitPromise,
                returnByValue: true,
            },
            cdpSessionId,
        );
        if (res?.exceptionDetails) {
            const msg =
                res.exceptionDetails.exception?.description ||
                res.exceptionDetails.text ||
                'JavaScript evaluation failed';
            throw createValidationError(
                sanitizeAutomationErrorMessage(msg, 'JavaScript evaluation failed'),
                'EVAL_FAILED',
                400,
                { profileId: session.profileId, profileName: session.profileName },
            );
        }
        return res?.result?.value;
    }

    async function resolvePoint(session, cdpSessionId, { ref, selector, x, y }) {
        if (ref || selector) {
            const point = await evaluateJson(
                session,
                cdpSessionId,
                buildResolveTargetPointScript({ ref, selector }),
                false,
            );
            if (!point || !point.ok) {
                throw createValidationError(
                    point?.reason || 'Failed to locate target element',
                    'ELEMENT_NOT_FOUND',
                    404,
                    {
                        profileId: session.profileId,
                        profileName: session.profileName,
                        ...(ref ? { ref } : {}),
                        ...(selector ? { selector } : {}),
                    },
                );
            }
            return { x: point.x, y: point.y, meta: point };
        }
        return { x, y, meta: null };
    }

    async function dispatchClick(session, cdpSessionId, x, y, button = 'left', clickCount = 1) {
        await sendCdp(
            session,
            'Input.dispatchMouseEvent',
            { type: 'mouseMoved', x, y, button: 'none', buttons: 0 },
            cdpSessionId,
        );
        for (let i = 1; i <= clickCount; i += 1) {
            await sendCdp(
                session,
                'Input.dispatchMouseEvent',
                { type: 'mousePressed', x, y, button, clickCount: i },
                cdpSessionId,
            );
            await sendCdp(
                session,
                'Input.dispatchMouseEvent',
                { type: 'mouseReleased', x, y, button, clickCount: i },
                cdpSessionId,
            );
        }
    }

    async function dispatchKeyPress(session, cdpSessionId, keyName) {
        const desc = resolveKeyboardKeyDescriptor(keyName);
        await sendCdp(
            session,
            'Input.dispatchKeyEvent',
            {
                type: desc.text ? 'keyDown' : 'rawKeyDown',
                key: desc.key,
                code: desc.code,
                windowsVirtualKeyCode: desc.windowsVirtualKeyCode,
                nativeVirtualKeyCode: desc.nativeVirtualKeyCode,
                ...(desc.text ? { text: desc.text, unmodifiedText: desc.text } : {}),
            },
            cdpSessionId,
        );
        await sendCdp(
            session,
            'Input.dispatchKeyEvent',
            {
                type: 'keyUp',
                key: desc.key,
                code: desc.code,
                windowsVirtualKeyCode: desc.windowsVirtualKeyCode,
                nativeVirtualKeyCode: desc.nativeVirtualKeyCode,
            },
            cdpSessionId,
        );
    }

    async function dispatchSelectAllClear(session, cdpSessionId) {
        const isMac = process.platform === 'darwin';
        const modifierBit = isMac ? 4 : 2; // Meta on macOS, Ctrl on Windows/Linux
        await sendCdp(
            session,
            'Input.dispatchKeyEvent',
            {
                type: 'rawKeyDown',
                modifiers: modifierBit,
                key: 'a',
                code: 'KeyA',
                windowsVirtualKeyCode: 65,
                nativeVirtualKeyCode: 65,
            },
            cdpSessionId,
        );
        await sendCdp(
            session,
            'Input.dispatchKeyEvent',
            {
                type: 'keyUp',
                modifiers: modifierBit,
                key: 'a',
                code: 'KeyA',
                windowsVirtualKeyCode: 65,
                nativeVirtualKeyCode: 65,
            },
            cdpSessionId,
        );
        await dispatchKeyPress(session, cdpSessionId, 'Backspace');
    }

    function runSerialized(profileId, fn) {
        const prev = queues.get(profileId) || Promise.resolve();
        const next = prev.then(fn, fn);
        const tail = next.then(
            () => undefined,
            () => undefined,
        );
        queues.set(profileId, tail);
        tail.finally(() => {
            if (queues.get(profileId) === tail) {
                queues.delete(profileId);
            }
        });
        return next;
    }

    async function withProfileSession(selector, ownerId, fn) {
        const profile = await resolveProfile(selector);
        return runSerialized(profile.id, async () => {
            const session = await getOrOpenSession(profile, ownerId);
            try {
                return await fn(session, profile);
            } finally {
                touchIdleTimer(session);
            }
        });
    }

    async function pageTabs(args, context = {}) {
        const ownerId = resolveOwnerId(args, context);
        if (args.action === 'release') {
            const profile = await resolveProfile(args);
            return runSerialized(profile.id, async () => {
                const session = sessions.get(profile.id);
                const released = Boolean(session && !session.closed);
                if (session && !session.closed) {
                    if (!args.force) {
                        assertOwnerAllowed(session, profile, ownerId);
                    }
                    await disposeSession(session, 'explicit_release');
                    // Allow loopback relay's close listener to finish clearing its registry entry
                    await new Promise((r) => setImmediate(r));
                }
                return {
                    profileId: profile.id,
                    profileName: profile.name,
                    action: 'release',
                    released,
                };
            });
        }
        return withProfileSession(args, ownerId, async (session) => {
            if (args.action === 'new') {
                const created = await sendCdp(session, 'Target.createTarget', {
                    url: args.url || 'about:blank',
                });
                session.activeTargetId = created.targetId;
                await ensureAttachedPage(session, created.targetId);
            } else if (args.action === 'select') {
                await ensureAttachedPage(session, args.targetId);
                await sendCdp(session, 'Target.activateTarget', { targetId: args.targetId }).catch(() => undefined);
            } else if (args.action === 'close') {
                const sid = session.attachedSessions.get(args.targetId);
                if (sid) session.pageEnabledSessions.delete(sid);
                session.attachedSessions.delete(args.targetId);
                await sendCdp(session, 'Target.closeTarget', { targetId: args.targetId });
                if (session.activeTargetId === args.targetId) {
                    session.activeTargetId = null;
                }
            }
            const pages = await listPageTargets(session);
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                action: args.action,
                activeTargetId: session.activeTargetId,
                tabs: pages.map((p) => ({
                    targetId: p.targetId,
                    url: p.url || '',
                    title: p.title || '',
                    active: p.targetId === session.activeTargetId,
                })),
            };
        });
    }

    async function pageNavigate(args, context = {}) {
        return withProfileSession(args, resolveOwnerId(args, context), async (session) => {
            const { targetId, cdpSessionId } = await ensureAttachedPage(session, args.targetId);
            const eventName =
                args.waitUntil === 'domcontentloaded'
                    ? 'Page.domContentEventFired'
                    : args.waitUntil === 'load'
                      ? 'Page.loadEventFired'
                      : null;
            const waitPromise = eventName
                ? waitForEvent(
                      session,
                      (msg) => msg.method === eventName && (!msg.sessionId || msg.sessionId === cdpSessionId),
                      args.timeoutMs,
                  )
                : Promise.resolve(null);

            if (args.action === 'goto') {
                const navRes = await sendCdp(session, 'Page.navigate', { url: args.url }, cdpSessionId, args.timeoutMs);
                if (navRes?.errorText) {
                    throw createValidationError(
                        `Navigation failed: ${navRes.errorText}`,
                        'NAVIGATION_FAILED',
                        502,
                        { profileId: session.profileId, profileName: session.profileName, url: args.url },
                    );
                }
            } else if (args.action === 'reload') {
                await sendCdp(session, 'Page.reload', {}, cdpSessionId, args.timeoutMs);
            } else {
                const history = await sendCdp(session, 'Page.getNavigationHistory', {}, cdpSessionId);
                const entries = Array.isArray(history?.entries) ? history.entries : [];
                const idx = Number.isInteger(history?.currentIndex) ? history.currentIndex : -1;
                const nextIdx = args.action === 'back' ? idx - 1 : idx + 1;
                if (nextIdx >= 0 && nextIdx < entries.length) {
                    await sendCdp(
                        session,
                        'Page.navigateToHistoryEntry',
                        { entryId: entries[nextIdx].id },
                        cdpSessionId,
                    );
                }
            }

            if (eventName) {
                await waitPromise;
            }
            const info = await evaluateJson(
                session,
                cdpSessionId,
                '({ url: location.href, title: document.title || "" })',
                false,
            ).catch(() => ({ url: args.url || '', title: '' }));
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                targetId,
                action: args.action,
                url: info?.url || args.url || '',
                title: info?.title || '',
            };
        });
    }

    async function pageSnapshot(args, context = {}) {
        return withProfileSession(args, resolveOwnerId(args, context), async (session) => {
            const { targetId, cdpSessionId } = await ensureAttachedPage(session, args.targetId);
            const snapshot = await evaluateJson(
                session,
                cdpSessionId,
                buildDomSnapshotScript({
                    maxElements: args.maxElements,
                    maxTextChars: args.maxTextChars,
                    selector: args.selector,
                }),
                false,
            );
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                targetId,
                snapshot,
                compactText: formatSnapshotCompactText(snapshot),
            };
        });
    }

    async function pageClick(args, context = {}) {
        return withProfileSession(args, resolveOwnerId(args, context), async (session) => {
            const { targetId, cdpSessionId } = await ensureAttachedPage(session, args.targetId);
            const point = await resolvePoint(session, cdpSessionId, args);
            await dispatchClick(session, cdpSessionId, point.x, point.y, args.button, args.clickCount);
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                targetId,
                clicked: true,
                x: point.x,
                y: point.y,
                button: args.button,
                clickCount: args.clickCount,
                ...(point.meta?.tag ? { tag: point.meta.tag } : {}),
            };
        });
    }

    async function pageType(args, context = {}) {
        return withProfileSession(args, resolveOwnerId(args, context), async (session) => {
            const { targetId, cdpSessionId } = await ensureAttachedPage(session, args.targetId);
            if (args.ref || args.selector) {
                const point = await resolvePoint(session, cdpSessionId, args);
                await dispatchClick(session, cdpSessionId, point.x, point.y, 'left', 1);
            }
            if (args.clear) {
                await dispatchSelectAllClear(session, cdpSessionId);
            }
            let insertedChars = 0;
            if (typeof args.text === 'string' && args.text.length > 0) {
                const chunks = chunkTextForHumanizedInsert(args.text);
                for (const chunk of chunks) {
                    await sendCdp(session, 'Input.insertText', { text: chunk }, cdpSessionId);
                }
                insertedChars = args.text.length;
            }
            if (args.key) {
                await dispatchKeyPress(session, cdpSessionId, args.key);
            }
            if (args.submit) {
                await dispatchKeyPress(session, cdpSessionId, 'Enter');
            }
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                targetId,
                typed: true,
                insertedChars,
                cleared: Boolean(args.clear),
                ...(args.key ? { key: args.key } : {}),
                submitted: Boolean(args.submit),
            };
        });
    }

    async function pageScroll(args, context = {}) {
        return withProfileSession(args, resolveOwnerId(args, context), async (session) => {
            const { targetId, cdpSessionId } = await ensureAttachedPage(session, args.targetId);
            let x = args.x;
            let y = args.y;
            if (args.ref || args.selector) {
                const point = await resolvePoint(session, cdpSessionId, args);
                x = point.x;
                y = point.y;
            } else if (x === undefined || y === undefined) {
                const vp = await evaluateJson(
                    session,
                    cdpSessionId,
                    '({ w: window.innerWidth || 800, h: window.innerHeight || 600 })',
                    false,
                ).catch(() => ({ w: 800, h: 600 }));
                x = Math.round((vp?.w || 800) / 2);
                y = Math.round((vp?.h || 600) / 2);
            }
            const deltaX = args.direction === 'right' ? args.amount : args.direction === 'left' ? -args.amount : 0;
            const deltaY = args.direction === 'down' ? args.amount : args.direction === 'up' ? -args.amount : 0;
            await sendCdp(
                session,
                'Input.dispatchMouseEvent',
                { type: 'mouseWheel', x, y, deltaX, deltaY },
                cdpSessionId,
            );
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                targetId,
                scrolled: true,
                x,
                y,
                deltaX,
                deltaY,
            };
        });
    }

    async function pageScreenshot(args, context = {}) {
        return withProfileSession(args, resolveOwnerId(args, context), async (session) => {
            const { targetId, cdpSessionId } = await ensureAttachedPage(session, args.targetId);
            const params = {
                format: args.format,
                ...(args.format === 'jpeg' ? { quality: args.quality } : {}),
                ...(args.fullPage ? { captureBeyondViewport: true } : {}),
            };
            const res = await sendCdp(session, 'Page.captureScreenshot', params, cdpSessionId, Math.max(commandTimeoutMs, 25000));
            const base64 = typeof res?.data === 'string' ? res.data : '';
            const info = await evaluateJson(session, cdpSessionId, 'location.href', false).catch(() => '');
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                targetId,
                url: typeof info === 'string' ? info : '',
                mimeType: args.format === 'jpeg' ? 'image/jpeg' : 'image/png',
                base64,
                bytes: Buffer.byteLength(base64, 'base64'),
            };
        });
    }

    async function pageEval(args, context = {}) {
        return withProfileSession(args, resolveOwnerId(args, context), async (session) => {
            const { targetId, cdpSessionId } = await ensureAttachedPage(session, args.targetId);
            const value = await evaluateJson(session, cdpSessionId, args.expression, args.awaitPromise);
            return {
                profileId: session.profileId,
                profileName: session.profileName,
                targetId,
                value,
            };
        });
    }

    function releaseProfile(profileId) {
        const session = sessions.get(profileId);
        if (session) {
            disposeSession(session, 'explicit_release');
        }
    }

    async function releaseOwner(ownerId) {
        const trimmed = typeof ownerId === 'string' ? ownerId.trim() : '';
        if (!trimmed) return 0;
        const targets = Array.from(sessions.values()).filter(
            (s) => !s.closed && s.ownerId === trimmed,
        );
        if (targets.length === 0) return 0;
        await Promise.all(targets.map((s) => disposeSession(s, 'owner_session_closed')));
        await new Promise((r) => setImmediate(r));
        return targets.length;
    }

    function getProfileOwner(profileId) {
        const session = sessions.get(profileId);
        return session && !session.closed ? session.ownerId || null : null;
    }

    function closeAll() {
        for (const session of Array.from(sessions.values())) {
            disposeSession(session, 'pool_shutdown');
        }
        sessions.clear();
        queues.clear();
    }

    return {
        pageTabs,
        pageNavigate,
        pageSnapshot,
        pageClick,
        pageType,
        pageScroll,
        pageScreenshot,
        pageEval,
        releaseProfile,
        releaseOwner,
        getProfileOwner,
        closeAll,
        getActivePoolSize: () => sessions.size,
    };
}
