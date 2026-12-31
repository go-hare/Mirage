import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import WebSocket, { WebSocketServer } from 'ws';
import { AutomationServer } from '../apps/desktop/src/transport/automationServer.js';
import { AuditLogService } from '../apps/desktop/src/services/auditLogService.js';
import { createAutomationBackend } from '../apps/desktop/src/services/automationService.js';
import {
    createMcpHandler,
    DEFAULT_MCP_PROTOCOL_VERSION,
    MCP_TOOLS,
} from '../apps/desktop/src/transport/mcpServer.js';
import {
    forwardJsonRpcOverHttp,
    resolveMcpEndpointUrl,
    runStdioBridge,
} from '../apps/desktop/src/transport/mcpStdioBridge.js';

const PROFILE_1 = '11111111-1111-4111-8111-111111111111';
const PROFILE_2 = '22222222-2222-4222-8222-222222222222';
const PROFILE_3 = '33333333-3333-4333-8333-333333333333';
const PROXY_1 = '44444444-4444-4444-8444-444444444444';

function createBackendFixture() {
    const profiles = new Map([
        [
            PROFILE_1,
            {
                id: PROFILE_1,
                name: 'work-us',
                groupName: 'work',
                notes: 'Primary work profile',
                tags: ['team', 'jp'],
                proxy: 'http://user:pass@198.51.100.22:8080',
                proxyId: PROXY_1,
                browserEngine: 'fingerprint-chromium',
                isRunning: false,
            },
        ],
        [
            PROFILE_2,
            {
                id: PROFILE_2,
                name: 'backup-eu',
                groupName: 'backup',
                notes: 'Secondary account',
                tags: ['ops'],
                browserEngine: 'fingerprint-chromium',
                isRunning: false,
            },
        ],
    ]);

    const runningProcesses = new Map();
    const launchOptionsLog = [];
    const clearedCacheIds = [];
    const cookieJar = new Map();
    let clonedSeq = 0;

    const proxySummary = {
        id: PROXY_1,
        name: 'managed-us',
        type: 'socks5',
        status: 'running',
        exitInfo: { status: 'ready', ip: '203.0.113.10', countryCode: 'US' },
    };

    const environmentService = {
        runningProcesses,
        launchOptionsLog,
        clearedCacheIds,
        getAllEnvironments: async () =>
            Array.from(profiles.values()).map((p) => structuredClone(p)),
        getRunningEnvironmentSummary: () => {
            const running = Array.from(profiles.values()).filter(
                (p) => p.isRunning,
            );
            return {
                count: running.length,
                ids: running.map((p) => p.id),
                names: running.map((p) => p.name),
            };
        },
        launchEnvironment: async (id, options) => {
            const p = profiles.get(id);
            if (!p) return false;
            p.isRunning = true;
            launchOptionsLog.push({ id, options });
            runningProcesses.set(id, { debugPort: 55100, proxyId: p.proxyId });
            return true;
        },
        launchEnvironmentForAutomation: async (id, _timeoutMs, options) => {
            const p = profiles.get(id);
            if (!p) return false;
            p.isRunning = true;
            launchOptionsLog.push({ id, options });
            runningProcesses.set(id, { debugPort: 55100, proxyId: p.proxyId });
            return {
                debugPort: 55100,
                wsEndpoint: 'ws://127.0.0.1:55100/devtools/browser/internal',
            };
        },
        closeEnvironment: async (id) => {
            const p = profiles.get(id);
            if (!p) return false;
            p.isRunning = false;
            runningProcesses.delete(id);
            return true;
        },
        getAutomationConnectionInfo: async (id) => {
            if (!runningProcesses.has(id)) return null;
            return {
                debugPort: 55100,
                wsEndpoint: 'ws://127.0.0.1:55100/devtools/browser/internal',
            };
        },
        createEnvironment: async (name, groupName, notes, opts = {}) => {
            const created = {
                id: PROFILE_3,
                name,
                groupName,
                notes,
                tags: opts.tags || [],
                proxyId: opts.proxyId,
                browserEngine: opts.browserEngine || 'fingerprint-chromium',
                isRunning: false,
            };
            profiles.set(created.id, created);
            return structuredClone(created);
        },
        updateEnvironment: async (id, patch) => {
            const target = profiles.get(id);
            Object.assign(target, patch);
            return structuredClone(target);
        },
        cloneEnvironment: async (sourceId, newName) => {
            const src = profiles.get(sourceId);
            clonedSeq += 1;
            const cloneId = `55555555-5555-4555-8555-55555555555${clonedSeq}`;
            const cloned = {
                ...structuredClone(src),
                id: cloneId,
                name: newName || `${src.name}-clone`,
                isRunning: false,
            };
            profiles.set(cloneId, cloned);
            return structuredClone(cloned);
        },
        clearEnvironmentCache: async (id) => {
            clearedCacheIds.push(id);
            return { cleared: true, freedBytes: 4096 };
        },
        exportEnvironmentCookies: async (id, format = 'json') => {
            const list = cookieJar.get(id) || [
                { name: 'sid', value: 'synth_cookie_1', domain: '.example.com', path: '/' },
            ];
            return {
                count: list.length,
                format,
                content:
                    format === 'netscape'
                        ? '.example.com\tTRUE\t/\tFALSE\t0\tsid\tsynth_cookie_1\n'
                        : JSON.stringify(list),
            };
        },
        importEnvironmentCookies: async (id, rawContent) => {
            const parsed = JSON.parse(rawContent);
            cookieJar.set(id, parsed);
            return { importedCount: parsed.length, totalParsed: parsed.length };
        },
    };

    const proxyService = {
        list: () => [structuredClone(proxySummary)],
        isRunning: (id) => id === PROXY_1 && proxySummary.status === 'running',
        rotateProxyIp: async (id) => {
            assert.equal(id, PROXY_1);
            proxySummary.exitInfo = {
                status: 'ready',
                ip: '203.0.113.99',
                countryCode: 'US',
            };
            return {
                ok: true,
                statusCode: 200,
                exitInfo: structuredClone(proxySummary.exitInfo),
            };
        },
    };

    const backend = createAutomationBackend({
        environmentService,
        proxyService,
        appVersion: '1.7.1',
    });
    backend.__fixture = { environmentService, proxyService, proxySummary };
    return backend;
}

