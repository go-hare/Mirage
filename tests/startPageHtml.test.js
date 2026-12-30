import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    MIRAGE_STARTPAGE_FILENAME,
    renderStartPageHtml,
} from '../apps/desktop/src/domain/startPageHtml.js';
import {
    decideStartupUrlAction,
    normalizeStartupUrl,
} from '../apps/desktop/src/domain/startupUrlPolicy.js';
import { buildCamoufoxUserJs } from '../apps/desktop/src/domain/camoufoxConfig.js';
import { ensureStartPageBookmark } from '../apps/desktop/src/drivers/profileTemplateDriver.js';
import { writeNativeStealthPreferences } from '../apps/desktop/src/drivers/nativePreferences.js';

test('renderStartPageHtml renders offline Safari-style page with zero external assets and escapes XSS', () => {
    const html = renderStartPageHtml({
        profileId: 'env-123',
        profileName: 'Shop <script>alert(1)</script>',
        mode: 'persistent',
        browserEngine: 'fingerprint-chromium',
        proxyName: 'JP-W01 <b>node</b>',
        subscriptionName: 'ikun',
        exitIp: '103.151.173.99',
        language: 'ja-JP',
        timezone: 'Asia/Tokyo',
        shieldCount: 5,
        hasProxy: true,
        fingerprintSummary: 'windows 15.0.0 · 6 核 · 1440 × 900',
        locale: 'zh-CN',
    });

    assert.equal(MIRAGE_STARTPAGE_FILENAME, 'mirage-startpage.html');
    assert.ok(html.includes('<title>Shop &lt;script&gt;alert(1)&lt;/script&gt; · Mirage</title>'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('<b>node</b>'));
    assert.ok(html.includes('data:image/svg+xml,'));
    assert.ok(html.includes('5 项原生保护'));
    assert.ok(html.includes('Fail-Closed'));
    assert.ok(html.includes('103.151.173.99'));
    // Zero external resources loaded on startpage open
    assert.ok(!/<img[^>]+src="https?:/i.test(html));
    assert.ok(!/<script[^>]+src="https?:/i.test(html));
    assert.ok(!/<link[^>]+href="https?:/i.test(html));
});

test('renderStartPageHtml renders Camoufox native protection and direct sandbox copy', () => {
    const html = renderStartPageHtml({
        profileId: 'cf-1',
        profileName: 'FF Main',
        browserEngine: 'camoufox',
        hasProxy: false,
        locale: 'zh-CN',
    });

    assert.ok(html.includes('Camoufox 原生保护'));
    assert.ok(html.includes('本机直连（不经过代理）'));
    assert.ok(html.includes('零扩展零脚本注入'));
});

test('startupUrlPolicy allows mirage-startpage.html and legacy mirage-startpage.html only', () => {
    const startPageUrl = 'file:///C:/data/env-1/mirage-startpage.html';
    const legacyUrl = 'file:///C:/data/env-1/mirage-startpage.html';
    assert.equal(
        normalizeStartupUrl(startPageUrl),
        'file:///c:/data/env-1/mirage-startpage.html',
    );
    assert.equal(
        normalizeStartupUrl(legacyUrl),
        'file:///c:/data/env-1/mirage-startpage.html',
    );
    assert.equal(normalizeStartupUrl('file:///C:/Windows/win.ini'), '');

    assert.deepEqual(
        decideStartupUrlAction(
            [{ targetId: 't1', type: 'page', url: startPageUrl }],
            startPageUrl,
        ),
        { action: 'skip', reason: 'already-open' },
    );

    assert.deepEqual(
        decideStartupUrlAction(
            [{ targetId: 't1', type: 'page', url: 'chrome://newtab/' }],
            startPageUrl,
        ),
        { action: 'navigate', targetId: 't1', url: startPageUrl },
    );
});

test('buildCamoufoxUserJs writes browser.startup.homepage when startPageUrl is provided', () => {
    const userJs = buildCamoufoxUserJs({
        startPageUrl: 'file:///C:/data/env-1/mirage-startpage.html',
    });
    assert.match(
        userJs,
        /user_pref\("browser\.startup\.homepage", "file:\/\/\/C:\/data\/env-1\/mirage-startpage\.html"\);/,
    );
});

test('ensureStartPageBookmark pins Mirage start page first, updates legacy entry, and preserves user bookmarks', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-bm-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const url = 'file:///C:/data/env-1/mirage-startpage.html';
    assert.equal(ensureStartPageBookmark(dir, url), true);
    assert.equal(ensureStartPageBookmark(dir, url), false);

    const bmPath = path.join(dir, 'Default', 'Bookmarks');
    const doc = JSON.parse(fs.readFileSync(bmPath, 'utf8'));
    assert.equal(doc.roots.bookmark_bar.children[0].name, 'Mirage 起始页');
    assert.equal(doc.roots.bookmark_bar.children[0].url, url);

    // Add a user bookmark and downgrade startpage entry to legacy mirage-startpage.html + stale checksum
    doc.checksum = 'stale-checksum';
    doc.roots.bookmark_bar.children[0].url =
        'file:///C:/data/env-1/mirage-startpage.html';
    doc.roots.bookmark_bar.children.push({
        id: '99',
        name: 'Example',
        type: 'url',
        url: 'https://example.com',
    });
    fs.writeFileSync(bmPath, JSON.stringify(doc, null, 2), 'utf8');

    assert.equal(
        ensureStartPageBookmark(dir, url, { title: 'Mirage Start Page' }),
        true,
    );
    const updated = JSON.parse(fs.readFileSync(bmPath, 'utf8'));
    assert.equal(updated.checksum, undefined);
    assert.equal(updated.roots.bookmark_bar.children.length, 2);
    assert.equal(updated.roots.bookmark_bar.children[0].name, 'Mirage Start Page');
    assert.equal(updated.roots.bookmark_bar.children[0].url, url);
    assert.equal(
        updated.roots.bookmark_bar.children[1].url,
        'https://example.com',
    );
});

test('writeNativeStealthPreferences shows bookmark bar without touching HMAC-protected homepage keys', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-pref-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    writeNativeStealthPreferences({
        dataDir: dir,
        startPageUrl: 'file:///C:/data/env-1/mirage-startpage.html',
    });

    const prefs = JSON.parse(
        fs.readFileSync(path.join(dir, 'Default', 'Preferences'), 'utf8'),
    );
    assert.equal(prefs.bookmark_bar?.show_on_all_tabs, true);
    assert.equal(prefs.homepage, undefined);
    assert.equal(prefs.homepage_is_newtabpage, undefined);
    assert.equal(prefs.browser?.show_home_button, undefined);
});
