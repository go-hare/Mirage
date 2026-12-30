import { resolveProfileThemeColor } from './profileThemeColor.js';

export const MIRAGE_STARTPAGE_FILENAME = 'mirage-startpage.html';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsonForScript(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function getProfileInitial(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) return 'C';
    const first = Array.from(trimmed)[0] || 'C';
    return first.toUpperCase();
}

const DEFAULT_FAVORITES = [
    {
        id: 'apple',
        name: 'Apple',
        url: 'https://www.apple.com',
        bg: '#FFFFFF',
        fg: '#1D1D1F',
        svg: '<path d="M12.15 6.32c-.86 0-2.19-.98-3.59-.95-1.85.03-3.55 1.07-4.5 2.72-1.92 3.33-.49 8.27 1.38 10.97.91 1.32 2 2.8 3.43 2.75 1.38-.05 1.9-.89 3.56-.89 1.66 0 2.13.89 3.58.86 1.48-.03 2.41-1.35 3.32-2.67 1.05-1.53 1.48-3.01 1.5-3.09-.03-.01-2.88-1.11-2.91-4.38-.03-2.74 2.24-4.05 2.34-4.12-1.28-1.88-3.27-2.09-3.98-2.14-1.8-.14-3.27 1.04-4.13 1.04zM14.95 4.2c.76-.92 1.27-2.2 1.13-3.48-1.09.04-2.41.73-3.19 1.65-.7.81-1.32 2.11-1.15 3.36 1.22.09 2.45-.61 3.21-1.53z"/>',
    },
    {
        id: 'icloud',
        name: 'iCloud',
        url: 'https://www.icloud.com',
        bg: '#FFFFFF',
        fg: '#3B9DF8',
        svg: '<path d="M6.8 18h10.8a4.2 4.2 0 0 0 .5-8.37A5.6 5.6 0 0 0 7.36 8.3a3.6 3.6 0 0 0-.56 9.7z"/>',
    },
    {
        id: 'google',
        name: 'Google',
        url: 'https://www.google.com',
        bg: '#FFFFFF',
        fg: '#4285F4',
        svg: '<path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"/>',
    },
    {
        id: 'youtube',
        name: 'YouTube',
        url: 'https://www.youtube.com',
        bg: '#FF2D2D',
        fg: '#FFFFFF',
        svg: '<path d="M9.6 7.5 17 12l-7.4 4.5V7.5z"/>',
    },
    {
        id: 'chatgpt',
        name: 'ChatGPT',
        url: 'https://chatgpt.com',
        bg: '#FFFFFF',
        fg: '#1D1D1F',
        svg: '<path d="M12 2.5 14.3 9.7 21.5 12l-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3L12 2.5z"/>',
    },
    {
        id: 'claude',
        name: 'Claude',
        url: 'https://claude.ai',
        bg: '#C87846',
        fg: '#FFFFFF',
        svg: '<path d="M11 3h2v6.6l4.7-4.7 1.4 1.4L14.4 11H21v2h-6.6l4.7 4.7-1.4 1.4L13 14.4V21h-2v-6.6l-4.7 4.7-1.4-1.4L9.6 13H3v-2h6.6L4.9 6.3l1.4-1.4L11 9.6V3z"/>',
    },
    {
        id: 'github',
        name: 'GitHub',
        url: 'https://github.com',
        bg: '#18181B',
        fg: '#FFFFFF',
        svg: '<path d="M8.7 16.7 4 12l4.7-4.7 1.4 1.4L6.8 12l3.3 3.3-1.4 1.4zm6.6 0-1.4-1.4 3.3-3.3-3.3-3.3 1.4-1.4L20 12l-4.7 4.7zm-2.4 2.1-1.9-.5 2.1-13.1 1.9.5-2.1 13.1z"/>',
    },
    {
        id: 'x',
        name: 'X',
        url: 'https://x.com',
        bg: '#09090B',
        fg: '#FFFFFF',
        svg: '<path d="M17.6 3h3l-6.6 7.5L21.7 21h-6.1l-4.8-6.2L5.4 21h-3l7-8L2 3h6.2l4.3 5.7L17.6 3zm-1.1 16.2h1.7L7.3 4.7H5.5l11 14.5z"/>',
    },
    {
        id: 'wikipedia',
        name: 'Wikipedia',
        url: 'https://www.wikipedia.org',
        bg: '#FFFFFF',
        fg: '#1D1D1F',
        svg: '<text x="12" y="17.2" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="16" fill="currentColor">W</text>',
    },
    {
        id: 'ipcheck',
        name: 'IPLeak',
        url: 'https://ipleak.net',
        bg: '#4F46E5',
        fg: '#FFFFFF',
        svg: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm7.9 9h-3.1a15.3 15.3 0 0 0-1.4-5.2A8 8 0 0 1 19.9 11zM12 4.1c.9 1.2 2.1 3.7 2.5 6.9H9.5c.4-3.2 1.6-5.7 2.5-6.9zM4.1 13h3.1a15.3 15.3 0 0 0 1.4 5.2A8 8 0 0 1 4.1 13zm3.1-2H4.1a8 8 0 0 1 4.5-5.2A15.3 15.3 0 0 0 7.2 11zM12 19.9c-.9-1.2-2.1-3.7-2.5-6.9h5c-.4 3.2-1.6 5.7-2.5 6.9zM15.4 18.2a15.3 15.3 0 0 0 1.4-5.2h3.1a8 8 0 0 1-4.5 5.2z"/>',
    },
    {
        id: 'browserleaks',
        name: 'BrowserLeaks',
        url: 'https://browserleaks.com',
        bg: '#1E293B',
        fg: '#FFFFFF',
        svg: '<path d="M12 5C6.5 5 2 9.5 1 12c1 2.5 5.5 7 11 7s10-4.5 11-7c-1-2.5-5.5-7-11-7zm0 11.5A4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 0 1 0 9zm0-7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"/>',
    },
    {
        id: 'linuxdo',
        name: 'Pixelscan',
        url: 'https://pixelscan.net/fingerprint-check',
        bg: '#141416',
        fg: '#34D399',
        svg: '<path d="M12 3a9 9 0 0 1 9 9h-2a7 7 0 1 0-7 7v2a9 9 0 0 1 0-18zm0 4a5 5 0 0 1 5 5h-2a3 3 0 1 0-3 3v2a5 5 0 0 1 0-10z"/>',
    },
    {
        id: 'gmail',
        name: 'Gmail',
        url: 'https://mail.google.com',
        bg: '#FFFFFF',
        fg: '#EA4335',
        svg: '<path d="M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm0 2v.4l8 5.2 8-5.2V8l-8 5.2L4 8z"/>',
    },
    {
        id: 'reddit',
        name: 'Reddit',
        url: 'https://www.reddit.com',
        bg: '#F97316',
        fg: '#FFFFFF',
        svg: '<text x="12" y="17.2" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="16" fill="currentColor">r</text>',
    },
    {
        id: 'yahoo',
        name: 'Yahoo',
        url: 'https://www.yahoo.com',
        bg: '#6D28D9',
        fg: '#FFFFFF',
        svg: '<text x="12" y="15" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="6.4" fill="currentColor">yahoo!</text>',
    },
    {
        id: 'telegram',
        name: 'Telegram',
        url: 'https://web.telegram.org',
        bg: '#2AABEE',
        fg: '#FFFFFF',
        svg: '<path d="M20.6 4.7 3.3 11.4c-.9.4-.9 1.6.1 1.9l4.4 1.4 1.7 5.2c.3.8 1.3 1 1.8.3l2.5-3 4.3 3.2c.7.5 1.7.1 1.9-.7l2.5-13.2c.2-1-.7-1.9-1.9-1.8zM9.2 14l8.8-5.4-6.9 6.6-.4 3-1.5-4.2z"/>',
    },
];

