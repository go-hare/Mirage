import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import {
    createGitHubProxyAgent,
    parseGitHubProxyUrl,
} from './githubProxyTransport.js';

export const DEFAULT_SUBSCRIPTION_USER_AGENT = 'clash-verge/v2.2.3';
export const FALLBACK_SUBSCRIPTION_USER_AGENT = 'ClashforWindows/0.20.39';

const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;

function validateHttpUrl(urlStr) {
    let parsed;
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

function connectSocks5PlainSocket(proxy, targetHost, targetPort, timeoutMs) {
    const userBuf = Buffer.from(proxy.username || '', 'utf8');
    const passBuf = Buffer.from(proxy.password || '', 'utf8');

    return new Promise((resolve, reject) => {
        const socket = net.connect(proxy.port, proxy.host);
        let stage = 'greeting';
        let buffer = Buffer.alloc(0);
        let done = false;

        const finish = (err) => {
            if (done) return;
            done = true;
            socket.setTimeout(0);
            socket.removeListener('data', onData);
            socket.removeListener('error', onError);
            socket.removeListener('close', onClose);
            if (err) {
                socket.destroy();
                reject(err);
                return;
            }
            resolve(socket);
        };

        const sendConnect = () => {
            stage = 'connect';
            const hostBuf = Buffer.from(targetHost, 'utf8');
            const portBuf = Buffer.alloc(2);
            portBuf.writeUInt16BE(targetPort, 0);
            socket.write(
                Buffer.concat([
                    Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]),
                    hostBuf,
                    portBuf,
                ]),
            );
        };

        const onData = (chunk) => {
            buffer = Buffer.concat([buffer, chunk]);
            if (buffer.length > 4096) {
                finish(new Error('SOCKS5 代理握手响应过长'));
                return;
            }
            while (buffer.length > 0) {
                if (stage === 'greeting') {
                    if (buffer.length < 2) return;
                    const ver = buffer[0];
                    const method = buffer[1];
                    buffer = buffer.subarray(2);
                    if (ver !== 0x05) {
                        finish(new Error('SOCKS5 代理响应无效'));
                        return;
                    }
                    if (method === 0x00) {
                        sendConnect();
                        continue;
                    }
                    if (method === 0x02) {
                        stage = 'auth';
                        socket.write(
                            Buffer.concat([
                                Buffer.from([0x01, userBuf.length]),
                                userBuf,
                                Buffer.from([passBuf.length]),
                                passBuf,
                            ]),
                        );
                        continue;
                    }
                    finish(new Error('SOCKS5 代理不支持当前认证方式'));
                    return;
                }
                if (stage === 'auth') {
                    if (buffer.length < 2) return;
                    const ver = buffer[0];
                    const status = buffer[1];
                    buffer = buffer.subarray(2);
                    if (ver !== 0x01 || status !== 0x00) {
                        finish(new Error('SOCKS5 代理认证失败'));
                        return;
                    }
                    sendConnect();
                    continue;
                }
                if (stage === 'connect') {
                    if (buffer.length < 4) return;
                    const rep = buffer[1];
                    const atyp = buffer[3];
                    if (rep !== 0x00) {
                        finish(new Error(`SOCKS5 代理连接目标失败 (code=${rep})`));
                        return;
                    }
                    let replyLen;
                    if (atyp === 0x01) replyLen = 10;
                    else if (atyp === 0x04) replyLen = 22;
                    else if (atyp === 0x03) {
                        if (buffer.length < 5) return;
                        replyLen = 5 + buffer[4] + 2;
                    } else {
                        finish(new Error('SOCKS5 代理返回未知地址类型'));
                        return;
                    }
                    if (buffer.length < replyLen) return;
                    const leftover = buffer.subarray(replyLen);
                    if (leftover.length > 0) socket.unshift(leftover);
                    finish(null);
                    return;
                }
            }
        };

        const onError = (err) => finish(err);
        const onClose = () => finish(new Error('SOCKS5 代理连接中断'));

        socket.setTimeout(timeoutMs, () => {
            finish(new Error('通过 SOCKS5 代理拉取订阅超时'));
        });
        socket.once('error', onError);
        socket.once('close', onClose);
        socket.once('connect', () => {
            const hasAuth = userBuf.length > 0 || passBuf.length > 0;
            socket.write(
                hasAuth
                    ? Buffer.from([0x05, 0x02, 0x00, 0x02])
                    : Buffer.from([0x05, 0x01, 0x00]),
            );
            socket.on('data', onData);
        });
    });
}

function createPlainHttpAgent(proxy, timeoutMs) {
    if (!proxy) return null;
    const agent = new http.Agent({ keepAlive: false, maxSockets: 1 });
    if (proxy.kind === 'socks5') {
        agent.createConnection = (options, callback) => {
            const targetHost = options.host || options.hostname;
            const targetPort = Number(options.port) || 80;
            connectSocks5PlainSocket(
                proxy,
                targetHost,
                targetPort,
                Math.min(timeoutMs, 15000),
            ).then(
                (sock) => callback(null, sock),
                (err) => callback(err),
            );
        };
    }
    return agent;
}

