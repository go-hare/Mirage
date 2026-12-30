import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    applyChromeProfileIdentityAndTheme,
    resolveProfileThemeColor,
} from '../apps/desktop/src/domain/profileThemeColor.js';
import { writeNativeStealthPreferences } from '../apps/desktop/src/drivers/nativePreferences.js';

function hashLikeAvatar(input) {
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) {
        hash = (hash * 31 + input.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) % 8;
}

test('resolveProfileThemeColor deterministically matches ProfileAvatar palette index', () => {
    const sampleIds = [
        '1fad9fb8-0000-4000-8000-000000000001',
        'alpha-profile',
        'beta-profile',
        'gamma-profile',
    ];
    for (const id of sampleIds) {
        const resolved = resolveProfileThemeColor(id, 'Ignored');
        assert.equal(resolved.index, hashLikeAvatar(id));
        assert.ok(/^#[0-9A-F]{6}$/i.test(resolved.hex));
        assert.ok(Number.isInteger(resolved.skColor));
        assert.ok(resolved.skColor < 0, 'SkColor must be signed 32-bit ARGB');
    }
});

test('applyChromeProfileIdentityAndTheme preserves custom theme extension', () => {
    const prefs = {
        extensions: { theme: { id: 'custom-theme-id' } },
        profile: { avatar_index: 26 },
    };
    const result = applyChromeProfileIdentityAndTheme(prefs, {
        profileId: 'id-1',
        profileName: 'US-Work',
    });
    assert.equal(result.themeApplied, false);
    assert.equal(prefs.profile.name, 'US-Work');
    assert.equal(prefs.profile.using_default_name, false);
    assert.equal(prefs.profile.avatar_index, 26);
    assert.equal(prefs.browser, undefined);
});

test('writeNativeStealthPreferences writes theme color and syncs Local State without clobbering password_manager', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-profile-theme-'));
    try {
        const expected = resolveProfileThemeColor('prof-42', 'JP-Main');
        writeNativeStealthPreferences({
            dataDir: tmpDir,
            enforceWebRTCFailClosed: true,
            language: 'ja-JP',
            profileId: 'prof-42',
            profileName: 'JP-Main',
        });

        const prefs = JSON.parse(
            fs.readFileSync(path.join(tmpDir, 'Default', 'Preferences'), 'utf8'),
        );
        assert.equal(prefs.profile.name, 'JP-Main');
        assert.equal(prefs.profile.using_default_name, false);
        assert.equal(prefs.browser.theme.user_color2, expected.skColor);
        assert.equal(prefs.browser.theme.color_variant2, 1);
        assert.equal(prefs.browser.theme.is_grayscale2, false);
        assert.equal(
            prefs.webrtc.ip_handling_policy,
            'disable_non_proxied_udp',
        );

        const localState = JSON.parse(
            fs.readFileSync(path.join(tmpDir, 'Local State'), 'utf8'),
        );
        assert.equal(localState.profile.info_cache.Default.name, 'JP-Main');
        assert.equal(
            localState.profile.info_cache.Default.is_using_default_name,
            false,
        );
        assert.equal(
            localState.profile.info_cache.Default.profile_color_seed,
            expected.skColor,
        );
        if (process.platform === 'win32') {
            assert.equal(localState.password_manager.os_password_blank, false);
        }
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
