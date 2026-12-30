import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import {
    classifySubscriptionInput,
    decodeSubscriptionPayloadText,
    parseSubscriptionNodes,
    redactSubscriptionUrl,
} from '../apps/desktop/src/domain/subscriptionParser.js';
import { SubscriptionRepository } from '../apps/desktop/src/repositories/subscriptionRepository.js';
import { ProxyRepository } from '../apps/desktop/src/repositories/proxyRepository.js';
import { ProxyService } from '../apps/desktop/src/services/proxyService.js';
import { SubscriptionService } from '../apps/desktop/src/services/subscriptionService.js';
import {
    FALLBACK_SUBSCRIPTION_USER_AGENT,
    fetchSubscriptionText,
    parseChromiumProxyResolution,
} from '../apps/desktop/src/drivers/subscriptionFetcher.js';

function createMemoryStore(initial = {}) {
    const data = new Map(Object.entries(initial));
    return {
        path: '/virtual/store.json',
        get(key, fallback) {
            return data.has(key) ? data.get(key) : fallback;
        },
        set(key, value) {
            data.set(key, value);
        },
    };
}

function createFakeSafeStorage() {
    return {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptString: (str) =>
            Buffer.from(`ENC:${Buffer.from(str, 'utf8').toString('base64')}`),
        decryptString: (buf) => {
            const raw = buf.toString('utf8');
            if (!raw.startsWith('ENC:')) throw new Error('bad cipher');
            return Buffer.from(raw.slice(4), 'base64').toString('utf8');
        },
    };
}

function createFakeCore() {
    return {
        getInfo: () => ({ available: true, version: '1.14.4', binaryPath: '' }),
        check: async () => undefined,
        start: async () => ({ stop: async () => undefined }),
    };
}

test('classifySubscriptionInput distinguishes remote URLs and inline node payloads', () => {
    const remote = classifySubscriptionInput(
        'https://sub.example.com/api/v1/client/subscribe?token=secret123',
    );
    assert.equal(remote.kind, 'remote');

    const vless = classifySubscriptionInput(
        'vless://11111111-1111-4111-8111-111111111111@203.0.113.10:443?security=tls#US-01',
    );
    assert.equal(vless.kind, 'inline');

    const httpProxy = classifySubscriptionInput(
        'http://user:pass@203.0.113.20:8080',
    );
    assert.equal(httpProxy.kind, 'inline');

    const bareHttpProxy = classifySubscriptionInput('http://203.0.113.20:8080');
    assert.equal(bareHttpProxy.kind, 'inline');

    const multi = classifySubscriptionInput(
        'socks5://203.0.113.1:1080#A\nsocks5://203.0.113.2:1080#B',
    );
    assert.equal(multi.kind, 'inline');
});

test('redactSubscriptionUrl masks query tokens and long path segments', () => {
    const redacted = redactSubscriptionUrl(
        'https://sub.example.com/s/abcdef1234567890abcdef1234567890?token=topsecret&flag=clash',
    );
    assert.equal(redacted, 'https://sub.example.com/s/***?***');
    assert.ok(!redacted.includes('topsecret'));
    assert.ok(!redacted.includes('abcdef1234567890'));

    const shortMixedToken = redactSubscriptionUrl(
        'https://sub.example.com/link/a1B2c3D4e5F6g7H8?flag=1',
    );
    assert.equal(shortMixedToken, 'https://sub.example.com/link/***?***');
    assert.ok(!shortMixedToken.includes('a1B2c3D4e5F6g7H8'));
});

test('parseChromiumProxyResolution parses Chromium PAC proxy strings', () => {
    assert.equal(parseChromiumProxyResolution('DIRECT'), '');
    assert.equal(parseChromiumProxyResolution(''), '');
    assert.equal(
        parseChromiumProxyResolution('PROXY 127.0.0.1:12000; DIRECT'),
        'http://127.0.0.1:12000',
    );
    assert.equal(
        parseChromiumProxyResolution('HTTPS proxy.example.com:8443; DIRECT'),
        'https://proxy.example.com:8443',
    );
    assert.equal(
        parseChromiumProxyResolution('SOCKS5 127.0.0.1:1080; DIRECT'),
        'socks5://127.0.0.1:1080',
    );
    assert.equal(
        parseChromiumProxyResolution('SOCKS 127.0.0.1:1081; DIRECT'),
        'socks5://127.0.0.1:1081',
    );
});