function decompressBuffer(buf, contentEncoding, maxBytes) {
    const enc = String(contentEncoding || '')
        .trim()
        .toLowerCase();
    if (!enc || enc === 'identity') return buf;
    const opts = { maxOutputLength: maxBytes };
    if (enc === 'gzip' || enc === 'x-gzip') {
        return zlib.gunzipSync(buf, opts);
    }
    if (enc === 'deflate') {
        try {
            return zlib.inflateSync(buf, opts);
        } catch {
            return zlib.inflateRawSync(buf, opts);
        }
    }
    if (enc === 'br') {
        return zlib.brotliDecompressSync(buf, opts);
    }
    return buf;
}

function readResponseText(res, maxBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let totalBytes = 0;
        res.on('data', (chunk) => {
            const buf = Buffer.from(chunk);
            totalBytes += buf.length;
            if (totalBytes > maxBytes) {
                res.destroy();
                reject(new Error('订阅响应体积超过限制'));
                return;
            }
            chunks.push(buf);
        });
        res.on('end', () => {
            try {
                const raw = Buffer.concat(chunks);
                const decoded = decompressBuffer(
                    raw,
                    res.headers['content-encoding'],
                    maxBytes,
                );
                if (decoded.length > maxBytes) {
                    reject(new Error('订阅响应体积超过限制'));
                    return;
                }
                resolve(decoded.toString('utf8'));
            } catch {
                reject(new Error('解压订阅响应失败'));
            }
        });
        res.on('error', () => {
            reject(new Error('读取订阅响应失败'));
        });
    });
}

function requestOnce(urlStr, options, redirectCount) {
    if (redirectCount > MAX_REDIRECTS) {
        return Promise.reject(new Error('订阅重定向次数过多'));
    }

    const parsed = validateHttpUrl(urlStr);
    const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
    const maxBytes = options.maxBytes || DEFAULT_MAX_BYTES;
    const isHttps = parsed.protocol === 'https:';
    const proxy = parseGitHubProxyUrl(options.proxyAddress);

    let agent = null;
    let reqOptions;
    let transport;

    if (isHttps) {
        transport = https;
        agent = createGitHubProxyAgent(options.proxyAddress, {
            connectTimeoutMs: Math.min(timeoutMs, 15000),
        });
        reqOptions = {
            hostname: parsed.hostname,
            port: parsed.port || 443,
            path: `${parsed.pathname}${parsed.search}`,
            method: 'GET',
            headers: {
                'User-Agent':
                    options.userAgent || DEFAULT_SUBSCRIPTION_USER_AGENT,
                Accept: '*/*',
                'Accept-Encoding': 'gzip, deflate, br',
            },
            timeout: timeoutMs,
            ...(agent ? { agent } : {}),
        };
    } else if (proxy && proxy.kind === 'http') {
        transport = http;
        const headers = {
            Host: parsed.host,
            'User-Agent': options.userAgent || DEFAULT_SUBSCRIPTION_USER_AGENT,
            Accept: '*/*',
            'Accept-Encoding': 'gzip, deflate, br',
        };
        if (proxy.username || proxy.password) {
            headers['Proxy-Authorization'] = `Basic ${Buffer.from(
                `${proxy.username}:${proxy.password}`,
            ).toString('base64')}`;
        }
        reqOptions = {
            hostname: proxy.host,
            port: proxy.port,
            path: parsed.toString(),
            method: 'GET',
            headers,
            timeout: timeoutMs,
        };
    } else {
        transport = http;
        agent = createPlainHttpAgent(proxy, timeoutMs);
        reqOptions = {
            hostname: parsed.hostname,
            port: parsed.port || 80,
            path: `${parsed.pathname}${parsed.search}`,
            method: 'GET',
            headers: {
                'User-Agent':
                    options.userAgent || DEFAULT_SUBSCRIPTION_USER_AGENT,
                Accept: '*/*',
                'Accept-Encoding': 'gzip, deflate, br',
            },
            timeout: timeoutMs,
            ...(agent ? { agent } : {}),
        };
    }

    return new Promise((resolve, reject) => {
        let settled = false;
        const cleanupAgent = () => {
            if (agent) {
                try {
                    agent.destroy();
                } catch {
                    // ignore agent cleanup errors
                }
            }
        };
        const resolveOnce = (value) => {
            if (settled) return;
            settled = true;
            cleanupAgent();
            resolve(value);
        };
        const rejectOnce = (error) => {
            if (settled) return;
            settled = true;
            cleanupAgent();
            reject(error);
        };

        const req = transport.request(reqOptions, (res) => {
            const status = res.statusCode || 0;
            if (
                [301, 302, 303, 307, 308].includes(status) &&
                res.headers.location
            ) {
                res.resume();
                cleanupAgent();
                let nextUrl;
                try {
                    nextUrl = new URL(res.headers.location, parsed).toString();
                } catch {
                    rejectOnce(new Error('订阅重定向地址无效'));
                    return;
                }
                requestOnce(nextUrl, options, redirectCount + 1).then(
                    resolveOnce,
                    rejectOnce,
                );
                return;
            }
            if (status < 200 || status >= 300) {
                res.resume();
                rejectOnce(
                    new Error(`订阅拉取失败：${parsed.hostname} 返回 HTTP ${status}`),
                );
                return;
            }
            readResponseText(res, maxBytes).then(
                (text) => {
                    resolveOnce({
                        text,
                        statusCode: status,
                        contentType: String(res.headers['content-type'] || ''),
                    });
                },
                (err) => {
                    rejectOnce(err);
                },
            );
        });

        req.on('timeout', () => {
            const timeoutErr = new Error(`订阅请求超时：${parsed.hostname}`);
            rejectOnce(timeoutErr);
            req.destroy(timeoutErr);
        });
        req.on('error', (err) => {
            rejectOnce(new Error(formatSafeFetchError(parsed.hostname, err)));
        });
        req.end();
    });
}