test('stdio keeps the negotiated version and answers ping while an ordered profile write waits', { timeout: 3000 }, async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let finishStart;
    const paused = new Promise(resolve => { finishStart = resolve; });
    const calls = [];
    const replies = [];
    output.setEncoding('utf8');
    output.on('data', line => {
        const id = JSON.parse(line).id;
        replies.push(id);
        if (id === 3) finishStart();
    });
    const done = runStdioBridge({
        input, output, token: '', apiUrl: 'http://127.0.0.1:18922',
        async fetchImpl(_url, options) {
            const request = JSON.parse(options.body);
            calls.push({ id: request.id, version: new Headers(options.headers).get('MCP-Protocol-Version') });
            if (request.id === 2) await paused;
            const result = request.method === 'initialize' ? { protocolVersion: '2025-11-25' } : {};
            return Response.json({ jsonrpc: '2.0', id: request.id, result });
        },
    });
    for (const [id, method, params] of [
        [1, 'initialize', {}], [2, 'tools/call', { name: 'start_profile' }],
        [3, 'ping', {}], [4, 'tools/call', { name: 'stop_profile' }],
    ]) input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    input.end();
    await done;
    assert.deepEqual(replies, [1, 3, 2, 4]);
    assert.ok(calls.filter(call => call.id !== 1).every(call => call.version === '2025-11-25'));
});