test('SubscriptionService falls back to system proxy when globalProxy is empty and respects opt-out', async () => {
    const secretStorage = createFakeSafeStorage();
    const proxyRepo = new ProxyRepository({
        store: createMemoryStore(),
        secretStorage,
    });
    const subRepo = new SubscriptionRepository({
        store: createMemoryStore(),
        secretStorage,
    });
    const proxyService = new ProxyService({
        repository: proxyRepo,
        core: createFakeCore(),
    });

    const payload = Buffer.from('socks5://203.0.113.1:1080#Node-1', 'utf8').toString('base64');
    const proxyUsed = [];
    let globalProxy = '';
    const subService = new SubscriptionService({
        repository: subRepo,
        proxyService,
        fetcher: async (_url, opts) => {
            proxyUsed.push(opts.proxyAddress);
            return { text: payload, statusCode: 200, contentType: 'text/plain' };
        },
        getGlobalProxyAddress: () => globalProxy,
        resolveSystemProxy: async () => 'http://127.0.0.1:12000',
    });

    await subService.add({
        name: 'System Proxy Sub',
        input: 'https://sub.example.com/feed?t=1',
        useGlobalProxy: true,
    });
    assert.equal(proxyUsed[0], 'http://127.0.0.1:12000');

    globalProxy = 'http://127.0.0.1:7890';
    await subService.add({
        name: 'Global Proxy Sub',
        input: 'https://sub.example.com/feed?t=2',
        useGlobalProxy: true,
    });
    assert.equal(proxyUsed[1], 'http://127.0.0.1:7890');

    await subService.add({
        name: 'Direct Sub',
        input: 'https://sub.example.com/feed?t=3',
        useGlobalProxy: false,
    });
    assert.equal(proxyUsed[2], '');
});

