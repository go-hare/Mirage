import { APP_VERSION } from '../domain/appVersion.js';
import fs from 'node:fs';
import { ProxyCoordinator } from './proxyCoordinator.js';
import path from 'node:path';
import { fetchLocalDevToolsWsEndpoint } from '../drivers/cdpDiscoveryClient.js';
import { fileURLToPath } from 'node:url';
import { matchesTagFilter } from '../domain/environmentTags.js';
import { isProfileIdleForAutomation } from '../domain/aiRuntimeGovernancePolicy.js';
import {
    DEFAULT_AUTOMATION_PORT,
    createValidationError,
    normalizeCdpConnectionInfo,
    sanitizeAutomationErrorDetails,
    sanitizeAutomationErrorMessage,
    sanitizeProfileForAutomation,
    sanitizeProxyForAutomation,
    validateUuid,
} from '../domain/automationPolicy.js';
import { buildGuardedBrowserWsUrl } from '../domain/cdpGuardPolicy.js';
import { findAvailableAutomationPort } from '../drivers/portAllocator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function resolveStdioBridgePath(appPath = '') {
    const candidates = [];
    if (typeof appPath === 'string' && appPath.trim()) {
        candidates.push(path.join(appPath, 'scripts', 'mcp-stdio.mjs'));
        candidates.push(
            path.join(
                appPath,
                'dist',
                'electron',
                'transport',
                'mcpStdioBridge.js',
            ),
        );
        candidates.push(
            path.join(
                appPath,
                'apps',
                'desktop',
                'src',
                'transport',
                'mcpStdioBridge.js',
            ),
        );
        candidates.push(
            path.join(appPath, 'electron', 'transport', 'mcpStdioBridge.js'),
        );
    }
    candidates.push(
        path.resolve(__dirname, '..', '..', '..', 'scripts', 'mcp-stdio.mjs'),
    );
    candidates.push(
        path.resolve(__dirname, '..', '..', 'scripts', 'mcp-stdio.mjs'),
    );
    candidates.push(
        path.resolve(__dirname, '..', 'transport', 'mcpStdioBridge.js'),
    );

    const found = candidates.find((candidate) => {
        try {
            return fs.existsSync(candidate);
        } catch {
            return false;
        }
    });
    return found || candidates[0];
}

/**
 * @param {{
 *   environmentService: any,
 *   proxyService?: any,
 *   proxyCoordinator?: any,
 *   auditLogService?: any,
 *   appVersion?: string,
 *   fetchWsEndpoint?: (port: number, timeoutMs?: number) => Promise<string | null>,
 * }} options
 */