/**
 * Parse a Chromium/Electron `session.resolveProxy(url)` PAC string into a
 * normalized proxy URL (`http://`, `https://`, or `socks5://`), or `''` for DIRECT.
 * @param {unknown} pacResult
 * @returns {string}
 */
export function parseChromiumProxyResolution(pacResult) {
    if (typeof pacResult !== 'string' || !pacResult.trim()) return '';
    const directives = pacResult.split(';');
    for (const rawDirective of directives) {
        const trimmed = rawDirective.trim();
        if (!trimmed) continue;
        const upper = trimmed.toUpperCase();
        if (upper === 'DIRECT') return '';
        const match = /^(PROXY|HTTP|HTTPS|SOCKS5|SOCKS4|SOCKS)\s+(.+)$/i.exec(
            trimmed,
        );
        if (!match) continue;
        const kind = match[1].toUpperCase();
        const endpoint = match[2].trim();
        if (!endpoint || /\s/.test(endpoint)) continue;
        if (kind === 'SOCKS4') continue;
        const scheme =
            kind === 'HTTPS'
                ? 'https://'
                : kind === 'SOCKS5' || kind === 'SOCKS'
                  ? 'socks5://'
                  : 'http://';
        const candidate = `${scheme}${endpoint}`;
        try {
            const parsed = new URL(candidate);
            if (!parsed.hostname || !parsed.port) continue;
            return candidate;
        } catch {
            continue;
        }
    }
    return '';
}

function formatSafeFetchError(hostname, err) {
    const rawMsg =
        err instanceof Error && typeof err.message === 'string'
            ? err.message
            : '';
    if (
        rawMsg &&
        /(?:SOCKS5 代理|代理 CONNECT 失败|通过 HTTP 代理|通过代理|订阅请求超时)/.test(
            rawMsg,
        )
    ) {
        return rawMsg.replace(/GitHub/g, '订阅服务器');
    }
    const netMatch = /\bnet::(ERR_[A-Z0-9_]+)\b/.exec(rawMsg);
    if (netMatch) {
        return `无法连接订阅服务器：${hostname} (${netMatch[1]})`;
    }
    const rawCode =
        err && typeof err === 'object' && 'code' in err
            ? String(err.code || '')
            : '';
    const safeCode = /^[A-Z0-9_]{2,40}$/.test(rawCode) ? rawCode : '';
    return safeCode
        ? `无法连接订阅服务器：${hostname} (${safeCode})`
        : `无法连接订阅服务器：${hostname}`;
}

function shouldRetryWithFallbackUa(err) {
    const msg = err instanceof Error ? err.message : '';
    return /(?:ECONNRESET|ERR_CONNECTION_RESET|ERR_HTTP2_PROTOCOL_ERROR|ERR_EMPTY_RESPONSE|HTTP 403\b)/.test(
        msg,
    );
}

/**
 * Fetch a remote proxy subscription over HTTP(S), optionally routing through
 * the configured global download proxy. Never leaks URL tokens or credentials.
 * @param {string} urlStr
 * @param {{
 *   proxyAddress?: string,
 *   useProxy?: boolean,
 *   timeoutMs?: number,
 *   maxBytes?: number,
 *   userAgent?: string,
 * }} [options]
 */
export async function fetchSubscriptionText(urlStr, options = {}) {
    try {
        return await requestOnce(urlStr, options, 0);
    } catch (error) {
        if (!options.userAgent && shouldRetryWithFallbackUa(error)) {
            return await requestOnce(
                urlStr,
                { ...options, userAgent: FALLBACK_SUBSCRIPTION_USER_AGENT },
                0,
            );
        }
        throw error;
    }
}