test('fetchSubscriptionText decompresses gzip payloads and retries HTTP 403 with fallback UA', async () => {
    const seenUserAgents = [];
    const expectedBody = 'socks5://203.0.113.10:1080#Gzip-Node';
    const gzipped = zlib.gzipSync(Buffer.from(expectedBody, 'utf8'));

    const server = http.createServer((req, res) => {
        const ua = String(req.headers['user-agent'] || '');
        seenUserAgents.push(ua);
        if (ua !== FALLBACK_SUBSCRIPTION_USER_AGENT) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('blocked');
            return;
        }
        res.writeHead(200, {
            'Content-Type': 'text/plain',
            'Content-Encoding': 'gzip',
        });
        res.end(gzipped);
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    try {
        const result = await fetchSubscriptionText(
            `http://127.0.0.1:${addr.port}/sub`,
            { proxyAddress: '', timeoutMs: 5000 },
        );
        assert.equal(result.statusCode, 200);
        assert.equal(result.text, expectedBody);
        assert.equal(seenUserAgents.length, 2);
        assert.equal(seenUserAgents[1], FALLBACK_SUBSCRIPTION_USER_AGENT);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});

test('decodeSubscriptionPayloadText decodes Base64 node lists and deduplicates names', () => {
    const rawList = [
        'socks5://203.0.113.10:1080#HK-01',
        'socks5://203.0.113.11:1080#HK-01',
        'vless://11111111-1111-4111-8111-111111111111@203.0.113.12:443?security=tls&type=tcp#US-01',
        'invalid-line-that-should-skip',
    ].join('\n');
    const encoded = Buffer.from(rawList, 'utf8').toString('base64');

    const decoded = decodeSubscriptionPayloadText(encoded);
    assert.ok(decoded.includes('socks5://203.0.113.10:1080#HK-01'));

    const parsed = parseSubscriptionNodes(encoded, { fallbackPrefix: 'Sub' });
    assert.equal(parsed.nodes.length, 3);
    assert.equal(parsed.skippedCount, 1);
    assert.deepEqual(
        parsed.nodes.map((n) => n.name),
        ['HK-01', 'HK-01 (2)', 'US-01'],
    );
    assert.equal(parsed.protocolCounts.socks5, 2);
    assert.equal(parsed.protocolCounts.vless, 1);
});

test('SubscriptionService add, refresh (preserving IDs, running, missing), and remove lifecycle', async () => {
    const secretStorage = createFakeSafeStorage();
    const proxyRepo = new ProxyRepository({
        store: createMemoryStore(),
        secretStorage,
    });
    const subRepo = new SubscriptionRepository({
        store: createMemoryStore(),
        secretStorage,
    });
    const proxyService = new ProxyService({
        repository: proxyRepo,
        core: createFakeCore(),
    });

    let remotePayload = [
        'socks5://203.0.113.1:1080#Node-A',
        'socks5://203.0.113.2:1080#Node-B',
        'socks5://203.0.113.3:1080#Node-C',
    ].join('\n');
    const fetcherCalls = [];
    const boundIds = new Set();

    const subService = new SubscriptionService({
        repository: subRepo,
        proxyService,
        fetcher: async (url, opts) => {
            fetcherCalls.push({ url, proxyAddress: opts.proxyAddress });
            return { text: Buffer.from(remotePayload, 'utf8').toString('base64'), statusCode: 200, contentType: 'text/plain' };
        },
        getGlobalProxyAddress: () => 'http://127.0.0.1:7890',
        getBoundProxyIds: async () => new Set(boundIds),
        now: () => '2026-12-29T04:00:00.000Z',
    });

    const added = await subService.add({
        name: 'Test Airport',
        input: 'https://sub.example.com/feed?token=secret',
    });
    assert.equal(fetcherCalls.length, 1);
    assert.equal(fetcherCalls[0].proxyAddress, 'http://127.0.0.1:7890');
    assert.equal(added.subscription.nodeCount, 3);
    assert.ok(!added.subscription.redactedUrl.includes('secret'));

    const allAfterAdd = proxyService
        .list()
        .filter((p) => p.subscriptionId === added.subscription.id);
    assert.equal(allAfterAdd.length, 3);
    const nodeA = allAfterAdd.find((p) => p.name === 'Node-A');
    const nodeB = allAfterAdd.find((p) => p.name === 'Node-B');
    const nodeC = allAfterAdd.find((p) => p.name === 'Node-C');
    assert.ok(nodeA && nodeB && nodeC);

    // Bind Node-B, mark Node-A as running
    boundIds.add(nodeB.id);
    proxyService.runtimes.set(nodeA.id, {
        handle: { stop: async () => undefined },
        localAddress: 'http://127.0.0.1:18080',
        exitInfo: { status: 'idle' },
    });

    // Update remote payload: Node-A changes port (should skip running), Node-B removed (should mark missing),
    // Node-C removed (unbound, should delete), Node-D added
    remotePayload = [
        'socks5://203.0.113.1:2080#Node-A',
        'socks5://203.0.113.4:1080#Node-D',
    ].join('\n');

    const refreshed = await subService.refresh(added.subscription.id);
    assert.equal(refreshed.syncResult.addedCount, 1);
    assert.equal(refreshed.syncResult.skippedRunningCount, 1);
    assert.equal(refreshed.syncResult.markedMissingCount, 1);
    assert.equal(refreshed.syncResult.removedCount, 1);

    const allAfterRefresh = proxyService
        .list()
        .filter((p) => p.subscriptionId === added.subscription.id);
    assert.equal(
        allAfterRefresh.find((p) => p.id === nodeA.id)?.port,
        1080,
        'Running node must not be overwritten',
    );
    assert.equal(
        allAfterRefresh.find((p) => p.id === nodeB.id)?.subscriptionNodeMissing,
        true,
        'Bound missing node must be retained and flagged',
    );
    assert.equal(
        allAfterRefresh.find((p) => p.id === nodeC.id),
        undefined,
        'Unbound missing node must be removed',
    );
    assert.ok(allAfterRefresh.some((p) => p.name === 'Node-D'));

    // Removing while Node-A is running or Node-B is bound must fail with PROXY_IN_USE
    await assert.rejects(
        () => subService.remove(added.subscription.id),
        (err) => err?.code === 'PROXY_IN_USE',
    );

    proxyService.runtimes.delete(nodeA.id);
    boundIds.clear();
    await subService.remove(added.subscription.id);
    assert.equal(subService.list().length, 0);
    assert.equal(
        proxyService.list().filter((p) => p.subscriptionId === added.subscription.id)
            .length,
        0,
    );
});