export function createAutomationBackend({
    environmentService,
    proxyService = null,
    proxyCoordinator = null,
    auditLogService = null,
    appVersion = APP_VERSION,
    fetchWsEndpoint = fetchLocalDevToolsWsEndpoint,
}) {
    if (!environmentService || typeof environmentService !== 'object') {
        throw new Error('createAutomationBackend requires environmentService');
    }

    let activeProfileId = null;
    let cdpGuard = null;
    let getBoundPort = () => DEFAULT_AUTOMATION_PORT;
    let stateListener = null;
    const boundProxyByProfile = new Map();

    const coordinator = proxyCoordinator?.runForProfile
        ? proxyCoordinator
        : new ProxyCoordinator({ environmentService, proxyService });

    async function runProfileOperation(selector, operation) {
        const id = selector.profileId || (await findProfileBySelector(selector)).env.id;
        return coordinator.runForProfile(id, () => operation(id));
    }

    function notifyStateChanged() {
        if (typeof stateListener === 'function') {
            try {
                stateListener();
            } catch {
                // ignore listener error
            }
        }
    }

    function collectRecentIssues({ profileId = undefined, limit = 10 } = {}) {
        if (!auditLogService || typeof auditLogService.getSessionEntries !== 'function') {
            return [];
        }
        try {
            const entries = auditLogService.getSessionEntries({
                ...(profileId ? { profileId, includeBoundProxy: true } : {}),
            });
            if (!Array.isArray(entries) || entries.length === 0) {
                return [];
            }
            const boundedLimit = Math.max(1, Math.min(100, Number(limit) || 10));
            const issues = [];
            for (let i = entries.length - 1; i >= 0 && issues.length < boundedLimit; i -= 1) {
                const item = entries[i];
                if (!item || (item.level !== 'warn' && item.level !== 'error')) {
                    continue;
                }
                const safeDetails = sanitizeAutomationErrorDetails(item.details);
                issues.push({
                    ts: item.ts || undefined,
                    level: item.level,
                    category: item.category || 'app',
                    actor: item.actor || 'system',
                    action: item.action || 'event',
                    ...(item.outcome ? { outcome: item.outcome } : {}),
                    ...(item.profileId ? { profileId: item.profileId } : {}),
                    ...(item.profileName ? { profileName: item.profileName } : {}),
                    ...(typeof item.durationMs === 'number'
                        ? { durationMs: item.durationMs }
                        : {}),
                    message: sanitizeAutomationErrorMessage(
                        item.message,
                        'Diagnostic event',
                    ),
                    ...(safeDetails ? { details: safeDetails } : {}),
                });
            }
            return issues;
        } catch {
            return [];
        }
    }

    function getProxySummaryMap() {
        const map = new Map();
        if (!proxyService || typeof proxyService.list !== 'function') {
            return map;
        }
        for (const item of proxyService.list()) {
            if (item && item.id) {
                map.set(item.id, item);
            }
        }
        return map;
    }

    if (proxyService && typeof proxyService.subscribe === 'function') {
        proxyService.subscribe((event) => {
            if (event?.kind === 'log' || !cdpGuard) {
                return;
            }
            const proxyMap = getProxySummaryMap();
            for (const [profileId, proxyId] of boundProxyByProfile.entries()) {
                if (!proxyId) continue;
                const summary = proxyMap.get(proxyId);
                if (!summary || summary.status !== 'running') {
                    cdpGuard.disconnectProfileSessions(
                        profileId,
                        'Bound proxy disconnected (Fail-Closed)',
                    );
                }
            }
        });
    }

    async function resolveInternalConnectionInfo(env) {
        if (!env || !env.isRunning) {
            return null;
        }

        if (typeof environmentService.getAutomationConnectionInfo === 'function') {
            const raw = await environmentService.getAutomationConnectionInfo(env.id);
            const normalized = normalizeCdpConnectionInfo(raw);
            if (!normalized) {
                return null;
            }
            if (!normalized.wsEndpoint && normalized.debugPort) {
                normalized.wsEndpoint = await fetchWsEndpoint(
                    normalized.debugPort,
                );
            }
            return normalized;
        }

        const procRecord = environmentService.runningProcesses?.get?.(env.id);
        if (
            procRecord &&
            Number.isInteger(procRecord.debugPort) &&
            procRecord.debugPort > 0
        ) {
            const wsEndpoint = await fetchWsEndpoint(procRecord.debugPort);
            return normalizeCdpConnectionInfo({
                debugPort: procRecord.debugPort,
                wsEndpoint,
            });
        }

        return null;
    }

    async function waitForReadyInternalConnection(
        envId,
        initialConn = null,
        timeoutMs = 8000,
    ) {
        let conn = normalizeCdpConnectionInfo(initialConn);
        if (conn && conn.wsEndpoint) {
            return conn;
        }

        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const current = environmentService.getActiveEnvironment
                ? await environmentService.getActiveEnvironment(envId)
                : (await environmentService.getAllEnvironments()).find((item) => item.id === envId);
            if (!current || !current.isRunning) {
                break;
            }
            conn = await resolveInternalConnectionInfo(current);
            if (conn && conn.wsEndpoint) {
                return conn;
            }
            await new Promise((resolve) => setTimeout(resolve, 100));
        }

        const recentIssues = collectRecentIssues({ profileId: envId, limit: 5 });
        throw createValidationError(
            'Browser launched, but internal CDP endpoint did not become ready in time',
            'CDP_NOT_READY',
            504,
            {
                profileId: envId,
                timeoutMs,
                ...(recentIssues.length > 0 ? { recentIssues } : {}),
                hint: 'Inspect diagnostics or stop_profile then start_profile again.',
            },
        );
    }

    function ensureProfileProxyRunning(env, proxyMap = getProxySummaryMap()) {
        boundProxyByProfile.set(env.id, env.proxyId || '');
        if (!env.proxyId) {
            return;
        }
        const summary = proxyMap.get(env.proxyId);
        if (!summary || summary.status !== 'running') {
            throw createValidationError(
                `Bound proxy for profile "${env.name}" is not running (Fail-Closed)`,
                'PROXY_NOT_RUNNING',
                503,
                {
                    profileId: env.id,
                    profileName: env.name,
                    proxyId: env.proxyId,
                    proxyName: summary?.name || undefined,
                    proxyStatus: summary?.status || 'missing',
                    ...(summary?.lastError
                        ? {
                              proxyError: sanitizeAutomationErrorMessage(
                                  summary.lastError,
                              ),
                          }
                        : {}),
                    hint: 'Start or fix the bound proxy, or call start_profile to auto-start its managed proxy.',
                },
            );
        }
    }

    async function findProfileBySelector({ profileId, name } = {}) {
        if (profileId && environmentService.getActiveEnvironment) {
            const id = validateUuid(profileId, 'profileId');
            const env = await environmentService.getActiveEnvironment(id);
            if (!env) throw createValidationError('Profile not found', 'PROFILE_NOT_FOUND', 404);
            return { env };
        }
        const allEnvs = await environmentService.getAllEnvironments();
        const list = Array.isArray(allEnvs) ? allEnvs : [];

        if (profileId) {
            const normalizedId = validateUuid(profileId, 'profileId');
            const found = list.find((item) => item.id === normalizedId);
            if (!found) {
                throw createValidationError(
                    `Profile not found: ${normalizedId}`,
                    'PROFILE_NOT_FOUND',
                    404,
                    { profileId: normalizedId, availableProfileCount: list.length },
                );
            }
            return { env: found, allEnvs: list };
        }

        if (typeof name === 'string' && name.trim()) {
            const target = name.trim();
            const exact = list.filter((item) => item.name === target);
            if (exact.length === 1) {
                return { env: exact[0], allEnvs: list };
            }
            if (exact.length > 1) {
                throw createValidationError(
                    `Multiple profiles share name "${target}"; specify profileId`,
                    'AMBIGUOUS_PROFILE_NAME',
                    409,
                    {
                        name: target,
                        matches: exact.map((item) => ({
                            id: item.id,
                            name: item.name,
                        })),
                    },
                );
            }
            const lower = target.toLowerCase();
            const insensitive = list.filter(
                (item) => (item.name || '').toLowerCase() === lower,
            );
            if (insensitive.length === 1) {
                return { env: insensitive[0], allEnvs: list };
            }
            if (insensitive.length > 1) {
                throw createValidationError(
                    `Multiple profiles match "${target}"; specify profileId`,
                    'AMBIGUOUS_PROFILE_NAME',
                    409,
                    {
                        name: target,
                        matches: insensitive.map((item) => ({
                            id: item.id,
                            name: item.name,
                        })),
                    },
                );
            }
            throw createValidationError(
                `Profile not found by name: "${target}"`,
                'PROFILE_NOT_FOUND',
                404,
                {
                    name: target,
                    availableProfileCount: list.length,
                    hint: 'Call list_profiles to inspect exact profile names and IDs.',
                },
            );
        }

        throw createValidationError(
            'Either profileId or name is required',
            'INVALID_INPUT',
            400,
        );
    }

    function computeEffectiveActiveEnv(allEnvs) {
        const running = (Array.isArray(allEnvs) ? allEnvs : []).filter((item) =>
            Boolean(item && item.isRunning),
        );
        if (activeProfileId) {
            const matched = running.find((item) => item.id === activeProfileId);
            if (matched) {
                return matched;
            }
            activeProfileId = null;
        }
        if (running.length === 1) {
            return running[0];
        }
        return null;
    }

    function buildGuardedEndpointsForProfile(profileId) {
        const port = getBoundPort();
        return {
            httpEndpoint: `http://127.0.0.1:${port}/cdp/${encodeURIComponent(profileId)}`,
            wsEndpoint: buildGuardedBrowserWsUrl(port, profileId, false),
        };
    }

    function getActiveTargetSnapshot() {
        let runningProfiles = [];
        if (typeof environmentService.getRunningEnvironmentSummary === 'function') {
            const summary = environmentService.getRunningEnvironmentSummary();
            const ids = Array.isArray(summary?.ids) ? summary.ids : [];
            const names = Array.isArray(summary?.names) ? summary.names : [];
            runningProfiles = ids.map((id, idx) => ({
                id,
                name: names[idx] || id.slice(0, 8),
            }));
        }

        let resolvedActiveId = null;
        let resolvedActiveName = null;
        if (activeProfileId) {
            const found = runningProfiles.find(
                (item) => item.id === activeProfileId,
            );
            if (found) {
                resolvedActiveId = found.id;
                resolvedActiveName = found.name;
            } else if (typeof environmentService.getRunningEnvironmentSummary === 'function') {
                activeProfileId = null;
            } else {
                resolvedActiveId = activeProfileId;
            }
        }
        if (!resolvedActiveId && runningProfiles.length === 1) {
            resolvedActiveId = runningProfiles[0].id;
            resolvedActiveName = runningProfiles[0].name;
        }

        return {
            selectedProfileId: activeProfileId,
            activeProfileId: resolvedActiveId,
            activeProfileName: resolvedActiveName,
            runningProfiles,
        };
    }

    const backendApi = {
        attachCdpGuard(guard) {
            cdpGuard = guard;
        },

        setBoundPortGetter(getter) {
            if (typeof getter === 'function') {
                getBoundPort = getter;
            }
        },

        setStateListener(listener) {
            stateListener = typeof listener === 'function' ? listener : null;
        },

        getActiveTargetSnapshot,

        isProfileProxyHealthy(profileId) {
            if (
                environmentService.runningProcesses &&
                typeof environmentService.runningProcesses.has === 'function' &&
                !environmentService.runningProcesses.has(profileId)
            ) {
                return false;
            }
            const proxyId = boundProxyByProfile.get(profileId);
            if (!proxyId) {
                return true;
            }
            if (proxyService?.isRunning) return proxyService.isRunning(proxyId);
            const summary = getProxySummaryMap().get(proxyId);
            return Boolean(summary && summary.status === 'running');
        },

        async resolveGuardedCdpTarget(requestedProfileId = null) {
            const allEnvs = await environmentService.getAllEnvironments();
            const list = Array.isArray(allEnvs) ? allEnvs : [];
            const proxyMap = getProxySummaryMap();

            let targetEnv;
            if (requestedProfileId) {
                const normalizedId = validateUuid(
                    requestedProfileId,
                    'profileId',
                );
                targetEnv = list.find((item) => item.id === normalizedId);
                if (!targetEnv) {
                    throw createValidationError(
                        `Profile not found: ${normalizedId}`,
                        'PROFILE_NOT_FOUND',
                        404,
                    );
                }
                if (!targetEnv.isRunning) {
                    throw createValidationError(
                        `Profile "${targetEnv.name}" is not running. Start it in Mirage or call start_profile first.`,
                        'PROFILE_NOT_RUNNING',
                        409,
                        {
                            profileId: targetEnv.id,
                            profileName: targetEnv.name,
                            isRunning: false,
                        },
                    );
                }
            } else {
                const port = getBoundPort();
                const baseUrl = `http://127.0.0.1:${port}`;
                const running = list.filter((item) => Boolean(item.isRunning));
                if (running.length === 0) {
                    throw createValidationError(
                        `No Mirage profile is currently running. Launch one via Mirage MCP (${baseUrl}/mcp -> list_profiles, start_profile) or HTTP (GET ${baseUrl}/api/v1/profiles, POST ${baseUrl}/api/v1/profiles/start with {"name":"<profileName>"}).`,
                        'NO_RUNNING_PROFILE',
                        503,
                        { runningCount: 0 },
                    );
                }
                targetEnv = computeEffectiveActiveEnv(list);
                if (!targetEnv) {
                    throw createValidationError(
                        `Multiple Mirage profiles are running. Switch target via Mirage MCP (${baseUrl}/mcp -> switch_active_profile) or POST ${baseUrl}/api/v1/active-profile with {"name":"<profileName>"}.`,
                        'AMBIGUOUS_ACTIVE_PROFILE',
                        409,
                        {
                            runningProfiles: running.map((item) => ({
                                id: item.id,
                                name: item.name,
                            })),
                        },
                    );
                }
            }

            ensureProfileProxyRunning(targetEnv, proxyMap);
            const conn = await waitForReadyInternalConnection(
                targetEnv.id,
                null,
                4000,
            );

            return {
                profileId: targetEnv.id,
                name: targetEnv.name,
                internalDebugPort: conn.debugPort,
                internalWsEndpoint: conn.wsEndpoint,
            };
        },

        async getStatus() {
            const allEnvs = await environmentService.getAllEnvironments();
            const list = Array.isArray(allEnvs) ? allEnvs : [];
            const runningCount = list.filter((env) =>
                Boolean(env.isRunning),
            ).length;
            const activeEnv = computeEffectiveActiveEnv(list);
            const port = getBoundPort();
            const baseUrl = `http://127.0.0.1:${port}`;
            const cdpSnap = cdpGuard?.getDiagnosticsSnapshot?.() || {
                activeSessions: [],
                recentClosures: [],
            };
            const stalledCdpSessions = cdpSnap.activeSessions.filter(
                (s) => Array.isArray(s.stalledCommands) && s.stalledCommands.length > 0,
            ).length;
            const recentIssues = collectRecentIssues({ limit: 5 });

            return {
                status: 'ok',
                version: appVersion,
                cdpEndpoint: baseUrl,
                mcpEndpoint: `${baseUrl}/mcp`,
                diagnosticsEndpoint: `${baseUrl}/api/v1/diagnostics`,
                activeProfileId: activeEnv ? activeEnv.id : null,
                activeProfileName: activeEnv ? activeEnv.name : null,
                profiles: {
                    total: list.length,
                    running: runningCount,
                    stopped: Math.max(0, list.length - runningCount),
                },
                diagnosticsSummary: {
                    activeCdpSessions: cdpSnap.activeSessions.length,
                    stalledCdpSessions,
                    recentIssueCount: recentIssues.length,
                },
                ...(recentIssues.length > 0 ? { recentIssues } : {}),
            };
        },

        async resolveProfileSelector(selector = {}) {
            const { env } = await findProfileBySelector(selector);
            return {
                id: env.id,
                name: env.name,
                browserEngine: env.browserEngine || 'fingerprint-chromium',
                isRunning: Boolean(env.isRunning),
            };
        },

        async getDiagnostics({ profileId = undefined, name = undefined, limit = 30 } = {}) {
            let resolvedProfileId;
            let resolvedProfileName;
            if (profileId || name) {
                const { env } = await findProfileBySelector({ profileId, name });
                resolvedProfileId = env.id;
                resolvedProfileName = env.name;
            }
            const boundedLimit = Math.max(1, Math.min(100, Number(limit) || 30));
            const cdp = cdpGuard?.getDiagnosticsSnapshot?.(resolvedProfileId || null) || {
                activeSessions: [],
                recentClosures: [],
            };
            const recentIssues = collectRecentIssues({
                profileId: resolvedProfileId,
                limit: boundedLimit,
            });
            return {
                generatedAt: new Date().toISOString(),
                ...(resolvedProfileId
                    ? {
                          profileId: resolvedProfileId,
                          profileName: resolvedProfileName,
                      }
                    : {}),
                cdp,
                recentIssues,
            };
        },

        async listProfiles(filters = {}) {
            const allEnvs = await environmentService.getAllEnvironments();
            const list = Array.isArray(allEnvs) ? allEnvs : [];
            const proxyMap = getProxySummaryMap();
            const activeEnv = computeEffectiveActiveEnv(list);
            const port = getBoundPort();

            const filtered = list.filter((env) => {
                if (!env) return false;
                if (filters.group && env.groupName !== filters.group) {
                    return false;
                }
                if (
                    filters.tag &&
                    !matchesTagFilter(env.tags || [], filters.tag)
                ) {
                    return false;
                }
                if (filters.name) {
                    const targetName = filters.name.toLowerCase();
                    if ((env.name || '').toLowerCase() !== targetName) {
                        return false;
                    }
                }
                const sessionCount = env.isRunning
                    ? Math.max(
                          0,
                          Number(
                              cdpGuard?.getProfileSessionCount?.(env.id) ??
                                  env.activeCdpSessions,
                          ) || 0,
                      )
                    : 0;
                if (filters.status === 'running' && !env.isRunning) {
                    return false;
                }
                if (filters.status === 'stopped' && env.isRunning) {
                    return false;
                }
                if (filters.status === 'idle') {
                    const inFlightLifecycleOps =
                        coordinator.isProfileBusy?.(env.id) ? 1 : 0;
                    const proxySummary = env.proxyId
                        ? proxyMap.get(env.proxyId) || null
                        : null;
                    const proxyHealthy = !env.proxyId
                        ? true
                        : Boolean(
                              proxySummary &&
                                  proxySummary.status === 'running' &&
                                  (typeof proxyService?.isRunning !==
                                      'function' ||
                                      proxyService.isRunning(env.proxyId)),
                          );
                    if (
                        !isProfileIdleForAutomation({
                            isRunning: env.isRunning,
                            activeCdpSessions: sessionCount,
                            inFlightLifecycleOps,
                            proxyHealthy,
                        })
                    ) {
                        return false;
                    }
                }
                if (filters.query) {
                    const needle = filters.query.toLowerCase();
                    const hay = `${env.name || ''}\n${env.notes || ''}\n${env.id || ''}`.toLowerCase();
                    if (!hay.includes(needle)) {
                        return false;
                    }
                }
                return true;
            });

            const offset = filters.offset || 0;
            const page = filtered.slice(offset, filters.limit ? offset + filters.limit : undefined);
            const profiles = page.map((env) => {
                if (env.isRunning) {
                    boundProxyByProfile.set(env.id, env.proxyId || '');
                }
                const guardedCdp = env.isRunning
                    ? buildGuardedEndpointsForProfile(env.id)
                    : null;
                const proxySummary = env.proxyId
                    ? proxyMap.get(env.proxyId) || null
                    : null;
                const isActiveTarget = Boolean(
                    activeEnv && activeEnv.id === env.id,
                );
                const sessionCount = env.isRunning
                    ? Math.max(
                          0,
                          Number(
                              cdpGuard?.getProfileSessionCount?.(env.id) ??
                                  env.activeCdpSessions,
                          ) || 0,
                      )
                    : 0;
                if (filters.view === 'summary') {
                    return {
                        id: env.id,
                        name: env.name,
                        groupName: env.groupName,
                        isRunning: Boolean(env.isRunning),
                        isActiveTarget,
                        activeCdpSessions: sessionCount,
                        aiConnected: sessionCount > 0,
                        proxyStatus:
                            proxySummary?.status ??
                            (env.proxyId ? 'unknown' : null),
                    };
                }
                const sanitized = sanitizeProfileForAutomation(
                    env,
                    guardedCdp,
                    proxySummary,
                    isActiveTarget,
                    sessionCount,
                );
                const cdpDiag = cdpGuard?.getProfileDiagnostics?.(env.id);
                const recentIssues = collectRecentIssues({
                    profileId: env.id,
                    limit: 5,
                });
                if (
                    (cdpDiag &&
                        (cdpDiag.activeSessions.length > 0 ||
                            cdpDiag.lastSessionClose)) ||
                    recentIssues.length > 0
                ) {
                    sanitized.diagnostics = {
                        activeSessions: cdpDiag?.activeSessions || [],
                        lastSessionClose: cdpDiag?.lastSessionClose || null,
                        recentIssues,
                    };
                }
                return sanitized;
            });

            return {
                count: profiles.length,
                ...(filters.limit || offset ? { total: filtered.length, nextOffset: offset + profiles.length < filtered.length ? offset + profiles.length : null } : {}),
                cdpEndpoint: `http://127.0.0.1:${port}`,
                activeProfileId: activeEnv ? activeEnv.id : null,
                profiles,
            };
        },

        startProfile({
            profileId,
            name,
            setActive = true,
            explicitSetActive = undefined,
            background = true,
        } = {}) {
            return runProfileOperation({ profileId, name }, async (resolvedId) => {
                const { env: existingEnv } = await findProfileBySelector({
                    profileId: resolvedId,
                });

                const existingSessions =
                    Number(cdpGuard?.getProfileSessionCount?.(resolvedId)) || 0;
                if (existingSessions > 0) {
                    throw createValidationError(
                        `Profile "${existingEnv.name}" is already occupied by an active AI CDP session. Select another idle profile via list_profiles(status="idle") or disconnect the active CDP session first.`,
                        'PROFILE_BUSY',
                        409,
                        {
                            profileId: resolvedId,
                            profileName: existingEnv.name,
                            activeCdpSessions: existingSessions,
                            hint: 'Call list_profiles(status="idle") to pick another available profile, or disconnect the existing CDP client first.',
                        },
                    );
                }

                let initialInternalConn = null;
                if (typeof environmentService.launchEnvironmentForAutomation === 'function') {
                    const res = await environmentService.launchEnvironmentForAutomation(
                        resolvedId,
                        15000,
                        { background: background !== false },
                    );
                    initialInternalConn = normalizeCdpConnectionInfo(
                        res?.cdp || res,
                    );
                } else {
                    const launched = await environmentService.launchEnvironment(
                        resolvedId,
                        { background: background !== false },
                    );
                    if (!launched) {
                        throw createValidationError(
                            `Failed to launch profile: ${resolvedId}`,
                            'LAUNCH_FAILED',
                            500,
                        );
                    }
                }

                await waitForReadyInternalConnection(
                    resolvedId,
                    initialInternalConn,
                    8000,
                );

                const refreshedList = await environmentService.getAllEnvironments();
                const list = Array.isArray(refreshedList) ? refreshedList : [];
                const updatedEnv = list.find((item) => item.id === resolvedId);
                if (!updatedEnv?.isRunning) {
                    throw createValidationError('Profile stopped before startup completed', 'PROFILE_NOT_RUNNING', 409);
                }
                const proxyMap = getProxySummaryMap();
                ensureProfileProxyRunning(updatedEnv, proxyMap);

                // Protect another AI agent actively connected on the default slot (whether explicit or
                // implicitly resolved from a single desktop-launched profile) unless setActive: true was explicitly requested.
                const activeSlotOwnerIds =
                    typeof cdpGuard?.getActiveSlotProfileIds === 'function'
                        ? cdpGuard.getActiveSlotProfileIds()
                        : [];
                let otherActiveSlotProfileId =
                    activeSlotOwnerIds.find((id) => id !== resolvedId) || null;
                if (
                    !otherActiveSlotProfileId &&
                    (cdpGuard?.getActiveSlotSessionCount?.() ?? 0) > 0 &&
                    activeProfileId &&
                    activeProfileId !== resolvedId
                ) {
                    otherActiveSlotProfileId = activeProfileId;
                }
                const activeSlotBusyOnOther =
                    explicitSetActive === undefined &&
                    Boolean(otherActiveSlotProfileId);

                if (activeSlotBusyOnOther) {
                    if (!activeProfileId && otherActiveSlotProfileId) {
                        activeProfileId = otherActiveSlotProfileId;
                    }
                } else if (setActive !== false) {
                    const previousActive = activeProfileId;
                    activeProfileId = resolvedId;
                    if (previousActive !== resolvedId) {
                        cdpGuard?.disconnectActiveSlotSessions?.(
                            resolvedId,
                            'Switched active target profile',
                        );
                    }
                }

                const activeEnv = computeEffectiveActiveEnv(list);
                const isActiveTarget = Boolean(
                    activeEnv && activeEnv.id === resolvedId,
                );
                const guardedCdp = buildGuardedEndpointsForProfile(resolvedId);
                const proxySummary = updatedEnv.proxyId
                    ? proxyMap.get(updatedEnv.proxyId) || null
                    : null;
                const sessionCount = Math.max(
                    0,
                    Number(cdpGuard?.getProfileSessionCount?.(resolvedId)) || 0,
                );
                const port = getBoundPort();
                notifyStateChanged();

                return {
                    started: true,
                    profileId: resolvedId,
                    name: updatedEnv.name,
                    isActiveTarget,
                    cdpEndpoint: `http://127.0.0.1:${port}`,
                    profileCdpEndpoint: guardedCdp.httpEndpoint,
                    activeCdpEndpoint: `http://127.0.0.1:${port}`,
                    wsEndpoint: guardedCdp.wsEndpoint,
                    profile: sanitizeProfileForAutomation(
                        updatedEnv,
                        guardedCdp,
                        proxySummary,
                        isActiveTarget,
                        sessionCount,
                    ),
                };
            });
        },

        stopProfile({
            profileId,
            name,
            clearCache = false,
            force = false,
        } = {}) {
            return runProfileOperation({ profileId, name }, async (resolvedId) => {
                const { env } = await findProfileBySelector({ profileId: resolvedId });

                const activeSessions =
                    Number(cdpGuard?.getProfileSessionCount?.(resolvedId)) || 0;
                if (!force && activeSessions > 0) {
                    throw createValidationError(
                        `Profile "${env.name}" has an active AI CDP session (${activeSessions}). Disconnect the CDP client first, or pass force: true to terminate the session and stop the browser.`,
                        'PROFILE_BUSY',
                        409,
                        {
                            profileId: resolvedId,
                            profileName: env.name,
                            activeCdpSessions: activeSessions,
                            hint: 'Disconnect your CDP client to return the profile to idle, or retry stop_profile with force: true to forcefully stop the browser.',
                        },
                    );
                }

                cdpGuard?.disconnectProfileSessions?.(
                    resolvedId,
                    'Profile stopped',
                );

                let stopped = false;
                if (env.isRunning) {
                    stopped = Boolean(
                        await environmentService.closeEnvironment(resolvedId),
                    );
                    if (!stopped && (await findProfileBySelector({ profileId: resolvedId })).env.isRunning) {
                        throw new Error('Profile is still running. Retry stopping it.');
                    }
                }
                let cacheCleared = false;
                if (
                    clearCache &&
                    typeof environmentService.clearEnvironmentCache === 'function'
                ) {
                    await environmentService.clearEnvironmentCache(resolvedId);
                    cacheCleared = true;
                }
                boundProxyByProfile.delete(resolvedId);
                if (
                    env.proxyId &&
                    proxyCoordinator &&
                    typeof proxyCoordinator.releaseIfUnused === 'function'
                ) {
                    await proxyCoordinator.releaseIfUnused(env.proxyId);
                }

                if (activeProfileId === resolvedId) {
                    activeProfileId = null;
                }
                notifyStateChanged();

                return {
                    profileId: resolvedId,
                    name: env.name,
                    stopped,
                    ...(clearCache ? { cacheCleared } : {}),
                };
            });
        },

        async manageProfile(input = {}) {
            const action = input.action;

            if (action === 'create') {
                if (typeof environmentService.createEnvironment !== 'function') {
                    throw createValidationError(
                        'Profile creation is not supported by this backend',
                        'UNSUPPORTED_OPERATION',
                        501,
                    );
                }
                const proxyMap = getProxySummaryMap();
                if (input.proxyId && proxyService && !proxyMap.has(input.proxyId)) {
                    throw createValidationError(
                        `Managed proxy not found: ${input.proxyId}`,
                        'PROXY_NOT_FOUND',
                        404,
                    );
                }
                let created = await environmentService.createEnvironment(
                    input.name,
                    input.groupName || '用户分组',
                    input.notes || '',
                    {
                        browserEngine: input.browserEngine,
                        proxyId: input.proxyId,
                        tags: input.tags,
                    },
                );
                if (
                    input.startupUrl &&
                    typeof environmentService.updateEnvironment === 'function'
                ) {
                    created = await environmentService.updateEnvironment(created.id, {
                        startupUrl: input.startupUrl,
                    });
                }
                const proxySummary = created.proxyId
                    ? proxyMap.get(created.proxyId) || null
                    : null;
                notifyStateChanged();
                return {
                    action: 'create',
                    profile: sanitizeProfileForAutomation(
                        created,
                        null,
                        proxySummary,
                        false,
                        0,
                    ),
                };
            }

            if (action === 'clone') {
                if (typeof environmentService.cloneEnvironment !== 'function') {
                    throw createValidationError(
                        'Profile cloning is not supported by this backend',
                        'UNSUPPORTED_OPERATION',
                        501,
                    );
                }
                const { env } = await findProfileBySelector({
                    profileId: input.profileId,
                    name: input.name,
                });
                const cloned = await environmentService.cloneEnvironment(
                    env.id,
                    input.newName,
                );
                const proxyMap = getProxySummaryMap();
                const proxySummary = cloned.proxyId
                    ? proxyMap.get(cloned.proxyId) || null
                    : null;
                notifyStateChanged();
                return {
                    action: 'clone',
                    sourceProfileId: env.id,
                    profile: sanitizeProfileForAutomation(
                        cloned,
                        null,
                        proxySummary,
                        false,
                        0,
                    ),
                };
            }

            if (action === 'rotate_ip') {
                const { env } = await findProfileBySelector({
                    profileId: input.profileId,
                    name: input.name,
                });
                if (!env.proxyId) {
                    throw createValidationError(
                        `Profile "${env.name}" is not bound to a managed proxy`,
                        'NO_MANAGED_PROXY',
                        409,
                    );
                }
                if (
                    !proxyService ||
                    typeof proxyService.rotateProxyIp !== 'function'
                ) {
                    throw createValidationError(
                        'Managed proxy IP rotation is unavailable',
                        'UNSUPPORTED_OPERATION',
                        501,
                    );
                }
                const rotated = await proxyService.rotateProxyIp(env.proxyId);
                const latestSummary =
                    getProxySummaryMap().get(env.proxyId) || null;
                const mergedSummary = latestSummary
                    ? {
                          ...latestSummary,
                          ...(rotated?.exitInfo &&
                          typeof rotated.exitInfo === 'object'
                              ? { exitInfo: rotated.exitInfo }
                              : {}),
                      }
                    : rotated;
                notifyStateChanged();
                return {
                    action: 'rotate_ip',
                    profileId: env.id,
                    name: env.name,
                    statusCode:
                        typeof rotated?.statusCode === 'number'
                            ? rotated.statusCode
                            : 200,
                    proxy: sanitizeProxyForAutomation(mergedSummary),
                };
            }

            if (action === 'clear_cache') {
                return runProfileOperation(
                    { profileId: input.profileId, name: input.name },
                    async (resolvedId) => {
                        const { env } = await findProfileBySelector({
                            profileId: resolvedId,
                        });
                        if (env.isRunning) {
                            throw createValidationError(
                                `Profile "${env.name}" is running. Call stop_profile before clearing cache.`,
                                'PROFILE_RUNNING',
                                409,
                            );
                        }
                        if (
                            typeof environmentService.clearEnvironmentCache !==
                            'function'
                        ) {
                            throw createValidationError(
                                'Cache clearing is unavailable',
                                'UNSUPPORTED_OPERATION',
                                501,
                            );
                        }
                        const stats =
                            await environmentService.clearEnvironmentCache(
                                resolvedId,
                            );
                        return {
                            action: 'clear_cache',
                            profileId: resolvedId,
                            name: env.name,
                            ...(stats && typeof stats === 'object'
                                ? stats
                                : { cleared: true }),
                        };
                    },
                );
            }

            if (action === 'export_cookies') {
                const { env } = await findProfileBySelector({
                    profileId: input.profileId,
                    name: input.name,
                });
                if (!env.isRunning) {
                    throw createValidationError(
                        `Profile "${env.name}" is not running. Call start_profile first.`,
                        'PROFILE_NOT_RUNNING',
                        409,
                    );
                }
                ensureProfileProxyRunning(env);
                if (
                    typeof environmentService.exportEnvironmentCookies !== 'function'
                ) {
                    throw createValidationError(
                        'Cookie export is unavailable',
                        'UNSUPPORTED_OPERATION',
                        501,
                    );
                }
                const exported = await environmentService.exportEnvironmentCookies(
                    env.id,
                    input.format || 'json',
                );
                return {
                    action: 'export_cookies',
                    profileId: env.id,
                    name: env.name,
                    count: exported.count,
                    format: exported.format,
                    content: exported.content,
                };
            }

            if (action === 'import_cookies') {
                const { env } = await findProfileBySelector({
                    profileId: input.profileId,
                    name: input.name,
                });
                if (!env.isRunning) {
                    throw createValidationError(
                        `Profile "${env.name}" is not running. Call start_profile first.`,
                        'PROFILE_NOT_RUNNING',
                        409,
                    );
                }
                ensureProfileProxyRunning(env);
                if (
                    typeof environmentService.importEnvironmentCookies !== 'function'
                ) {
                    throw createValidationError(
                        'Cookie import is unavailable',
                        'UNSUPPORTED_OPERATION',
                        501,
                    );
                }
                const imported = await environmentService.importEnvironmentCookies(
                    env.id,
                    input.cookiesText,
                );
                return {
                    action: 'import_cookies',
                    profileId: env.id,
                    name: env.name,
                    importedCount: imported.importedCount,
                };
            }

            throw createValidationError(
                `Unsupported manage_profile action: ${String(action)}`,
                'INVALID_INPUT',
                400,
            );
        },

        async switchActiveProfile({ profileId, name } = {}) {
            // Allow clearing explicit selection back to automatic single-profile mode
            if (
                (profileId === null || profileId === '') &&
                (name === undefined || name === null || name === '')
            ) {
                activeProfileId = null;
                cdpGuard?.disconnectActiveSlotSessions?.(
                    null,
                    'Reset active target profile to automatic mode',
                );
                notifyStateChanged();
                const port = getBoundPort();
                const allEnvs = await environmentService.getAllEnvironments();
                const autoEnv = computeEffectiveActiveEnv(allEnvs);
                return {
                    activeProfileId: autoEnv ? autoEnv.id : null,
                    name: autoEnv ? autoEnv.name : null,
                    cdpEndpoint: `http://127.0.0.1:${port}`,
                    wsEndpoint: autoEnv
                        ? buildGuardedBrowserWsUrl(port, autoEnv.id, false)
                        : null,
                };
            }

            const { env } = await findProfileBySelector({ profileId, name });
            if (!env.isRunning) {
                throw createValidationError(
                    `Profile "${env.name}" is not running. Call start_profile first.`,
                    'PROFILE_NOT_RUNNING',
                    409,
                );
            }
            ensureProfileProxyRunning(env);
            await waitForReadyInternalConnection(env.id, null, 4000);

            activeProfileId = env.id;
            cdpGuard?.disconnectActiveSlotSessions?.(
                env.id,
                `Switched active target profile to ${env.name}`,
            );
            notifyStateChanged();

            const port = getBoundPort();
            return {
                activeProfileId: env.id,
                name: env.name,
                cdpEndpoint: `http://127.0.0.1:${port}`,
                wsEndpoint: buildGuardedBrowserWsUrl(port, env.id, false),
            };
        },

        closeAutomationResources() {
            cdpGuard?.closeAll?.();
            boundProxyByProfile.clear();
        },
    };

    return backendApi;
}

