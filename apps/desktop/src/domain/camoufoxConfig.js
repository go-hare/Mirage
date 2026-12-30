/**
 * Pure L0 configuration builders for Camoufox / Camoucat (Firefox 159 C++ engine).
 * Zero Node I/O, zero Electron dependencies.
 */

function parseLocaleParts(rawLanguage) {
    if (typeof rawLanguage !== 'string') return null;
    const primary = rawLanguage.split(',')[0]?.trim().split(';')[0]?.trim();
    if (!primary || primary.toLowerCase() === 'auto') return null;
    const normalized = primary.replace(/_/g, '-');
    const segments = normalized.split('-').filter(Boolean);
    if (segments.length === 0) return null;
    const lang = segments[0].toLowerCase();
    if (!/^[a-z]{2,3}$/.test(lang)) return null;
    const regionCandidate = segments[1];
    const region =
        regionCandidate && /^[a-zA-Z]{2}$/.test(regionCandidate)
            ? regionCandidate.toUpperCase()
            : null;
    const tag = region ? `${lang}-${region}` : lang;
    return { lang, region, tag };
}

function parseProxyEndpoint(proxyAddress) {
    if (typeof proxyAddress !== 'string') return null;
    const trimmed = proxyAddress.trim();
    if (!trimmed) return null;
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
        ? trimmed
        : `http://${trimmed}`;
    try {
        const parsed = new URL(withScheme);
        const host = parsed.hostname;
        const port = Number.parseInt(parsed.port, 10);
        if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
            return null;
        }
        const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
        const isSocks =
            scheme === 'socks' || scheme === 'socks5' || scheme === 'socks5h';
        return {
            scheme,
            host,
            port,
            isSocks,
        };
    } catch {
        return null;
    }
}

/**
 * Build a MaskConfig payload using Camoucat v159.0-beta.48 verified keys.
 * Deliberately omits navigator.userAgent / webGl:* / fonts so Camoucat keeps
 * its native coherent Firefox 159 identity.
 * @param {{
 *   fingerprintConfig?: { hardwareConcurrency?: number, windowSize?: { width?: number, height?: number } } | null,
 *   effectiveTimezone?: string,
 *   effectiveLanguage?: string,
 *   exitInfo?: { ip?: string, latitude?: number, longitude?: number } | null,
 *   autoMatchGeolocation?: boolean,
 *   proxyAddress?: string,
 * }} [params]
 */
export function buildCamoufoxConfig({
    fingerprintConfig = null,
    effectiveTimezone = '',
    effectiveLanguage = '',
    exitInfo = null,
    autoMatchGeolocation = false,
    proxyAddress = '',
} = {}) {
    const config = {};

    const tz =
        typeof effectiveTimezone === 'string' ? effectiveTimezone.trim() : '';
    if (tz) {
        config.timezone = tz;
    }

    const locale = parseLocaleParts(effectiveLanguage);
    if (locale) {
        config['locale:language'] = locale.lang;
        if (locale.region) {
            config['locale:region'] = locale.region;
            config['locale:all'] = `${locale.tag}, ${locale.lang}`;
            config['headers.Accept-Language'] = `${locale.tag},${locale.lang};q=0.9`;
        } else {
            config['locale:all'] = locale.lang;
            config['headers.Accept-Language'] = locale.lang;
        }
    }

    if (
        autoMatchGeolocation &&
        typeof exitInfo?.latitude === 'number' &&
        Number.isFinite(exitInfo.latitude) &&
        typeof exitInfo?.longitude === 'number' &&
        Number.isFinite(exitInfo.longitude)
    ) {
        config['geolocation:latitude'] = exitInfo.latitude;
        config['geolocation:longitude'] = exitInfo.longitude;
        config['geolocation:accuracy'] = 50;
    }

    const hasProxy = Boolean(
        typeof proxyAddress === 'string' && proxyAddress.trim(),
    );
    const exitIp = typeof exitInfo?.ip === 'string' ? exitInfo.ip.trim() : '';
    if (hasProxy && exitIp) {
        if (exitIp.includes(':')) {
            config['webrtc:ipv6'] = exitIp;
        } else if (/^\d{1,3}(\.\d{1,3}){3}$/.test(exitIp)) {
            config['webrtc:ipv4'] = exitIp;
        }
    }

    const cores = fingerprintConfig?.hardwareConcurrency;
    if (typeof cores === 'number' && Number.isInteger(cores) && cores > 0) {
        config['navigator.hardwareConcurrency'] = cores;
    }

    const width = fingerprintConfig?.windowSize?.width;
    const height = fingerprintConfig?.windowSize?.height;
    if (
        typeof width === 'number' &&
        Number.isInteger(width) &&
        width > 0 &&
        typeof height === 'number' &&
        Number.isInteger(height) &&
        height > 0
    ) {
        config['window.outerWidth'] = width;
        config['window.outerHeight'] = height;
    }

    return config;
}