test('MCP handler exposes the 14 profile and concurrent page automation tools and supports profileId or name', async () => {
    assert.deepEqual(
        MCP_TOOLS.map((t) => t.name),
        [
            'list_profiles',
            'start_profile',
            'stop_profile',
            'switch_active_profile',
            'manage_profile',
            'batch_profiles',
            'page_tabs',
            'page_navigate',
            'page_snapshot',
            'page_click',
            'page_type',
            'page_scroll',
            'page_screenshot',
            'page_eval',
        ],
    );

    const backend = createBackendFixture();
    backend.setBoundPortGetter(() => 18922);
    const handler = createMcpHandler({ backend });

    const initRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: DEFAULT_MCP_PROTOCOL_VERSION },
    });
    assert.equal(initRes.result.protocolVersion, DEFAULT_MCP_PROTOCOL_VERSION);
    assert.equal(initRes.result.serverInfo.name, 'mirage-mcp');
    assert.match(initRes.result.instructions, /never mutate inputs/i);
    assert.match(initRes.result.instructions, /evaluate_script/i);

    const toolsRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
    });
    assert.equal(toolsRes.result.tools.length, 14);

    // Start profile by name ("work-us") without needing UUID lookup first; defaults background=true
    const startPrimary = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
            name: 'start_profile',
            arguments: { name: 'WORK-US' }, // case-insensitive match
        },
    });
    assert.equal(startPrimary.result.isError, false);
    assert.equal(
        backend.__fixture.environmentService.launchOptionsLog[0].options.background,
        true,
    );
    const startedData = startPrimary.result.structuredContent;
    assert.equal(startedData.profileId, PROFILE_1);
    assert.equal(startedData.isActiveTarget, true);
    assert.equal(startedData.cdpEndpoint, 'http://127.0.0.1:18922');
    assert.equal(
        startedData.wsEndpoint,
        `ws://127.0.0.1:18922/devtools/browser/${PROFILE_1}`,
    );
    // Proxy credentials redacted and internal port 55100 never exposed
    assert.equal(
        startedData.profile.proxy,
        'http://[redacted]@198.51.100.22:8080',
    );
    assert.equal(JSON.stringify(startedData).includes('55100'), false);

    // Simulate active external AI CDP session on default slot for PROFILE_1:
    // starting PROFILE_2 WITHOUT explicit setActive must preserve PROFILE_1 on the active slot!
    let activeSlotCount = 1;
    const sessionCounts = new Map([[PROFILE_1, 1]]);
    backend.attachCdpGuard({
        getActiveSlotSessionCount: () => activeSlotCount,
        getProfileSessionCount: (id) => sessionCounts.get(id) || 0,
        disconnectProfileSessions: () => {},
        disconnectActiveSlotSessions: () => {},
    });

    const startSecondary = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
            name: 'start_profile',
            arguments: { profileId: PROFILE_2 },
        },
    });
    assert.equal(startSecondary.result.structuredContent.isActiveTarget, false);

    // `status: "idle"` returns only running profiles with zero active AI CDP sessions (PROFILE_2)
    const listIdle = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 50,
        method: 'tools/call',
        params: {
            name: 'list_profiles',
            arguments: { status: 'idle' },
        },
    });
    assert.equal(listIdle.result.structuredContent.count, 1);
    assert.equal(listIdle.result.structuredContent.profiles[0].id, PROFILE_2);
    assert.equal(listIdle.result.structuredContent.profiles[0].aiConnected, false);

    const listRunning = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
            name: 'list_profiles',
            arguments: { status: 'running' },
        },
    });
    assert.equal(listRunning.result.structuredContent.count, 2);
    assert.equal(listRunning.result.structuredContent.activeProfileId, PROFILE_1);
    assert.equal(
        listRunning.result.structuredContent.profiles.find((p) => p.id === PROFILE_1)
            .aiConnected,
        true,
    );

    // Switch active profile to backup-eu by name
    activeSlotCount = 0;
    const switched = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
            name: 'switch_active_profile',
            arguments: { name: 'backup-eu' },
        },
    });
    assert.equal(switched.result.structuredContent.activeProfileId, PROFILE_2);

    // Stop profile with clearCache: true
    const stopped = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
            name: 'stop_profile',
            arguments: { name: 'backup-eu', clearCache: true },
        },
    });
    assert.equal(stopped.result.structuredContent.stopped, true);
    assert.equal(stopped.result.structuredContent.cacheCleared, true);
    assert.deepEqual(backend.__fixture.environmentService.clearedCacheIds, [PROFILE_2]);

    // Exercise 5th MCP tool `manage_profile` across all 6 infrastructure actions
    const createdRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 71,
        method: 'tools/call',
        params: {
            name: 'manage_profile',
            arguments: {
                action: 'create',
                name: 'agent-worker-1',
                groupName: 'agents',
                tags: ['pool', 'us'],
                proxyId: PROXY_1,
                startupUrl: 'https://example.org',
            },
        },
    });
    assert.equal(createdRes.result.isError, false);
    assert.equal(createdRes.result.structuredContent.profile.name, 'agent-worker-1');

    const clonedRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 72,
        method: 'tools/call',
        params: {
            name: 'manage_profile',
            arguments: {
                action: 'clone',
                name: 'work-us',
                newName: 'work-us-copy',
            },
        },
    });
    assert.equal(clonedRes.result.isError, false);
    assert.equal(clonedRes.result.structuredContent.profile.name, 'work-us-copy');

    const rotateRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 73,
        method: 'tools/call',
        params: {
            name: 'manage_profile',
            arguments: { action: 'rotate_ip', name: 'work-us' },
        },
    });
    assert.equal(rotateRes.result.isError, false);
    assert.equal(rotateRes.result.structuredContent.statusCode, 200);
    assert.equal(rotateRes.result.structuredContent.proxy.id, PROXY_1);
    assert.equal(
        rotateRes.result.structuredContent.proxy.exitInfo.ip,
        '203.0.113.99',
    );

    const importCookiesRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 74,
        method: 'tools/call',
        params: {
            name: 'manage_profile',
            arguments: {
                action: 'import_cookies',
                name: 'work-us',
                cookies: JSON.stringify([
                    { name: 'tok', value: 'synth_v2', domain: '.example.org', path: '/' },
                ]),
            },
        },
    });
    assert.equal(importCookiesRes.result.isError, false);
    assert.equal(importCookiesRes.result.structuredContent.importedCount, 1);

    const exportCookiesRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 75,
        method: 'tools/call',
        params: {
            name: 'manage_profile',
            arguments: {
                action: 'export_cookies',
                name: 'work-us',
                format: 'json',
            },
        },
    });
    assert.equal(exportCookiesRes.result.isError, false);
    assert.equal(exportCookiesRes.result.structuredContent.count, 1);

    const clearStoppedRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 76,
        method: 'tools/call',
        params: {
            name: 'manage_profile',
            arguments: { action: 'clear_cache', name: 'agent-worker-1' },
        },
    });
    assert.equal(clearStoppedRes.result.isError, false);
    assert.equal(clearStoppedRes.result.structuredContent.cleared, true);

    // Resources read
    const statusResource = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 8,
        method: 'resources/read',
        params: { uri: 'mirage://status' },
    });
    assert.equal(statusResource.result.contents.length, 1);
});

test('Streamable HTTP /mcp + tokenless stdio bridge round-trip cleanly on 127.0.0.1', async (t) => {
    const backend = createBackendFixture();
    const server = new AutomationServer({ backend });
    const { port } = await server.start({ port: 0 });
    t.after(async () => {
        await server.stop();
    });

    const baseUrl = `http://127.0.0.1:${port}`;
    assert.equal(resolveMcpEndpointUrl(baseUrl), `${baseUrl}/mcp`);

    // Forward without needing any token
    const directForward = await forwardJsonRpcOverHttp(
        { jsonrpc: '2.0', id: 10, method: 'tools/list' },
        { apiUrl: baseUrl },
    );
    assert.equal(directForward.status, 200);
    assert.equal(directForward.response.result.tools.length, 14);

    // Full stdio bridge stream test
    const input = new PassThrough();
    const output = new PassThrough();
    let stdoutText = '';
    output.on('data', (chunk) => {
        stdoutText += chunk.toString('utf8');
    });

    const bridgeDone = runStdioBridge({
        input,
        output,
        apiUrl: baseUrl,
    });
    input.write(
        `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`,
    );
    input.write(
        `${JSON.stringify({
            jsonrpc: '2.0',
            id: 21,
            method: 'tools/call',
            params: { name: 'list_profiles', arguments: { group: 'work' } },
        })}\n`,
    );
    input.end();
    await bridgeDone;

    const lines = stdoutText.trim().split('\n');
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.id, 21);
    assert.equal(parsed.result.structuredContent.count, 1);
    assert.equal(parsed.result.structuredContent.profiles[0].name, 'work-us');

    // Verify browser Origin header is still rejected on /mcp (403)
    const originCheck = await new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: '127.0.0.1',
                port,
                method: 'POST',
                path: '/mcp',
                headers: {
                    Host: `127.0.0.1:${port}`,
                    Origin: 'https://evil.example',
                    'Content-Type': 'application/json',
                },
            },
            (res) => resolve(res.statusCode),
        );
        req.on('error', reject);
        req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }));
    });
    assert.equal(originCheck, 403);
});