export class AutomationService {
    /**
     * @param {{
     *   configManager: any,
     *   server: any,
     *   stdioBridgePath?: string,
     *   onStateChange?: ((status: any) => void) | null,
     *   logger?: { info?: (...args: any[]) => void, warn?: (...args: any[]) => void, error?: (...args: any[]) => void },
     * }} options
     */
    constructor({
        configManager,
        server,
        stdioBridgePath = '',
        onStateChange = null,
        logger = console,
    }) {
        if (!configManager || !server) {
            throw new Error(
                'AutomationService requires configManager and server',
            );
        }
        this.configManager = configManager;
        this.server = server;
        this.stdioBridgePath = stdioBridgePath;
        this.onStateChange =
            typeof onStateChange === 'function' ? onStateChange : null;
        this.logger = logger || console;
        this.lastError = undefined;

        if (typeof this.server?.backend?.setStateListener === 'function') {
            this.server.backend.setStateListener(() => this.emitStateChange());
        }
    }

    emitStateChange() {
        if (!this.onStateChange) return;
        try {
            this.onStateChange(this.getStatus());
        } catch {
            // ignore listener errors
        }
    }

    async init() {
        const cfg = this.configManager.getConfig();
        const status = await this.syncServer();
        // Auto-migrate legacy Windows-reserved ports (45000–48999) persisted from older builds
        if (
            cfg.enabled &&
            !status.running &&
            status.lastError &&
            cfg.port >= 45000 &&
            cfg.port <= 48999
        ) {
            return this.pickAvailablePort();
        }
        return status;
    }

