import { hasControlCharacters } from './identifierPolicy.js';
import { parseBatchProxyText } from './proxyBatch.js';

const MAX_SUBSCRIPTION_NAME_LENGTH = 80;
const NODE_URI_PREFIX_RE =
    /^(?:vless|vmess|trojan|ss|hy2|hysteria2|tuic|socks|socks5|socks5h):\/\//i;

/**
 * Validate and trim a subscription display name.
 * @param {unknown} value
 * @returns {string}
 */
export function validateSubscriptionName(value) {
    if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.trim().length > MAX_SUBSCRIPTION_NAME_LENGTH ||
        hasControlCharacters(value)
    ) {
        throw new Error('请填写不超过 80 个字符的订阅名称');
    }
    return value.trim();
}

/**
 * Classify user input as either a remote subscription URL or inline node text.
 * @param {unknown} rawInput
 * @param {'auto' | 'remote' | 'inline'} [forcedKind='auto']
 * @returns {{ kind: 'remote', url: string } | { kind: 'inline', text: string }}
 */
export function classifySubscriptionInput(rawInput, forcedKind = 'auto') {
    if (typeof rawInput !== 'string') {
        throw new Error('请填写订阅链接或节点文本');
    }
    const trimmed = rawInput.replace(/^\uFEFF/, '').trim();
    if (!trimmed) {
        throw new Error('请填写订阅链接或节点文本');
    }

    if (forcedKind === 'inline') {
        return { kind: 'inline', text: trimmed };
    }

    const lines = trimmed
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    if (forcedKind === 'remote') {
        if (lines.length !== 1) {
            throw new Error('远程订阅仅支持单条 HTTP 或 HTTPS 链接');
        }
        return { kind: 'remote', url: validateRemoteSubscriptionUrl(lines[0]) };
    }

    if (lines.length === 1) {
        const single = lines[0];
        if (NODE_URI_PREFIX_RE.test(single)) {
            return { kind: 'inline', text: single };
        }
        if (/^https?:\/\//i.test(single)) {
            let parsed;
            try {
                parsed = new URL(single);
            } catch {
                throw new Error('订阅链接格式无效');
            }
            if (!parsed.hostname) {
                throw new Error('订阅链接缺少主机名');
            }
            const hasProxyCreds = Boolean(parsed.username || parsed.password);
            const looksLikeBareHttpProxy =
                Boolean(parsed.port) &&
                (parsed.pathname === '/' || parsed.pathname === '') &&
                !parsed.search;
            if (hasProxyCreds || looksLikeBareHttpProxy) {
                return { kind: 'inline', text: single };
            }
            return { kind: 'remote', url: parsed.toString() };
        }
    }

    return { kind: 'inline', text: trimmed };
}

/**
 * Validate a remote HTTP(S) subscription URL without embedding credentials.
 * @param {string} urlStr
 * @returns {string}
 */
export function validateRemoteSubscriptionUrl(urlStr) {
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
    return parsed.toString();
}

/**
 * Produce a safe redacted preview of a subscription URL with query tokens
 * and long secret path segments masked.
 * @param {string} urlStr
 * @returns {string}
 */
export function redactSubscriptionUrl(urlStr) {
    if (typeof urlStr !== 'string' || !urlStr.trim()) return '';
    try {
        const parsed = new URL(urlStr.trim());
        const segments = parsed.pathname
            .split('/')
            .map((segment) => {
                if (!segment) return '';
                if (
                    segment.length > 24 ||
                    /[A-Za-z0-9_-]{18,}/.test(segment) ||
                    (segment.length >= 12 &&
                        /[A-Za-z]/.test(segment) &&
                        /\d/.test(segment))
                ) {
                    return '***';
                }
                return segment;
            });
        const maskedPath = segments.join('/') || '/';
        const maskedSearch = parsed.search ? '?***' : '';
        return `${parsed.protocol}//${parsed.host}${maskedPath}${maskedSearch}`;
    } catch {
        return 'https://***';
    }
}

/**
 * Decode standard or URL-safe Base64 subscription payloads when applicable.
 * Leaves plain URI lists, Clash YAML, and JSON text intact.
 * @param {string} rawText
 * @returns {string}
 */