test('mcpStdioBridge handles URL validation, malformed JSON, 202 accepted, SSE payloads, and HTTP error synthesis', async () => {
    assert.throws(() => resolveMcpEndpointUrl('not-a-url'), /Invalid MIRAGE_API_URL/);
    assert.throws(() => resolveMcpEndpointUrl('ftp://127.0.0.1:18922'), /http or https/);
    assert.throws(() => resolveMcpEndpointUrl('http://example.com:18922'), /loopback/);
    assert.equal(
        resolveMcpEndpointUrl('http://127.0.0.1:18922/t/mr_live_abc123/'),
        'http://127.0.0.1:18922/t/mr_live_abc123/mcp',
    );

    const parseErr = await forwardJsonRpcOverHttp('{bad-json', {
        apiUrl: 'http://127.0.0.1:18922',
    });
    assert.equal(parseErr.status, 400);
    assert.equal(parseErr.response.error.code, -32700);

    const invalidReq = await forwardJsonRpcOverHttp(null, {
        apiUrl: 'http://127.0.0.1:18922',
    });
    assert.equal(invalidReq.status, 400);
    assert.equal(invalidReq.response.error.code, -32600);

    const badUrlErr = await forwardJsonRpcOverHttp(
        { jsonrpc: '2.0', id: 7, method: 'ping' },
        { apiUrl: 'http://remote.invalid:18922' },
    );
    assert.equal(badUrlErr.status, 0);
    assert.equal(badUrlErr.response.id, 7);

    const accepted202 = await forwardJsonRpcOverHttp(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        {
            apiUrl: 'http://127.0.0.1:18922',
            fetchImpl: async () => ({ status: 202, headers: new Headers(), text: async () => '' }),
        },
    );
    assert.equal(accepted202.status, 202);
    assert.equal(accepted202.accepted, true);

    const sseRes = await forwardJsonRpcOverHttp(
        { jsonrpc: '2.0', id: 8, method: 'tools/list' },
        {
            apiUrl: 'http://127.0.0.1:18922',
            token: 'mr_live_test_token_12345678901234567890',
            fetchImpl: async (_url, init) => {
                assert.equal(
                    init.headers.Authorization,
                    'Bearer mr_live_test_token_12345678901234567890',
                );
                return {
                    status: 200,
                    headers: new Headers({ 'content-type': 'text/event-stream' }),
                    text: async () =>
                        'event: message\ndata: {"jsonrpc":"2.0","id":8,"result":{"ok":true}}\n\n',
                };
            },
        },
    );
    assert.equal(sseRes.status, 200);
    assert.equal(sseRes.response.result.ok, true);

    const unauthErr = await forwardJsonRpcOverHttp(
        { jsonrpc: '2.0', id: 9, method: 'tools/list' },
        {
            apiUrl: 'http://127.0.0.1:18922',
            fetchImpl: async () => ({
                status: 401,
                headers: new Headers({ 'content-type': 'application/json' }),
                text: async () =>
                    JSON.stringify({
                        ok: false,
                        error: { code: 'UNAUTHORIZED', message: 'Missing token' },
                    }),
            }),
        },
    );
    assert.equal(unauthErr.status, 401);
    assert.equal(unauthErr.response.error.data.status, 401);
});