/**
 * Render a 100% offline, zero-extension, zero-JS-hook Safari-style Mirage start page.
 * Works identically in Fingerprint Chromium and Camoufox (Firefox).
 * @param {{
 *   profileId?: string,
 *   profileName?: string,
 *   mode?: 'persistent' | 'ephemeral',
 *   browserEngine?: 'fingerprint-chromium' | 'camoufox' | 'system-chrome',
 *   proxyName?: string,
 *   subscriptionName?: string,
 *   proxyProtocol?: string,
 *   exitIp?: string,
 *   language?: string,
 *   timezone?: string,
 *   shieldCount?: number,
 *   hasProxy?: boolean,
 *   fingerprintSummary?: string,
 *   locale?: 'zh-CN' | 'en-US',
 * }} [options]
 * @returns {string}
 */
export function renderStartPageHtml({
    profileId = '',
    profileName = 'Mirage',
    mode = 'persistent',
    browserEngine = 'fingerprint-chromium',
    proxyName = '',
    subscriptionName = '',
    proxyProtocol = '',
    exitIp = '',
    language = '',
    timezone = '',
    shieldCount = 5,
    hasProxy = false,
    fingerprintSummary = '',
    locale = 'zh-CN',
} = {}) {
    const isEn = locale === 'en-US';
    const isCamoufox = browserEngine === 'camoufox';
    const safeName = String(profileName || 'Mirage').trim() || 'Mirage';
    const initial = getProfileInitial(safeName);
    const { hex: accentHex } = resolveProfileThemeColor(profileId, safeName);

    const engineLabel = isCamoufox
        ? 'Camoufox (Firefox)'
        : 'Fingerprint Chromium';
    const modeLabel =
        mode === 'ephemeral'
            ? isEn
                ? 'Ephemeral profile'
                : '临时环境'
            : isEn
              ? 'Persistent profile'
              : '持久环境';

    const networkTitle = hasProxy
        ? subscriptionName
            ? isEn
                ? `Subscription "${subscriptionName}" · ${proxyName || 'Node'}`
                : `订阅「${subscriptionName}」节点「${proxyName || '已绑定'}」`
            : proxyName
              ? isEn
                  ? `Proxy "${proxyName}"`
                  : `独立代理「${proxyName}」`
              : isEn
                ? 'Proxy enabled'
                : '已启用代理通道'
        : isEn
          ? 'Direct connection (no proxy)'
          : '本机直连（不经过代理）';

    const langDisplay = language || (isEn ? 'System' : '跟随系统');
    const tzDisplay = timezone || (isEn ? 'System' : '跟随系统');
    const networkSub = [
        `${isEn ? 'Lang' : '语言'}: ${langDisplay}`,
        `${isEn ? 'TZ' : '时区'}: ${tzDisplay}`,
        exitIp ? `IP: ${exitIp}` : '',
    ]
        .filter(Boolean)
        .join(' · ');

    const clampedShields = Number.isFinite(shieldCount)
        ? Math.max(0, Math.min(5, Math.trunc(shieldCount)))
        : 5;

    const privacyTitle = isCamoufox
        ? isEn
            ? 'Camoufox Native Protection'
            : 'Camoufox 原生保护'
        : isEn
          ? `${clampedShields} Native Shields Active`
          : `${clampedShields} 项原生保护`;

    const privacyDesc = isCamoufox
        ? isEn
            ? 'Firefox 159 Gecko C++ engine-level anti-fingerprint shields active'
            : 'Firefox 159 Gecko C++ 原生防指纹护盾已启用'
        : isEn
          ? 'Fingerprint Chromium C++ native shields keep cross-restart identity stable'
          : 'Fingerprint Chromium C++ 原生防指纹护盾已阻止跨站追踪器剖析此环境';

    const sandboxTitle = isEn ? 'Isolated Sandbox' : '独立沙盒';
    const sandboxDesc = hasProxy
        ? isEn
            ? 'Isolated profile directory · Fail-Closed proxy blocking active'
            : '独立数据沙盒 · 零扩展零注入 · 代理断连阻断（Fail-Closed）'
        : isEn
          ? 'Isolated profile directory · Zero extensions and zero script injection'
          : '独立数据沙盒 · 零扩展零脚本注入 · 独立 Cookie 与存储';

    const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${accentHex}"/><text x="32" y="42" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif" font-size="30" font-weight="700" fill="#fff">${escapeHtml(initial)}</text></svg>`;
    const faviconDataUri = `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`;

    const pageData = {
        locale,
        profileName: safeName,
        modeLabel,
        engineLabel,
        networkTitle,
        proxyProtocol: proxyProtocol ? proxyProtocol.toUpperCase() : '',
        exitIp,
        language: langDisplay,
        timezone: tzDisplay,
        hasProxy,
        fingerprintSummary: fingerprintSummary || engineLabel,
        defaultFavorites: DEFAULT_FAVORITES,
    };

    const labels = {
        favorites: isEn ? 'Favorites' : '个人收藏',
        add: isEn ? 'Add +' : '添加 +',
        suggestions: isEn ? 'Suggestions' : '建议',
        fromShield: isEn ? 'From Mirage Shield ›' : '来自 Mirage 环境护盾 ›',
        checkExit: isEn ? 'Check exit IP ›' : '点击检测出口 IP ›',
        quickSub: isEn
            ? 'claude.ai · Quick AI workspace'
            : 'claude.ai · AI 账号快捷入口',
        openClaude: isEn ? 'Open claude.ai ›' : '前往 claude.ai ›',
        privacyReport: isEn ? 'Privacy Report' : '隐私报告',
        edit: isEn ? 'Edit' : '编辑',
        done: isEn ? 'Done' : '完成',
        reset: isEn ? 'Reset defaults' : '恢复默认',
        addTitle: isEn ? 'Add Favorite' : '添加收藏',
        namePlaceholder: isEn ? 'Site name' : '网站名称',
        urlPlaceholder: 'https://example.com',
        cancel: isEn ? 'Cancel' : '取消',
        save: isEn ? 'Add' : '添加',
        sheetTitle: isEn ? 'Profile Identity' : '环境信息',
        close: isEn ? 'Close' : '关闭',
        checkFingerprint: isEn ? 'Open Pixelscan check ›' : '前往 Pixelscan 检测指纹 ›',
        invalidUrl: isEn
            ? 'Enter a valid http or https URL'
            : '请输入有效的 http 或 https 网址',
    };

    return `<!doctype html>
<html lang="${isEn ? 'en' : 'zh-CN'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(safeName)} · Mirage</title>
<link rel="icon" type="image/svg+xml" href="${faviconDataUri}">
<style>
  :root {
    --bg: #f5f5f7;
    --surface: #ffffff;
    --surface-soft: #f1f2f5;
    --text: #1d1d1f;
    --text-muted: #6e6e73;
    --border: rgba(0, 0, 0, 0.06);
    --shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 6px 20px rgba(0, 0, 0, 0.04);
    --pill-bg: #f0f1f4;
    --pill-hover: #e5e7eb;
    --accent: ${accentHex};
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #16161a;
      --surface: #212126;
      --surface-soft: #2a2a31;
      --text: #f5f5f7;
      --text-muted: #a1a1aa;
      --border: rgba(255, 255, 255, 0.08);
      --shadow: 0 2px 14px rgba(0, 0, 0, 0.32);
      --pill-bg: #2c2c34;
      --pill-hover: #3a3a45;
    }
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .page {
    max-width: 960px;
    margin: 0 auto;
    padding: 54px 28px 84px;
  }
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0 0 16px;
  }
  .section-title {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.015em;
  }
  .text-btn {
    border: 0;
    background: transparent;
    color: var(--text-muted);
    font-size: 13px;
    font-weight: 500;
    padding: 6px 10px;
    border-radius: 999px;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;
  }
  .text-btn:hover {
    background: var(--pill-bg);
    color: var(--text);
  }
  .fav-grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 20px 14px;
    margin-bottom: 44px;
  }
  @media (max-width: 820px) {
    .fav-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
  .fav-item {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-decoration: none;
    color: inherit;
    min-width: 0;
  }
  .fav-tile {
    width: 72px;
    height: 72px;
    border-radius: 18px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: var(--shadow);
    border: 1px solid var(--border);
    transition: transform 0.16s ease, box-shadow 0.16s ease;
  }
  .fav-item:hover .fav-tile {
    transform: translateY(-2px);
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.08), 0 12px 24px rgba(0, 0, 0, 0.06);
  }
  .fav-tile svg {
    width: 34px;
    height: 34px;
    fill: currentColor;
  }
  .fav-label {
    font-size: 12px;
    color: var(--text-muted);
    max-width: 84px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: center;
  }
  .fav-remove {
    display: none;
    position: absolute;
    top: -6px;
    right: 6px;
    width: 20px;
    height: 20px;
    border-radius: 999px;
    border: 0;
    background: #ef4444;
    color: #fff;
    font-size: 13px;
    line-height: 20px;
    padding: 0;
    cursor: pointer;
    box-shadow: 0 2px 6px rgba(0,0,0,0.22);
  }
  body.editing .fav-remove { display: block; }
  .suggest-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
    margin-bottom: 44px;
  }
  @media (max-width: 760px) {
    .suggest-grid { grid-template-columns: 1fr; }
  }
  .suggest-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 18px;
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .icon-box {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 20px;
    font-weight: 700;
    flex-shrink: 0;
  }
  .card-title {
    margin: 0;
    font-size: 14.5px;
    font-weight: 700;
    line-height: 1.35;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .card-sub {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pill-btn {
    margin-top: auto;
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 6px 12px;
    border-radius: 999px;
    border: 0;
    background: var(--pill-bg);
    color: var(--text-muted);
    font-size: 12px;
    font-weight: 500;
    text-decoration: none;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;
  }
  .pill-btn:hover {
    background: var(--pill-hover);
    color: var(--text);
  }
  .privacy-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 18px;
    box-shadow: var(--shadow);
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  @media (max-width: 720px) {
    .privacy-card { grid-template-columns: 1fr; }
  }
  .privacy-left {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 6px 8px;
  }
  .shield-icon {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    color: #22c55e;
  }
  .privacy-right {
    background: var(--surface-soft);
    border-radius: 12px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .privacy-title {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
  }
  .privacy-desc {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.45;
  }
  .fab-wrap {
    position: fixed;
    right: 22px;
    bottom: 20px;
    display: flex;
    gap: 8px;
  }
  .fab {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow);
    border-radius: 999px;
    padding: 8px 16px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease;
  }
  .fab:hover { background: var(--pill-hover); }
  #reset-btn { display: none; }
  body.editing #reset-btn { display: inline-flex; }
  .backdrop {
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.32);
    backdrop-filter: blur(4px);
    align-items: center;
    justify-content: center;
    padding: 20px;
    z-index: 50;
  }
  .backdrop.open { display: flex; }
  .dialog {
    width: 100%;
    max-width: 400px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 20px;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.22);
  }
  .dialog h3 {
    margin: 0 0 14px;
    font-size: 16px;
  }
  .field {
    width: 100%;
    height: 36px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface-soft);
    color: var(--text);
    padding: 0 12px;
    font-size: 13px;
    margin-bottom: 10px;
    outline: none;
  }
  .dialog-err {
    color: #ef4444;
    font-size: 12px;
    min-height: 16px;
    margin-bottom: 8px;
  }
  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
  }
  .btn-primary {
    border: 0;
    background: #2563eb;
    color: #fff;
    padding: 8px 16px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-secondary {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    padding: 8px 16px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  .kv-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--border);
    font-size: 12.5px;
  }
  .kv-row:last-of-type { border-bottom: 0; }
  .kv-key { color: var(--text-muted); flex-shrink: 0; }
  .kv-val { text-align: right; font-weight: 500; word-break: break-all; }