    async syncServer() {
        const cfg = this.configManager.getConfig();
        if (!cfg.enabled) {
            try {
                await this.server.stop();
                this.lastError = undefined;
            } catch (err) {
                this.lastError = sanitizeAutomationErrorMessage(err);
            }
            return this.getStatus();
        }

        try {
            await this.server.syncConfig({
                enabled: cfg.enabled,
                port: cfg.port,
                humanizeInput: cfg.humanizeInput !== false,
            });
            this.lastError = undefined;
        } catch (err) {
            this.lastError = sanitizeAutomationErrorMessage(err);
            this.logger?.warn?.(
                `[Automation] Service sync failed: ${this.lastError}`,
            );
            try {
                await this.server.stop();
            } catch {
                // ignore stop error after failed start
            }
        }
        return this.getStatus();
    }

    getStatus() {
        const targetSnapshot =
            typeof this.server?.backend?.getActiveTargetSnapshot === 'function'
                ? this.server.backend.getActiveTargetSnapshot()
                : {
                      activeProfileId: null,
                      activeProfileName: null,
                      runningProfiles: [],
                  };

        return this.configManager.getStatus({
            running: this.server.isRunning(),
            lastError: this.lastError || this.server.getLastError(),
            stdioBridgePath: this.stdioBridgePath,
            selectedProfileId: targetSnapshot.selectedProfileId,
            activeProfileId: targetSnapshot.activeProfileId,
            activeProfileName: targetSnapshot.activeProfileName,
            runningProfiles: targetSnapshot.runningProfiles,
        });
    }