test('list_profiles supports exact name filter, unknown args return actionable details, and diagnostics surface recent sanitized issues', async (t) => {
    const baseBackend = createBackendFixture();
    const auditLogService = new AuditLogService();
    const backend = createAutomationBackend({
        environmentService: baseBackend.__fixture.environmentService,
        proxyService: baseBackend.__fixture.proxyService,
        auditLogService,
        appVersion: '0.18.2',
    });

    const server = new AutomationServer({
        backend,
        onAuditEvent: (event) => auditLogService.record(event),
    });
    const { port } = await server.start({ port: 0 });
    t.after(async () => {
        await server.stop();
    });

    const handler = createMcpHandler({
        backend,
        onAuditEvent: (event) => auditLogService.record(event),
    });

    // 1. list_profiles accepts `name` (case-insensitive exact match)
    const byName = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 101,
        method: 'tools/call',
        params: {
            name: 'list_profiles',
            arguments: { name: 'WORK-US' },
        },
    });
    assert.equal(byName.result.isError, false);
    assert.equal(byName.result.structuredContent.count, 1);
    assert.equal(byName.result.structuredContent.profiles[0].id, PROFILE_1);

    // 2. Truly unknown argument returns exact unknownKeys and allowedKeys in error message and details
    const unknownArg = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 102,
        method: 'tools/call',
        params: {
            name: 'list_profiles',
            arguments: { profileName: 'work-us' },
        },
    });
    assert.equal(unknownArg.result.isError, true);
    const errPayload = JSON.parse(unknownArg.result.content[0].text);
    assert.equal(errPayload.error.code, 'INVALID_INPUT');
    assert.match(errPayload.error.message, /profileName/);
    assert.match(errPayload.error.message, /Allowed arguments:.*name/);
    assert.deepEqual(errPayload.error.details.unknownKeys, ['profileName']);
    assert.equal(errPayload.error.details.allowedKeys.includes('name'), true);
    assert.deepEqual(
        unknownArg.result.structuredContent.error.details.unknownKeys,
        ['profileName'],
    );

    // 3. Unknown tool reports all available tool names
    const unknownTool = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 103,
        method: 'tools/call',
        params: {
            name: 'get_profile_logs',
            arguments: {},
        },
    });
    assert.equal(unknownTool.error.code, -32602);
    assert.match(unknownTool.error.message, /Available tools:.*list_profiles/);

    // 4. Record a proxy error and verify both mirage://diagnostics and list_profiles(name=...) surface it sanitized
    auditLogService.record({
        level: 'error',
        category: 'proxy',
        actor: 'system',
        action: 'proxy.exit.error',
        profileId: PROFILE_1,
        profileName: 'work-us',
        message: 'Proxy upstream failed for Bearer mr_live_secret_token_12345678901234567890',
        details: {
            token: 'mr_live_secret_token_12345678901234567890',
            reason: 'socks5 handshake timeout',
        },
    });

    const diagRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 104,
        method: 'resources/read',
        params: { uri: 'mirage://diagnostics' },
    });
    assert.equal(diagRes.result.contents[0].mimeType, 'application/json');
    const diagJson = JSON.parse(diagRes.result.contents[0].text);
    assert.ok(Array.isArray(diagJson.recentIssues));
    assert.ok(diagJson.recentIssues.length >= 2);
    assert.equal(JSON.stringify(diagJson).includes('mr_live_secret_token'), false);
    assert.ok(
        diagJson.recentIssues.some((issue) => issue.action === 'proxy.exit.error'),
    );

    // 5. list_profiles(name="work-us") includes profile-scoped diagnostics automatically
    const detailWithDiag = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 105,
        method: 'tools/call',
        params: {
            name: 'list_profiles',
            arguments: { name: 'work-us', view: 'detail' },
        },
    });
    const profileDiag = detailWithDiag.result.structuredContent.profiles[0].diagnostics;
    assert.ok(profileDiag);
    assert.ok(
        profileDiag.recentIssues.some((issue) => issue.action === 'proxy.exit.error'),
    );

    // 6. Symmetric REST GET /api/v1/diagnostics?name=work-us and GET /api/v1/profiles?name=work-us
    const restDiag = await fetch(
        `http://127.0.0.1:${port}/api/v1/diagnostics?name=work-us`,
    ).then((r) => r.json());
    assert.equal(restDiag.ok, true);
    assert.equal(restDiag.data.profileId, PROFILE_1);
    assert.ok(
        restDiag.data.recentIssues.some((issue) => issue.action === 'proxy.exit.error'),
    );

    const restProfiles = await fetch(
        `http://127.0.0.1:${port}/api/v1/profiles?name=work-us`,
    ).then((r) => r.json());
    assert.equal(restProfiles.ok, true);
    assert.equal(restProfiles.data.count, 1);
    assert.equal(restProfiles.data.profiles[0].id, PROFILE_1);

    // 7. Playbook stays neutral (no CAPTCHA workflow prescription) and points agents to diagnostics
    const playbookRes = await handler.handlePayload({
        jsonrpc: '2.0',
        id: 106,
        method: 'resources/read',
        params: { uri: 'mirage://playbook' },
    });
    const playbookText = playbookRes.result.contents[0].text;
    assert.match(playbookText, /mirage:\/\/diagnostics/);
    assert.equal(/captcha/i.test(playbookText), false);
});