</style>
</head>
<body>
  <main class="page">
    <section>
      <div class="section-head">
        <h2 class="section-title">${escapeHtml(labels.favorites)}</h2>
        <button type="button" id="add-fav-btn" class="text-btn">${escapeHtml(labels.add)}</button>
      </div>
      <div id="fav-grid" class="fav-grid"></div>
    </section>

    <section>
      <div class="section-head">
        <h2 class="section-title">${escapeHtml(labels.suggestions)}</h2>
      </div>
      <div class="suggest-grid">
        <article class="suggest-card">
          <div class="icon-box" style="background:${accentHex}">${escapeHtml(initial)}</div>
          <div>
            <h3 class="card-title">${escapeHtml(safeName)}</h3>
            <p class="card-sub">${escapeHtml(modeLabel)} · ${escapeHtml(engineLabel)}</p>
          </div>
          <button type="button" id="open-profile-sheet" class="pill-btn">${escapeHtml(labels.fromShield)}</button>
        </article>

        <article class="suggest-card">
          <div class="icon-box" style="background:#3B82F6">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm7.9 9h-3.1a15.3 15.3 0 0 0-1.4-5.2A8 8 0 0 1 19.9 11zM12 4.1c.9 1.2 2.1 3.7 2.5 6.9H9.5c.4-3.2 1.6-5.7 2.5-6.9zM4.1 13h3.1a15.3 15.3 0 0 0 1.4 5.2A8 8 0 0 1 4.1 13zm3.1-2H4.1a8 8 0 0 1 4.5-5.2A15.3 15.3 0 0 0 7.2 11zM12 19.9c-.9-1.2-2.1-3.7-2.5-6.9h5c-.4 3.2-1.6 5.7-2.5 6.9zM15.4 18.2a15.3 15.3 0 0 0 1.4-5.2h3.1a8 8 0 0 1-4.5 5.2z"/>
            </svg>
          </div>
          <div>
            <h3 class="card-title">${escapeHtml(networkTitle)}</h3>
            <p class="card-sub">${escapeHtml(networkSub)}</p>
          </div>
          <a href="https://ipleak.net/" class="pill-btn">${escapeHtml(labels.checkExit)}</a>
        </article>

        <article class="suggest-card">
          <div class="icon-box" style="background:#C87846">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M11 3h2v6.6l4.7-4.7 1.4 1.4L14.4 11H21v2h-6.6l4.7 4.7-1.4 1.4L13 14.4V21h-2v-6.6l-4.7 4.7-1.4-1.4L9.6 13H3v-2h6.6L4.9 6.3l1.4-1.4L11 9.6V3z"/>
            </svg>
          </div>
          <div>
            <h3 class="card-title">Claude</h3>
            <p class="card-sub">${escapeHtml(labels.quickSub)}</p>
          </div>
          <a href="https://claude.ai" class="pill-btn">${escapeHtml(labels.openClaude)}</a>
        </article>
      </div>
    </section>

    <section>
      <div class="section-head">
        <h2 class="section-title">${escapeHtml(labels.privacyReport)}</h2>
      </div>
      <div class="privacy-card">
        <div class="privacy-left">
          <svg class="shield-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2 4 5v6.1c0 5 3.4 9.6 8 10.9 4.6-1.3 8-5.9 8-10.9V5l-8-3zm0 2.2 6 2.2v4.7c0 4-2.5 7.6-6 8.8V4.2z"/>
          </svg>
          <div>
            <p class="privacy-title">${escapeHtml(privacyTitle)}</p>
            <p class="privacy-desc">${escapeHtml(privacyDesc)}</p>
          </div>
        </div>
        <div class="privacy-right">
          <p class="privacy-title">${escapeHtml(sandboxTitle)}</p>
          <p class="privacy-desc">${escapeHtml(sandboxDesc)}</p>
        </div>
      </div>
    </section>
  </main>

  <div class="fab-wrap">
    <button type="button" id="reset-btn" class="fab">${escapeHtml(labels.reset)}</button>
    <button type="button" id="edit-btn" class="fab">${escapeHtml(labels.edit)}</button>
  </div>

  <div id="add-backdrop" class="backdrop" role="dialog" aria-modal="true">
    <div class="dialog">
      <h3>${escapeHtml(labels.addTitle)}</h3>
      <input id="fav-name-input" class="field" type="text" placeholder="${escapeHtml(labels.namePlaceholder)}" maxlength="40">
      <input id="fav-url-input" class="field" type="url" placeholder="${escapeHtml(labels.urlPlaceholder)}" spellcheck="false">
      <div id="fav-error" class="dialog-err"></div>
      <div class="dialog-actions">
        <button type="button" id="fav-cancel" class="btn-secondary">${escapeHtml(labels.cancel)}</button>
        <button type="button" id="fav-save" class="btn-primary">${escapeHtml(labels.save)}</button>
      </div>
    </div>
  </div>

  <div id="profile-backdrop" class="backdrop" role="dialog" aria-modal="true">
    <div class="dialog">
      <h3>${escapeHtml(labels.sheetTitle)}</h3>
      <div class="kv-row"><span class="kv-key">${isEn ? 'Profile' : '环境'}</span><span class="kv-val">${escapeHtml(safeName)}</span></div>
      <div class="kv-row"><span class="kv-key">${isEn ? 'Engine' : '内核'}</span><span class="kv-val">${escapeHtml(engineLabel)}</span></div>
      <div class="kv-row"><span class="kv-key">${isEn ? 'Network' : '网络'}</span><span class="kv-val">${escapeHtml(networkTitle)}</span></div>
      <div class="kv-row"><span class="kv-key">${isEn ? 'Language' : '语言'}</span><span class="kv-val">${escapeHtml(langDisplay)}</span></div>
      <div class="kv-row"><span class="kv-key">${isEn ? 'Timezone' : '时区'}</span><span class="kv-val">${escapeHtml(tzDisplay)}</span></div>
      <div class="kv-row"><span class="kv-key">${isEn ? 'Device' : '规格'}</span><span class="kv-val">${escapeHtml(fingerprintSummary || engineLabel)}</span></div>
      <div class="dialog-actions" style="margin-top:16px">
        <a href="https://pixelscan.net/fingerprint-check" class="btn-secondary" style="text-decoration:none">${escapeHtml(labels.checkFingerprint)}</a>
        <button type="button" id="profile-close" class="btn-primary">${escapeHtml(labels.close)}</button>
      </div>
    </div>
  </div>