    async updateConfig(patch) {
        this.configManager.updateConfig(patch);
        const status = await this.syncServer();
        this.emitStateChange();
        return status;
    }

    async setActiveProfile(profileIdOrNull) {
        if (typeof this.server?.backend?.switchActiveProfile === 'function') {
            await this.server.backend.switchActiveProfile({
                profileId: profileIdOrNull ?? null,
            });
        }
        const status = this.getStatus();
        this.emitStateChange();
        return status;
    }

    async testConnection() {
        const status = this.getStatus();
        if (!status.running) return 'listener';
        let token;
        try { token = this.getToken(); } catch { return 'auth'; }
        const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
        if (token) headers.Authorization = 'Bearer ' + token;
        try {
            const call = async (method, params) => {
                const response = await fetch('http://127.0.0.1:' + status.port + '/mcp', {
                    method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(3000),
                    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
                });
                return { status: response.status, data: await response.json() };
            };
            const init = await call('initialize', { protocolVersion: '2025-11-25', capabilities: {},
                clientInfo: { name: 'Mirage Settings', version: '1' } });
            if ([401, 403].includes(init.status)) return 'auth';
            if (!init.data.result?.protocolVersion) return 'tools';
            headers['MCP-Protocol-Version'] = init.data.result.protocolVersion;
            const found = await call('tools/list', {});
            const tools = found.data.result?.tools || [];
            return [
                'list_profiles',
                'start_profile',
                'stop_profile',
                'switch_active_profile',
                'manage_profile',
            ].every((name) => tools.some((tool) => tool.name === name))
                ? 'ready'
                : 'tools';
        } catch { return 'listener'; }
    }

