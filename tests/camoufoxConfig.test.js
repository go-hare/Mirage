import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildCamoufoxConfig,
    buildCamoufoxLaunchArgs,
    buildCamoufoxUserJs,
    encodeCamouConfigEnv,
} from '../apps/desktop/src/domain/camoufoxConfig.js';
import {
    assertAllowedCamoufoxRelease,
    getAllowedCamoufoxReleases,
    getKernelUpdateSummary,
} from '../apps/desktop/src/domain/kernelPolicy.js';
import { evaluateEnvironmentHealth } from '../apps/desktop/src/domain/healthCheck.js';
import { evaluateLaunchConsistency } from '../apps/desktop/src/domain/launchGuard.js';
import { normalizeBrowserEngine } from '../apps/desktop/src/domain/fingerprintProfile.js';

test('normalizeBrowserEngine accepts camoufox', () => {
    assert.equal(normalizeBrowserEngine('camoufox'), 'camoufox');
});

test('buildCamoufoxConfig builds coherent MaskConfig without overriding Firefox UA/WebGL', () => {
    const cfg = buildCamoufoxConfig({
        fingerprintConfig: {
            hardwareConcurrency: 8,
            windowSize: { width: 1440, height: 900 },
        },
        effectiveTimezone: 'Asia/Tokyo',
        effectiveLanguage: 'ja-JP',
        exitInfo: {
            ip: '103.151.173.99',
            latitude: 35.6764,
            longitude: 139.65,
        },
        autoMatchGeolocation: true,
        proxyAddress: 'http://127.0.0.1:10801',
    });

    assert.equal(cfg.timezone, 'Asia/Tokyo');
    assert.equal(cfg['locale:language'], 'ja');
    assert.equal(cfg['locale:region'], 'JP');
    assert.equal(cfg['locale:all'], 'ja-JP, ja');
    assert.equal(cfg['headers.Accept-Language'], 'ja-JP,ja;q=0.9');
    assert.equal(cfg['geolocation:latitude'], 35.6764);
    assert.equal(cfg['geolocation:longitude'], 139.65);
    assert.equal(cfg['geolocation:accuracy'], 50);
    assert.equal(cfg['webrtc:ipv4'], '103.151.173.99');
    assert.equal(cfg['navigator.hardwareConcurrency'], 8);
    assert.equal(cfg['window.outerWidth'], 1440);
    assert.equal(cfg['window.outerHeight'], 900);
    assert.equal('navigator.userAgent' in cfg, false);
    assert.equal('webGl:renderer' in cfg, false);
});

test('buildCamoufoxConfig omits geolocation when autoMatchGeolocation is false and maps IPv6', () => {
    const cfg = buildCamoufoxConfig({
        effectiveLanguage: 'en',
        exitInfo: {
            ip: '2a12:e100:21::1',
            latitude: 35.67,
            longitude: 139.65,
        },
        autoMatchGeolocation: false,
        proxyAddress: 'socks5://127.0.0.1:1080',
    });

    assert.equal(cfg['locale:language'], 'en');
    assert.equal('locale:region' in cfg, false);
    assert.equal('geolocation:latitude' in cfg, false);
    assert.equal(cfg['webrtc:ipv6'], '2a12:e100:21::1');
});

test('encodeCamouConfigEnv chunks payloads across CAMOU_CONFIG_1..N and round-trips', () => {
    const big = {
        timezone: 'Asia/Tokyo',
        note: 'x'.repeat(2500),
    };
    const env = encodeCamouConfigEnv(big, 1000);
    assert.deepEqual(Object.keys(env), [
        'CAMOU_CONFIG_1',
        'CAMOU_CONFIG_2',
        'CAMOU_CONFIG_3',
    ]);
    const joined =
        env.CAMOU_CONFIG_1 + env.CAMOU_CONFIG_2 + env.CAMOU_CONFIG_3;
    assert.deepEqual(JSON.parse(joined), big);
    assert.deepEqual(encodeCamouConfigEnv({}), {});
});