<script>
(() => {
  const DATA = ${escapeJsonForScript(pageData)};
  const KEY = 'mirage.startpage.favorites.v1';
  const grid = document.getElementById('fav-grid');
  const editBtn = document.getElementById('edit-btn');
  const resetBtn = document.getElementById('reset-btn');
  const addBtn = document.getElementById('add-fav-btn');
  const addBackdrop = document.getElementById('add-backdrop');
  const nameInput = document.getElementById('fav-name-input');
  const urlInput = document.getElementById('fav-url-input');
  const errEl = document.getElementById('fav-error');
  const profileBackdrop = document.getElementById('profile-backdrop');
  const FALLBACK_COLORS = ['#3B82F6', '#8B5CF6', '#EC4899', '#F97316', '#14B8A6', '#06B6D4', '#10B981', '#6366F1'];

  function loadFavs() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return DATA.defaultFavorites.slice();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DATA.defaultFavorites.slice();
    } catch {
      return DATA.defaultFavorites.slice();
    }
  }

  function saveFavs(items) {
    try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {}
  }

  let favs = loadFavs();

  function render() {
    grid.innerHTML = '';
    favs.forEach((item, index) => {
      const wrap = document.createElement('div');
      wrap.className = 'fav-item';

      const link = document.createElement('a');
      link.className = 'fav-item';
      link.href = item.url;
      link.title = item.name;

      const tile = document.createElement('div');
      tile.className = 'fav-tile';
      tile.style.background = item.bg || FALLBACK_COLORS[index % FALLBACK_COLORS.length];
      tile.style.color = item.fg || '#FFFFFF';

      if (item.svg) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.innerHTML = item.svg;
        tile.appendChild(svg);
      } else {
        tile.style.fontSize = '24px';
        tile.style.fontWeight = '700';
        tile.textContent = (Array.from(String(item.name || '?'))[0] || '?').toUpperCase();
      }

      const label = document.createElement('span');
      label.className = 'fav-label';
      label.textContent = item.name;

      link.appendChild(tile);
      link.appendChild(label);
      wrap.appendChild(link);

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'fav-remove';
      rm.textContent = '×';
      rm.setAttribute('aria-label', 'Remove ' + item.name);
      rm.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        favs = favs.filter((_, idx) => idx !== index);
        saveFavs(favs);
        render();
      });
      wrap.appendChild(rm);
      grid.appendChild(wrap);
    });
  }

  editBtn.addEventListener('click', () => {
    const editing = document.body.classList.toggle('editing');
    editBtn.textContent = editing ? ${JSON.stringify(labels.done)} : ${JSON.stringify(labels.edit)};
  });

  resetBtn.addEventListener('click', () => {
    favs = DATA.defaultFavorites.slice();
    saveFavs(favs);
    render();
  });

  addBtn.addEventListener('click', () => {
    errEl.textContent = '';
    nameInput.value = '';
    urlInput.value = '';
    addBackdrop.classList.add('open');
    nameInput.focus();
  });

  document.getElementById('fav-cancel').addEventListener('click', () => {
    addBackdrop.classList.remove('open');
  });

  document.getElementById('fav-save').addEventListener('click', () => {
    const title = nameInput.value.trim();
    const rawUrl = urlInput.value.trim();
    let parsed;
    try {
      parsed = new URL(/^https?:\\/\\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error();
    } catch {
      errEl.textContent = ${JSON.stringify(labels.invalidUrl)};
      return;
    }
    const finalName = title || parsed.hostname.replace(/^www\\./, '');
    favs.push({
      id: 'custom-' + Date.now(),
      name: finalName,
      url: parsed.toString(),
      bg: FALLBACK_COLORS[favs.length % FALLBACK_COLORS.length],
      fg: '#FFFFFF',
    });
    saveFavs(favs);
    render();
    addBackdrop.classList.remove('open');
  });

  document.getElementById('open-profile-sheet').addEventListener('click', () => {
    profileBackdrop.classList.add('open');
  });
  document.getElementById('profile-close').addEventListener('click', () => {
    profileBackdrop.classList.remove('open');
  });
  addBackdrop.addEventListener('click', (e) => { if (e.target === addBackdrop) addBackdrop.classList.remove('open'); });
  profileBackdrop.addEventListener('click', (e) => { if (e.target === profileBackdrop) profileBackdrop.classList.remove('open'); });

  render();
})();
</script>
</body>
</html>
`;
}