    getToken() {
        return typeof this.configManager.getToken === 'function'
            ? this.configManager.getToken()
            : null;
    }

    rotateToken() {
        if (typeof this.configManager.rotateToken !== 'function') {
            return null;
        }
        const nextToken = this.configManager.rotateToken();
        this.server?.disconnectAllSessions?.();
        this.emitStateChange();
        return nextToken;
    }

    async pickAvailablePort({ probe } = {}) {
        const cfg = this.configManager.getConfig();
        const locale =
            typeof this.configManager.getLocale === 'function' &&
            this.configManager.getLocale() === 'en-US'
                ? 'en-US'
                : 'zh-CN';
        const excluded = new Set([cfg.port]);
        let lastStatus = this.getStatus();

        for (let attempt = 0; attempt < 3; attempt += 1) {
            const candidatePort = await findAvailableAutomationPort({
                preferredPort: DEFAULT_AUTOMATION_PORT,
                excludePorts: Array.from(excluded),
                ...(typeof probe === 'function' ? { probe } : {}),
                locale,
            });
            lastStatus = await this.updateConfig({ port: candidatePort });
            if (!lastStatus.lastError) {
                return lastStatus;
            }
            excluded.add(candidatePort);
        }

        return lastStatus;
    }

    async shutdown() {
        try {
            this.server?.backend?.closeAutomationResources?.();
            await this.server.stop();
        } catch (err) {
            this.logger?.warn?.(
                `[Automation] Server shutdown error: ${sanitizeAutomationErrorMessage(err)}`,
            );
        }
    }
}