test('Native MCP supports concurrent multi-profile page automation, humanized input, 409 lock/release, Camoufox guard, and Fail-Closed proxy isolation', async (t) => {
    async function createMockBrowser(label, initialUrl) {
        const commands = [];
        let currentUrl = initialUrl;
        let currentTitle = `${label} Home`;
        const targetId = `target-${label}`;
        const sessionId = `sid-${label}`;
        const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/devtools/browser/internal' });
        await new Promise((resolve) => wss.once('listening', resolve));
        const port = wss.address().port;

        wss.on('connection', (ws) => {
            ws.on('message', (raw) => {
                const msg = JSON.parse(raw.toString('utf8'));
                commands.push({ method: msg.method, params: msg.params, sessionId: msg.sessionId });
                if (msg.method === 'Target.getTargets') {
                    ws.send(JSON.stringify({
                        id: msg.id,
                        result: {
                            targetInfos: [
                                { targetId, type: 'page', title: currentTitle, url: currentUrl },
                            ],
                        },
                    }));
                    return;
                }
                if (msg.method === 'Target.attachToTarget') {
                    ws.send(JSON.stringify({ id: msg.id, result: { sessionId } }));
                    return;
                }
                if (msg.method === 'Page.enable') {
                    ws.send(JSON.stringify({ id: msg.id, sessionId: msg.sessionId, result: {} }));
                    return;
                }
                if (msg.method === 'Page.navigate') {
                    currentUrl = msg.params.url;
                    currentTitle = `${label} Navigated`;
                    setTimeout(() => {
                        ws.send(JSON.stringify({
                            method: 'Page.loadEventFired',
                            sessionId: msg.sessionId,
                            params: { timestamp: Date.now() },
                        }));
                    }, 15);
                    ws.send(JSON.stringify({ id: msg.id, sessionId: msg.sessionId, result: { frameId: 'f1' } }));
                    return;
                }
                if (msg.method === 'Runtime.evaluate') {
                    const expr = String(msg.params?.expression || '');
                    let value = null;
                    if (expr.includes('mirage.snapshot.refs')) {
                        if (expr.includes('scrollIntoView')) {
                            value = { ok: true, x: 120, y: 80, width: 80, height: 32, tag: 'button', disabled: false };
                        } else {
                            value = {
                                url: currentUrl,
                                title: currentTitle,
                                viewport: { width: 1280, height: 720 },
                                elementCount: 1,
                                truncated: false,
                                elements: [
                                    { ref: 'e1', tag: 'button', label: `${label} Submit`, x: 120, y: 80 },
                                ],
                                textPreview: `Hello from ${label}`,
                            };
                        }
                    } else if (expr.includes('location.href')) {
                        value = expr.includes('document.title')
                            ? { url: currentUrl, title: currentTitle }
                            : currentUrl;
                    } else if (expr.includes('window.innerWidth')) {
                        value = { w: 1280, h: 720 };
                    } else {
                        value = { label, url: currentUrl };
                    }
                    ws.send(JSON.stringify({
                        id: msg.id,
                        sessionId: msg.sessionId,
                        result: { result: { type: 'object', value } },
                    }));
                    return;
                }
                if (msg.method === 'Page.captureScreenshot') {
                    const pngBase64 = Buffer.from(`png-${label}`).toString('base64');
                    ws.send(JSON.stringify({
                        id: msg.id,
                        sessionId: msg.sessionId,
                        result: { data: pngBase64 },
                    }));
                    return;
                }
                ws.send(JSON.stringify({ id: msg.id, sessionId: msg.sessionId, result: {} }));
            });
        });

        return {
            port,
            wsEndpoint: `ws://127.0.0.1:${port}/devtools/browser/internal`,
            commands,
            close: () => new Promise((resolve) => wss.close(resolve)),
        };
    }

    const browserA = await createMockBrowser('alpha', 'https://alpha.example.com/');
    const browserB = await createMockBrowser('beta', 'https://beta.example.com/');
    const proxyA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const proxyB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const profileCamou = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const proxyStates = new Map([
        [proxyA, { id: proxyA, name: 'proxy-a', type: 'socks5', status: 'running' }],
        [proxyB, { id: proxyB, name: 'proxy-b', type: 'socks5', status: 'running' }],
    ]);
    const proxyListeners = new Set();

    const profiles = new Map([
        [PROFILE_1, { id: PROFILE_1, name: 'alpha', groupName: 'g', proxyId: proxyA, browserEngine: 'fingerprint-chromium', isRunning: false }],
        [PROFILE_2, { id: PROFILE_2, name: 'beta', groupName: 'g', proxyId: proxyB, browserEngine: 'fingerprint-chromium', isRunning: false }],
        [profileCamou, { id: profileCamou, name: 'fox', groupName: 'g', browserEngine: 'camoufox', isRunning: true }],
    ]);
    const connByProfile = new Map([
        [PROFILE_1, { debugPort: browserA.port, wsEndpoint: browserA.wsEndpoint }],
        [PROFILE_2, { debugPort: browserB.port, wsEndpoint: browserB.wsEndpoint }],
    ]);

    const environmentService = {
        getAllEnvironments: async () => Array.from(profiles.values()).map((p) => structuredClone(p)),
        getActiveEnvironment: async (id) => (profiles.has(id) ? structuredClone(profiles.get(id)) : null),
        launchEnvironmentForAutomation: async (id) => {
            const p = profiles.get(id);
            p.isRunning = true;
            return connByProfile.get(id);
        },
        closeEnvironment: async (id) => {
            const p = profiles.get(id);
            p.isRunning = false;
            return true;
        },
        getAutomationConnectionInfo: async (id) => (profiles.get(id)?.isRunning ? connByProfile.get(id) : null),
    };
    const proxyService = {
        list: () => Array.from(proxyStates.values()),
        isRunning: (id) => proxyStates.get(id)?.status === 'running',
        subscribe: (fn) => {
            proxyListeners.add(fn);
            return () => proxyListeners.delete(fn);
        },
    };
    const backend = createAutomationBackend({ environmentService, proxyService });
    const server = new AutomationServer({
        backend,
        cdpGuardOptions: {
            humanizeInput: true,
            mcpPageIdleTimeoutMs: 250,
            randInt: () => 5,
        },
    });
    const { port } = await server.start({ port: 0 });
    t.after(async () => {
        await server.stop();
        await browserA.close();
        await browserB.close();
    });

    const callTool = async (id, name, args) => {
        const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                method: 'tools/call',
                params: { name, arguments: args },
            }),
        });
        return res.json();
    };

    // 1. Batch start both profiles in one call
    const batchRes = await callTool(1, 'batch_profiles', {
        action: 'start',
        profiles: ['alpha', 'beta'],
        concurrency: 2,
    });
    assert.equal(batchRes.result.isError, false);
    assert.equal(batchRes.result.structuredContent.succeeded, 2);
    assert.equal(batchRes.result.structuredContent.failed, 0);

    // 2. Concurrent page_navigate across alpha and beta via single MCP endpoint
    const [navA, navB] = await Promise.all([
        callTool(2, 'page_navigate', { name: 'alpha', url: 'https://alpha.example.com/app' }),
        callTool(3, 'page_navigate', { name: 'beta', url: 'https://beta.example.com/app' }),
    ]);
    assert.equal(navA.result.isError, false);
    assert.equal(navB.result.isError, false);
    assert.equal(navA.result.structuredContent.url, 'https://alpha.example.com/app');
    assert.equal(navB.result.structuredContent.url, 'https://beta.example.com/app');

    // 3. Concurrent snapshot, click, type, scroll, screenshot, and eval
    const [snapA, snapB] = await Promise.all([
        callTool(4, 'page_snapshot', { name: 'alpha' }),
        callTool(5, 'page_snapshot', { name: 'beta' }),
    ]);
    assert.match(snapA.result.content[0].text, /alpha Submit/);
    assert.match(snapB.result.content[0].text, /beta Submit/);

    const [clickA, typeB] = await Promise.all([
        callTool(6, 'page_click', { name: 'alpha', ref: 'e1' }),
        callTool(7, 'page_type', { name: 'beta', ref: 'e1', text: 'hi' }),
    ]);
    assert.equal(clickA.result.isError, false);
    assert.equal(typeB.result.isError, false);
    assert.ok(browserA.commands.some((c) => c.method === 'Input.dispatchMouseEvent' && c.params?.type === 'mousePressed'));
    assert.ok(browserB.commands.some((c) => c.method === 'Input.dispatchKeyEvent'));

    const [scrollA, shotB, evalA] = await Promise.all([
        callTool(8, 'page_scroll', { name: 'alpha', direction: 'down', amount: 400 }),
        callTool(9, 'page_screenshot', { name: 'beta', format: 'png' }),
        callTool(10, 'page_eval', { name: 'alpha', expression: '({ ok: true })' }),
    ]);
    assert.equal(scrollA.result.isError, false);
    assert.equal(shotB.result.content[0].type, 'image');
    assert.equal(shotB.result.content[0].mimeType, 'image/png');
    assert.equal(Buffer.from(shotB.result.content[0].data, 'base64').toString('utf8'), 'png-beta');
    assert.equal(evalA.result.structuredContent.value.label, 'alpha');

    // 4. External CDP client receives 409 PROFILE_BUSY while MCP pool holds alpha
    const busyStatus = await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/browser/${PROFILE_1}`);
        ws.once('unexpected-response', (_req, res) => {
            res.resume();
            resolve(res.statusCode);
        });
        ws.once('open', () => {
            ws.close();
            resolve(200);
        });
        ws.once('error', () => resolve(0));
    });
    assert.equal(busyStatus, 409);

    // 5. Explicit release unlocks alpha for external CDP immediately
    const relA = await callTool(11, 'page_tabs', { name: 'alpha', action: 'release' });
    assert.equal(relA.result.structuredContent.released, true);
    const unlockedStatus = await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/browser/${PROFILE_1}`);
        ws.once('open', () => {
            ws.close();
            resolve(200);
        });
        ws.once('unexpected-response', (_req, res) => {
            res.resume();
            resolve(res.statusCode);
        });
    });
    assert.equal(unlockedStatus, 200);

    // 6. Auto-idle timeout releases beta cleanly (mcpPageIdleTimeoutMs = 250ms)
    await new Promise((r) => setTimeout(r, 380));
    assert.equal(server.mcpPageSessionPool.getActivePoolSize(), 0);

    // 7. Camoufox profile returns ENGINE_NOT_SUPPORTED
    const foxRes = await callTool(12, 'page_snapshot', { name: 'fox' });
    assert.equal(foxRes.result.isError, true);
    assert.equal(foxRes.result.structuredContent.error.code, 'ENGINE_NOT_SUPPORTED');

    // 8. Fail-Closed proxy drop disconnects alpha while beta remains active
    await Promise.all([
        callTool(13, 'page_snapshot', { name: 'alpha' }),
        callTool(14, 'page_snapshot', { name: 'beta' }),
    ]);
    assert.equal(server.mcpPageSessionPool.getActivePoolSize(), 2);
    proxyStates.set(proxyA, { id: proxyA, name: 'proxy-a', type: 'socks5', status: 'stopped' });
    for (const fn of proxyListeners) fn({ kind: 'state' });
    await new Promise((r) => setTimeout(r, 80));
    const betaStillAlive = await callTool(15, 'page_eval', { name: 'beta', expression: '({ ok: true })' });
    assert.equal(betaStillAlive.result.isError, false);
    const alphaBlocked = await callTool(16, 'page_eval', { name: 'alpha', expression: '({ ok: true })' });
    assert.equal(alphaBlocked.result.isError, true);
    assert.equal(alphaBlocked.result.structuredContent.error.code, 'PROXY_NOT_RUNNING');
});