/**
 * Chunk a JSON MaskConfig into CAMOU_CONFIG_1, CAMOU_CONFIG_2, ... env vars
 * to avoid Windows single-env-var length limits.
 */
export function encodeCamouConfigEnv(configObj, chunkSize = 2000) {
    if (!configObj || typeof configObj !== 'object') return {};
    if (Object.keys(configObj).length === 0) return {};
    const size =
        typeof chunkSize === 'number' && Number.isInteger(chunkSize) && chunkSize > 0
            ? chunkSize
            : 2000;
    const json = JSON.stringify(configObj);
    const env = {};
    let index = 1;
    for (let offset = 0; offset < json.length; offset += size) {
        env[`CAMOU_CONFIG_${index}`] = json.slice(offset, offset + size);
        index += 1;
    }
    return env;
}

function userPrefLine(key, value) {
    return `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`;
}

/**
 * Build Firefox user.js enforcing Fail-Closed proxy routing, remote DNS,
 * DoH bypass disablement, and WebRTC proxy-only hardening.
 * @param {{ proxyAddress?: string, effectiveLanguage?: string, startPageUrl?: string }} [params]
 */
export function buildCamoufoxUserJs({
    proxyAddress = '',
    effectiveLanguage = '',
    startPageUrl = '',
} = {}) {
    const lines = [
        '// Managed by Mirage — overwritten before each Camoufox launch.',
        userPrefLine('datareporting.healthreport.uploadEnabled', false),
        userPrefLine('browser.shell.checkDefaultBrowser', false),
        userPrefLine('browser.startup.homepage_override.mstone', 'ignore'),
    ];

    const homeUrl = typeof startPageUrl === 'string' ? startPageUrl.trim() : '';
    if (homeUrl) {
        lines.push(userPrefLine('browser.startup.homepage', homeUrl));
    }

    const lang =
        typeof effectiveLanguage === 'string' ? effectiveLanguage.trim() : '';
    if (lang) {
        lines.push(userPrefLine('intl.accept_languages', lang));
    }

    const parsedProxy = parseProxyEndpoint(proxyAddress);
    if (parsedProxy) {
        lines.push(userPrefLine('network.proxy.type', 1));
        lines.push(userPrefLine('network.proxy.no_proxies_on', ''));
        lines.push(userPrefLine('network.proxy.socks_remote_dns', true));
        lines.push(userPrefLine('network.trr.mode', 5));
        lines.push(userPrefLine('network.dns.disablePrefetch', true));
        lines.push(userPrefLine('network.prefetch-next', false));
        lines.push(
            userPrefLine('media.peerconnection.ice.proxy_only_if_behind_proxy', true),
        );
        lines.push(
            userPrefLine('media.peerconnection.ice.default_address_only', true),
        );
        lines.push(userPrefLine('media.peerconnection.ice.no_host', true));
        if (parsedProxy.isSocks) {
            lines.push(userPrefLine('network.proxy.socks', parsedProxy.host));
            lines.push(
                userPrefLine('network.proxy.socks_port', parsedProxy.port),
            );
            lines.push(userPrefLine('network.proxy.socks_version', 5));
            lines.push(userPrefLine('network.proxy.http', ''));
            lines.push(userPrefLine('network.proxy.http_port', 0));
            lines.push(userPrefLine('network.proxy.ssl', ''));
            lines.push(userPrefLine('network.proxy.ssl_port', 0));
        } else {
            lines.push(userPrefLine('network.proxy.http', parsedProxy.host));
            lines.push(
                userPrefLine('network.proxy.http_port', parsedProxy.port),
            );
            lines.push(userPrefLine('network.proxy.ssl', parsedProxy.host));
            lines.push(
                userPrefLine('network.proxy.ssl_port', parsedProxy.port),
            );
            lines.push(userPrefLine('network.proxy.share_proxy_settings', true));
            lines.push(userPrefLine('network.proxy.socks', ''));
            lines.push(userPrefLine('network.proxy.socks_port', 0));
        }
    } else {
        lines.push(userPrefLine('network.proxy.type', 0));
    }

    return `${lines.join('\n')}\n`;
}

/**
 * Build Camoufox CLI launch args for an isolated Firefox profile directory.
 * @param {{ profileDir: string, startupUrl?: string }} params
 */
export function buildCamoufoxLaunchArgs({ profileDir, startupUrl = '' }) {
    const args = ['-profile', profileDir, '-no-remote'];
    const url = typeof startupUrl === 'string' ? startupUrl.trim() : '';
    if (url) {
        args.push(url);
    }
    return args;
}