export function decodeSubscriptionPayloadText(rawText) {
    const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!trimmed) return '';
    if (
        trimmed.includes('://') ||
        /\bproxies\s*:/i.test(trimmed) ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[')
    ) {
        return trimmed;
    }

    const compact = trimmed.replace(/\s+/g, '');
    const normalized = compact.replace(/-/g, '+').replace(/_/g, '/');
    if (
        normalized.length < 16 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) ||
        normalized.length % 4 === 1
    ) {
        return trimmed;
    }
    const remainder = normalized.length % 4;
    const padded =
        remainder === 0 ? normalized : normalized + '='.repeat(4 - remainder);
    try {
        const decoded = Buffer.from(padded, 'base64').toString('utf8').trim();
        if (decoded.includes('://') || /\bproxies\s*:/i.test(decoded)) {
            return decoded;
        }
    } catch {
        return trimmed;
    }
    return trimmed;
}

function normalizeSubscriptionLines(text) {
    if (
        /\bproxies\s*:/i.test(text) ||
        text.startsWith('{') ||
        text.startsWith('[')
    ) {
        return { text, preSkipped: 0 };
    }
    let preSkipped = 0;
    const out = [];
    for (const rawLine of text.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
            out.push(rawLine);
            continue;
        }
        // Skip plain non-endpoint commentary lines (e.g. airport banners without scheme or port)
        if (!trimmed.includes('://') && !trimmed.includes(':')) {
            preSkipped += 1;
            continue;
        }
        if (!/^(?:https?|socks5h?|socks):\/\//i.test(trimmed)) {
            out.push(rawLine);
            continue;
        }
        const hashIdx = trimmed.indexOf('#');
        let base = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
        let remark = '';
        if (hashIdx >= 0) {
            const rawRemark = trimmed.slice(hashIdx + 1).trim();
            try {
                remark = decodeURIComponent(rawRemark);
            } catch {
                remark = rawRemark;
            }
            remark = remark.replace(/\|/g, ' ').trim();
        }
        base = base
            .replace(/^socks5h:\/\//i, 'socks5://')
            .replace(/^socks:\/\//i, 'socks5://');
        out.push(remark ? `${remark} | ${base}` : base);
    }
    return { text: out.join('\n'), preSkipped };
}

/**
 * Parse subscription payload text into uniquely named node candidates with
 * protocol distribution counts and skipped error count.
 * @param {string} rawText
 * @param {{ fallbackPrefix?: string }} [options]
 */
export function parseSubscriptionNodes(
    rawText,
    { fallbackPrefix = '节点' } = {},
) {
    const decodedText = decodeSubscriptionPayloadText(rawText);
    if (!decodedText) {
        throw new Error('订阅内容为空，未解析出可用节点');
    }

    const { text: normalizedText, preSkipped } =
        normalizeSubscriptionLines(decodedText);
    if (!normalizedText.trim()) {
        throw new Error('未识别出任何可用的代理节点');
    }
    const parsed = parseBatchProxyText(normalizedText, {
        namePrefix: fallbackPrefix,
        existingKeys: [],
    });

    if (parsed.items.length === 0) {
        throw new Error('未识别出任何可用的代理节点');
    }

    const usedNames = new Map();
    const protocolCounts = {};
    const nodes = [];

    for (const item of parsed.items) {
        const baseName = String(item.name || fallbackPrefix)
            .trim()
            .slice(0, MAX_SUBSCRIPTION_NAME_LENGTH) || fallbackPrefix;
        const count = (usedNames.get(baseName) || 0) + 1;
        usedNames.set(baseName, count);
        let uniqueName = baseName;
        if (count > 1) {
            const suffix = ` (${count})`;
            uniqueName =
                baseName.slice(0, MAX_SUBSCRIPTION_NAME_LENGTH - suffix.length) +
                suffix;
        }

        const protocol = String(item.protocol || 'sing-box').toLowerCase();
        protocolCounts[protocol] = (protocolCounts[protocol] || 0) + 1;

        nodes.push({
            ...item,
            name: uniqueName,
            protocol,
        });
    }

    return {
        nodes,
        protocolCounts,
        skippedCount: preSkipped + parsed.errors.length,
    };
}
