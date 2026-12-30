import { net, session } from 'electron';
import { parseGitHubProxyUrl } from '../drivers/githubProxyTransport.js';
import {
    DEFAULT_SUBSCRIPTION_USER_AGENT,
    FALLBACK_SUBSCRIPTION_USER_AGENT,
    fetchSubscriptionText,
} from '../drivers/subscriptionFetcher.js';

const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const SUBSCRIPTION_SESSION_PARTITION = 'mirage-sub-fetch';

export interface ElectronSubscriptionFetchOptions {
    proxyAddress?: string;
    useProxy?: boolean;
    timeoutMs?: number;
    maxBytes?: number;
    userAgent?: string;
}

export interface SubscriptionFetchResult {
    text: string;
    statusCode: number;
    contentType: string;
}

function validateHttpUrl(urlStr: string): URL {
    let parsed: URL;
    try {
        parsed = new URL(String(urlStr || '').trim());
    } catch {
        throw new Error('订阅链接格式无效');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('订阅链接仅支持 HTTP 或 HTTPS 协议');
    }
    if (!parsed.hostname) {
        throw new Error('订阅链接缺少主机名');
    }
    return parsed;
}

function formatSafeChromiumError(hostname: string, err: unknown): Error {
    const rawMsg =
        err instanceof Error && typeof err.message === 'string'
            ? err.message
            : '';
    if (err instanceof Error && err.name === 'TimeoutError') {
        return new Error(`订阅请求超时：${hostname}`);
    }
    const netMatch = /\bnet::(ERR_[A-Z0-9_]+)\b/.exec(rawMsg);
    if (netMatch) {
        return new Error(`无法连接订阅服务器：${hostname} (${netMatch[1]})`);
    }
    return new Error(`无法连接订阅服务器：${hostname}`);
}

function shouldRetryWithFallbackUa(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : '';
    return /(?:ERR_CONNECTION_RESET|ERR_HTTP2_PROTOCOL_ERROR|ERR_EMPTY_RESPONSE|ECONNRESET|HTTP 403\b)/.test(
        msg,
    );
}

function shouldFallbackToNodeHttp1(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : '';
    return /(?:ERR_HTTP2_PROTOCOL_ERROR|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE)/.test(
        msg,
    );
}

async function readStreamWithLimit(
    resp: Response,
    maxBytes: number,
): Promise<string> {
    if (!resp.body) {
        return '';
    }
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel();
                throw new Error('订阅响应体积超过限制');
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    return Buffer.concat(chunks).toString('utf8');
}

function toProxyRule(proxyAddress: string): string {
    const parsed = parseGitHubProxyUrl(proxyAddress);
    if (!parsed) return '';
    const scheme =
        parsed.protocol === 'https:'
            ? 'https://'
            : parsed.kind === 'socks5'
              ? 'socks5://'
              : 'http://';
    return `${scheme}${parsed.host}:${parsed.port}`;
}

export function createElectronSubscriptionFetcher({
    getGlobalProxyAddress,
}: {
    getGlobalProxyAddress: () => string;
}) {
    let isolatedSession: Electron.Session | null = null;
    let lastProxyConfigKey = '';

    async function getIsolatedSession(
        proxyConfig: Electron.ProxyConfig,
        key: string,
    ): Promise<Electron.Session> {
        if (!isolatedSession) {
            isolatedSession = session.fromPartition(
                SUBSCRIPTION_SESSION_PARTITION,
                { cache: false },
            );
        }
        if (lastProxyConfigKey !== key) {
            await isolatedSession.setProxy(proxyConfig);
            lastProxyConfigKey = key;
        }
        return isolatedSession;
    }

    async function chromiumFetchOnce(
        urlStr: string,
        parsed: URL,
        userAgent: string,
        options: ElectronSubscriptionFetchOptions,
    ): Promise<SubscriptionFetchResult> {
        const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
        const maxBytes = options.maxBytes || DEFAULT_MAX_BYTES;
        const useProxy = options.useProxy !== false;
        const explicitGlobalProxy = String(getGlobalProxyAddress() || '').trim();
        const requestInit: RequestInit = {
            method: 'GET',
            redirect: 'follow',
            headers: {
                'User-Agent': userAgent,
                Accept: '*/*',
            },
            signal: AbortSignal.timeout(timeoutMs),
        };

        let resp: Response;
        try {
            if (!useProxy) {
                const subSession = await getIsolatedSession(
                    { mode: 'direct' },
                    'mode:direct',
                );
                resp = await subSession.fetch(urlStr, requestInit);
            } else if (explicitGlobalProxy) {
                const rule = toProxyRule(explicitGlobalProxy);
                const subSession = await getIsolatedSession(
                    { proxyRules: rule },
                    `rule:${rule}`,
                );
                resp = await subSession.fetch(urlStr, requestInit);
            } else {
                resp = await net.fetch(urlStr, requestInit);
            }
        } catch (err) {
            throw formatSafeChromiumError(parsed.hostname, err);
        }

        if (!resp.ok) {
            throw new Error(
                `订阅拉取失败：${parsed.hostname} 返回 HTTP ${resp.status}`,
            );
        }

        const text = await readStreamWithLimit(resp, maxBytes);
        return {
            text,
            statusCode: resp.status,
            contentType: String(resp.headers.get('content-type') || ''),
        };
    }

    return async function electronSubscriptionFetcher(
        urlStr: string,
        options: ElectronSubscriptionFetchOptions = {},
    ): Promise<SubscriptionFetchResult> {
        const parsed = validateHttpUrl(urlStr);
        const rawProxyAddress = String(options.proxyAddress || '').trim();
        const parsedProxy = parseGitHubProxyUrl(rawProxyAddress);

        // Chromium setProxy does not support inline proxy username/password.
        if (parsedProxy && (parsedProxy.username || parsedProxy.password)) {
            return fetchSubscriptionText(urlStr, options);
        }

        const explicitGlobalProxy = String(getGlobalProxyAddress() || '').trim();
        const parsedGlobal =
            options.useProxy !== false && explicitGlobalProxy
                ? parseGitHubProxyUrl(explicitGlobalProxy)
                : null;
        if (parsedGlobal && (parsedGlobal.username || parsedGlobal.password)) {
            return fetchSubscriptionText(urlStr, options);
        }

        const primaryUa = options.userAgent || DEFAULT_SUBSCRIPTION_USER_AGENT;
        let lastError: unknown;
        try {
            return await chromiumFetchOnce(urlStr, parsed, primaryUa, options);
        } catch (err) {
            lastError = err;
            if (!options.userAgent && shouldRetryWithFallbackUa(err)) {
                try {
                    return await chromiumFetchOnce(
                        urlStr,
                        parsed,
                        FALLBACK_SUBSCRIPTION_USER_AGENT,
                        options,
                    );
                } catch (retryErr) {
                    lastError = retryErr;
                }
            }
        }

        if (shouldFallbackToNodeHttp1(lastError)) {
            return fetchSubscriptionText(urlStr, {
                ...options,
                userAgent: options.userAgent || FALLBACK_SUBSCRIPTION_USER_AGENT,
            });
        }
        throw lastError;
    };
}