test('buildCamoufoxUserJs enforces Fail-Closed proxy routing, DoH off, and WebRTC lock', () => {
    const httpJs = buildCamoufoxUserJs({
        proxyAddress: 'http://127.0.0.1:12345',
        effectiveLanguage: 'ja-JP',
    });
    assert.match(httpJs, /user_pref\("intl\.accept_languages", "ja-JP"\);/);
    assert.match(httpJs, /user_pref\("network\.proxy\.type", 1\);/);
    assert.match(httpJs, /user_pref\("network\.proxy\.http", "127\.0\.0\.1"\);/);
    assert.match(httpJs, /user_pref\("network\.proxy\.http_port", 12345\);/);
    assert.match(httpJs, /user_pref\("network\.proxy\.ssl", "127\.0\.0\.1"\);/);
    assert.match(httpJs, /user_pref\("network\.trr\.mode", 5\);/);
    assert.match(httpJs, /user_pref\("network\.proxy\.socks_remote_dns", true\);/);
    assert.match(
        httpJs,
        /user_pref\("media\.peerconnection\.ice\.proxy_only_if_behind_proxy", true\);/,
    );

    const socksJs = buildCamoufoxUserJs({
        proxyAddress: 'socks5://127.0.0.1:10808',
    });
    assert.match(socksJs, /user_pref\("network\.proxy\.socks", "127\.0\.0\.1"\);/);
    assert.match(socksJs, /user_pref\("network\.proxy\.socks_port", 10808\);/);
    assert.match(socksJs, /user_pref\("network\.proxy\.socks_version", 5\);/);

    const directJs = buildCamoufoxUserJs({ proxyAddress: '' });
    assert.match(directJs, /user_pref\("network\.proxy\.type", 0\);/);
});

test('buildCamoufoxLaunchArgs uses isolated Firefox profile and -no-remote', () => {
    assert.deepEqual(
        buildCamoufoxLaunchArgs({
            profileDir: 'C:\\data\\env-1',
            startupUrl: 'https://example.com',
        }),
        ['-profile', 'C:\\data\\env-1', '-no-remote', 'https://example.com'],
    );
});

test('kernelPolicy exposes curated Camoucat v159.0-beta.48 with official SHA-256', () => {
    const releases = getAllowedCamoufoxReleases('win32', 'x64');
    assert.ok(releases.length >= 1);
    const v159 = assertAllowedCamoufoxRelease('159.0-beta.48', 'win32', 'x64');
    assert.equal(v159.firefoxMajor, 159);
    assert.match(v159.sha256, /^[a-f0-9]{64}$/);
    assert.match(
        v159.downloadUrl,
        /^https:\/\/github\.com\/daijro\/camoucat\/releases\/download\/v159\.0-beta\.48\//,
    );
    const summary = getKernelUpdateSummary({
        installedKernels: [],
        installedSingbox: [],
        installedCamoufox: [],
    });
    assert.equal(summary.updateCount, 0);
    assert.equal(summary.camoufox.installedCount, 0);
});

test('healthCheck and launchGuard evaluate camoufox readiness accurately', () => {
    const missingGuard = evaluateLaunchConsistency({
        env: { id: 'c1', name: 'FF', browserEngine: 'camoufox' },
        hasFingerprintKernel: true,
        hasCamoufoxKernel: false,
    });
    assert.equal(missingGuard.ok, false);
    assert.ok(missingGuard.issues.some((i) => i.id === 'missing-kernel'));

    const missingHealth = evaluateEnvironmentHealth({
        env: { id: 'c1', name: 'FF', proxyId: 'p1', browserEngine: 'camoufox' },
        proxy: { id: 'p1', name: 'JP', status: 'running' },
        proxyAddress: 'http://127.0.0.1:10801',
        exitInfo: { ip: '103.151.173.99', countryCode: 'JP', timezone: 'Asia/Tokyo' },
        hasFingerprintKernel: true,
        hasCamoufoxKernel: false,
    });
    assert.equal(missingHealth.overall, 'fail');

    const readyHealth = evaluateEnvironmentHealth({
        env: { id: 'c1', name: 'FF', proxyId: 'p1', browserEngine: 'camoufox' },
        proxy: { id: 'p1', name: 'JP', status: 'running' },
        proxyAddress: 'http://127.0.0.1:10801',
        exitInfo: { ip: '103.151.173.99', countryCode: 'JP', timezone: 'Asia/Tokyo' },
        hasFingerprintKernel: true,
        hasCamoufoxKernel: true,
    });
    assert.equal(readyHealth.overall, 'pass');
    const byId = Object.fromEntries(readyHealth.items.map((i) => [i.id, i]));
    assert.equal(byId.webrtc.status, 'pass');
    assert.equal(byId.fingerprint.status, 'pass');
});
