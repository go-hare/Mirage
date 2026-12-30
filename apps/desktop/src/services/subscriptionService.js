import { randomUUID } from 'node:crypto';
import {
    classifySubscriptionInput,
    parseSubscriptionNodes,
    redactSubscriptionUrl,
    validateSubscriptionName,
} from '../domain/subscriptionParser.js';
import { fetchSubscriptionText } from '../drivers/subscriptionFetcher.js';

/**
 * Proxy Subscription Application Service (Layer 2).
 * Manages remote and inline proxy subscriptions stored encrypted in
 * `SubscriptionRepository` and syncs nodes into `ProxyService` using each
 * node's stable `subscriptionNodeName` so bound environments keep their `proxyId`.
 */
export class SubscriptionService {
    /**
     * @param {{
     *   repository: any,
     *   proxyService: any,
     *   fetcher?: typeof fetchSubscriptionText,
     *   getGlobalProxyAddress?: () => string,
     *   resolveSystemProxy?: (url: string) => Promise<string>,
     *   getBoundProxyIds?: () => Promise<Set<string>>,
     *   now?: () => string,
     * }} options
     */
    constructor({
        repository,
        proxyService,
        fetcher = fetchSubscriptionText,
        getGlobalProxyAddress = () => '',
        resolveSystemProxy = async () => '',
        getBoundProxyIds = async () => new Set(),
        now = () => new Date().toISOString(),
    }) {
        this.repository = repository;
        this.proxyService = proxyService;
        this.fetcher = fetcher;
        this.getGlobalProxyAddress = getGlobalProxyAddress;
        this.resolveSystemProxy = resolveSystemProxy;
        this.getBoundProxyIds = getBoundProxyIds;
        this.now = now;
    }

    summary(record, liveProxies = null) {
        const proxies = liveProxies || this.proxyService.list();
        const nodes = proxies.filter(
            (proxy) => proxy.subscriptionId === record.id,
        );
        const protocolCounts = {};
        for (const node of nodes) {
            const proto = String(node.protocol || 'sing-box').toLowerCase();
            protocolCounts[proto] = (protocolCounts[proto] || 0) + 1;
        }
        return {
            id: record.id,
            name: record.name,
            kind: record.kind === 'inline' ? 'inline' : 'remote',
            redactedUrl: record.redactedUrl || '',
            createdAt: record.createdAt || '',
            updatedAt: record.updatedAt || null,
            lastError: record.lastError || '',
            skippedCount: Number(record.skippedCount) || 0,
            nodeCount: nodes.length,
            protocolCounts,
        };
    }

    list() {
        const liveProxies = this.proxyService.list();
        return this.repository
            .getRecords()
            .map((record) => this.summary(record, liveProxies));
    }

    async resolveProxyAddress(useGlobalProxy, targetUrl) {
        if (!useGlobalProxy) return '';
        try {
            const configured = String(this.getGlobalProxyAddress() || '').trim();
            if (configured) return configured;
        } catch {
            // fall through to system proxy resolution
        }
        try {
            return String((await this.resolveSystemProxy(targetUrl)) || '').trim();
        } catch {
            return '';
        }
    }

    async add({ name, input, kind = 'auto', useGlobalProxy = true } = {}) {
        const validName = validateSubscriptionName(name);
        const classified = classifySubscriptionInput(input, kind);

        let rawText;
        let payload;
        let redactedUrl = '';
        if (classified.kind === 'remote') {
            const proxyAddress = await this.resolveProxyAddress(
                useGlobalProxy,
                classified.url,
            );
            const fetched = await this.fetcher(classified.url, {
                proxyAddress,
                useProxy: Boolean(useGlobalProxy),
            });
            rawText = fetched.text;
            payload = { url: classified.url };
            redactedUrl = redactSubscriptionUrl(classified.url);
        } else {
            rawText = classified.text;
            payload = { inlineText: classified.text };
        }

        const parsed = parseSubscriptionNodes(rawText, {
            fallbackPrefix: validName,
        });
        const encryptedPayload = this.repository.encryptPayload(payload);
        const id = randomUUID();
        const boundIds = await this.getBoundProxyIds();

        const syncResult = await this.proxyService.syncSubscriptionNodes(
            id,
            parsed.nodes,
            { isBound: (proxyId) => boundIds.has(proxyId) },
        );

        const timestamp = this.now();
        const record = {
            id,
            name: validName,
            kind: classified.kind,
            redactedUrl,
            payload: encryptedPayload,
            createdAt: timestamp,
            updatedAt: timestamp,
            lastError: '',
            skippedCount: parsed.skippedCount + syncResult.failedCount,
            protocolCounts: syncResult.protocolCounts,
            nodeCount: syncResult.totalNodes,
        };
        this.repository.saveRecord(record, false);
        return {
            subscription: this.summary(record),
            syncResult,
        };
    }