test('Built-in MCP enforces strict single-Agent per-profile ownership via Mcp-Session-Id, DELETE /mcp, and explicit agentId', async (t) => {
    async function createMockBrowser(label) {
        const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/devtools/browser/internal' });
        await new Promise((resolve) => wss.once('listening', resolve));
        const port = wss.address().port;
        wss.on('connection', (ws) => {
            ws.on('message', (raw) => {
                const msg = JSON.parse(raw.toString('utf8'));
                if (msg.method === 'Target.getTargets') {
                    ws.send(JSON.stringify({
                        id: msg.id,
                        result: { targetInfos: [{ targetId: `t-${label}`, type: 'page', title: label, url: `https://${label}.example.com/` }] },
                    }));
                    return;
                }
                if (msg.method === 'Target.attachToTarget') {
                    ws.send(JSON.stringify({ id: msg.id, result: { sessionId: `s-${label}` } }));
                    return;
                }
                if (msg.method === 'Runtime.evaluate') {
                    ws.send(JSON.stringify({
                        id: msg.id,
                        sessionId: msg.sessionId,
                        result: { result: { type: 'object', value: { url: `https://${label}.example.com/`, title: label, viewport: { width: 1280, height: 720 }, elementCount: 0, truncated: false, elements: [], textPreview: label } } },
                    }));
                    return;
                }
                ws.send(JSON.stringify({ id: msg.id, sessionId: msg.sessionId, result: {} }));
            });
        });
        return { port, wsEndpoint: `ws://127.0.0.1:${port}/devtools/browser/internal`, close: () => new Promise((r) => wss.close(r)) };
    }

    const bA = await createMockBrowser('alpha');
    const bB = await createMockBrowser('beta');
    const profiles = new Map([
        [PROFILE_1, { id: PROFILE_1, name: 'alpha', groupName: 'g', browserEngine: 'fingerprint-chromium', isRunning: true }],
        [PROFILE_2, { id: PROFILE_2, name: 'beta', groupName: 'g', browserEngine: 'fingerprint-chromium', isRunning: true }],
    ]);
    const conns = new Map([
        [PROFILE_1, { debugPort: bA.port, wsEndpoint: bA.wsEndpoint }],
        [PROFILE_2, { debugPort: bB.port, wsEndpoint: bB.wsEndpoint }],
    ]);
    const backend = createAutomationBackend({
        environmentService: {
            getAllEnvironments: async () => Array.from(profiles.values()).map((p) => structuredClone(p)),
            getActiveEnvironment: async (id) => (profiles.has(id) ? structuredClone(profiles.get(id)) : null),
            getAutomationConnectionInfo: async (id) => conns.get(id) || null,
        },
        proxyService: { list: () => [], isRunning: () => true, subscribe: () => () => {} },
    });
    const server = new AutomationServer({ backend });
    const { port } = await server.start({ port: 0 });
    t.after(async () => {
        await server.stop();
        await bA.close();
        await bB.close();
    });

    const postMcp = async (body, sessionId = '') => {
        const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
            },
            body: JSON.stringify(body),
        });
        return {
            sessionId: res.headers.get('mcp-session-id') || '',
            json: await res.json(),
        };
    };

    const initA = await postMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    const initB = await postMcp({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} });
    assert.ok(initA.sessionId);
    assert.ok(initB.sessionId);
    assert.notEqual(initA.sessionId, initB.sessionId);

    // Agent A locks alpha
    const snapA = await postMcp({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'page_snapshot', arguments: { name: 'alpha' } },
    }, initA.sessionId);
    assert.equal(snapA.json.result.isError, false);
    assert.equal(server.mcpPageSessionPool.getProfileOwner(PROFILE_1), initA.sessionId);

    // Agent B is blocked on alpha (snapshot, click, and release without force)
    const blockedSnap = await postMcp({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'page_snapshot', arguments: { name: 'alpha' } },
    }, initB.sessionId);
    assert.equal(blockedSnap.json.result.isError, true);
    assert.equal(blockedSnap.json.result.structuredContent.error.code, 'PROFILE_BUSY');
    assert.equal(blockedSnap.json.result.structuredContent.error.details.occupiedBy, initA.sessionId);

    const blockedRelease = await postMcp({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'page_tabs', arguments: { name: 'alpha', action: 'release' } },
    }, initB.sessionId);
    assert.equal(blockedRelease.json.result.isError, true);
    assert.equal(blockedRelease.json.result.structuredContent.error.code, 'PROFILE_BUSY');

    // Agent B operates beta concurrently without conflict
    const betaOk = await postMcp({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'page_snapshot', arguments: { name: 'beta' } },
    }, initB.sessionId);
    assert.equal(betaOk.json.result.isError, false);

    // DELETE /mcp with Agent A's Mcp-Session-Id immediately releases alpha
    const delRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'DELETE',
        headers: { 'Mcp-Session-Id': initA.sessionId },
    });
    assert.equal(delRes.status, 204);
    assert.equal(server.mcpPageSessionPool.getProfileOwner(PROFILE_1), null);

    // Now Agent B acquires alpha
    const acquiredByB = await postMcp({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'page_snapshot', arguments: { name: 'alpha' } },
    }, initB.sessionId);
    assert.equal(acquiredByB.json.result.isError, false);
    assert.equal(server.mcpPageSessionPool.getProfileOwner(PROFILE_1), initB.sessionId);

    // Force-release alpha, then verify explicit agentId isolation without Mcp-Session-Id
    await postMcp({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'page_tabs', arguments: { name: 'alpha', action: 'release', force: true } },
    }, initA.sessionId);

    const w1 = await postMcp({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'page_snapshot', arguments: { name: 'alpha', agentId: 'worker-1' } },
    });
    assert.equal(w1.json.result.isError, false);

    const w2 = await postMcp({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'page_snapshot', arguments: { name: 'alpha', agentId: 'worker-2' } },
    });
    assert.equal(w2.json.result.isError, true);
    assert.equal(w2.json.result.structuredContent.error.code, 'PROFILE_BUSY');
    assert.equal(w2.json.result.structuredContent.error.details.occupiedBy, 'worker-1');
});