    async refresh(id, { useGlobalProxy = true } = {}) {
        const record = this.repository.find(id);
        const decoded = this.repository.decodePayload(record);

        let rawText;
        try {
            if (record.kind === 'remote') {
                const proxyAddress = await this.resolveProxyAddress(
                    useGlobalProxy,
                    decoded.url,
                );
                const fetched = await this.fetcher(decoded.url, {
                    proxyAddress,
                    useProxy: Boolean(useGlobalProxy),
                });
                rawText = fetched.text;
            } else {
                rawText = decoded.inlineText || '';
            }

            const parsed = parseSubscriptionNodes(rawText, {
                fallbackPrefix: record.name,
            });
            const boundIds = await this.getBoundProxyIds();
            const syncResult = await this.proxyService.syncSubscriptionNodes(
                record.id,
                parsed.nodes,
                { isBound: (proxyId) => boundIds.has(proxyId) },
            );

            const nextRecord = {
                ...record,
                updatedAt: this.now(),
                lastError: '',
                skippedCount: parsed.skippedCount + syncResult.failedCount,
                protocolCounts: syncResult.protocolCounts,
                nodeCount: syncResult.totalNodes,
            };
            this.repository.saveRecord(nextRecord, true);
            return {
                subscription: this.summary(nextRecord),
                syncResult,
            };
        } catch (error) {
            const safeMessage =
                error instanceof Error ? error.message : '订阅刷新失败';
            this.repository.saveRecord(
                {
                    ...record,
                    lastError: safeMessage,
                },
                true,
            );
            throw error;
        }
    }

    async update(id, { name, input, useGlobalProxy = true } = {}) {
        const record = this.repository.find(id);
        const nextName =
            name !== undefined ? validateSubscriptionName(name) : record.name;

        if (input === undefined || !String(input).trim()) {
            const nextRecord = { ...record, name: nextName };
            this.repository.saveRecord(nextRecord, true);
            return {
                subscription: this.summary(nextRecord),
                syncResult: null,
            };
        }

        const classified = classifySubscriptionInput(input, 'auto');
        let rawText;
        let payload;
        let redactedUrl = '';
        if (classified.kind === 'remote') {
            const proxyAddress = await this.resolveProxyAddress(
                useGlobalProxy,
                classified.url,
            );
            const fetched = await this.fetcher(classified.url, {
                proxyAddress,
                useProxy: Boolean(useGlobalProxy),
            });
            rawText = fetched.text;
            payload = { url: classified.url };
            redactedUrl = redactSubscriptionUrl(classified.url);
        } else {
            rawText = classified.text;
            payload = { inlineText: classified.text };
        }

        const parsed = parseSubscriptionNodes(rawText, {
            fallbackPrefix: nextName,
        });
        const encryptedPayload = this.repository.encryptPayload(payload);
        const boundIds = await this.getBoundProxyIds();
        const syncResult = await this.proxyService.syncSubscriptionNodes(
            record.id,
            parsed.nodes,
            { isBound: (proxyId) => boundIds.has(proxyId) },
        );

        const nextRecord = {
            ...record,
            name: nextName,
            kind: classified.kind,
            redactedUrl,
            payload: encryptedPayload,
            updatedAt: this.now(),
            lastError: '',
            skippedCount: parsed.skippedCount + syncResult.failedCount,
            protocolCounts: syncResult.protocolCounts,
            nodeCount: syncResult.totalNodes,
        };
        this.repository.saveRecord(nextRecord, true);
        return {
            subscription: this.summary(nextRecord),
            syncResult,
        };
    }

    async remove(id) {
        this.repository.find(id);
        const boundIds = await this.getBoundProxyIds();
        await this.proxyService.removeSubscriptionNodes(id, {
            isBound: (proxyId) => boundIds.has(proxyId),
        });
        this.repository.removeRecord(id);
    }
}
