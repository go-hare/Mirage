import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { APP_VERSION } from '../apps/desktop/src/domain/appVersion.js';
import {
    buildReleasePayloadFromTagAndSums,
    isNewerMirageRelease,
    normalizeGitHubAssetName,
    parseLatestReleaseTagFromLocation,
    parseSha256Sums,
    selectPlatformReleaseAsset,
} from '../apps/desktop/src/domain/updateAssetPolicy.js';

const REPO_URL = 'https://github.com/go-hare/Mirage';

test('the standalone Electron fallback reports the packaged Mirage version', () => {
    const metadata = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.equal(APP_VERSION, metadata.version);
});

test('Mirage compares releases within the new product line after the version reset', () => {
    const legacy = { name: 'LegacyApp.Setup.1.8.2.exe', browser_download_url: REPO_URL + '/legacy' };
    const mirage = { name: 'Mirage.Setup.0.18.3.exe', browser_download_url: REPO_URL + '/current' };
    assert.equal(isNewerMirageRelease('0.18.2', 'v1.8.2', [legacy]), false);
    assert.equal(isNewerMirageRelease('0.18.2', 'v0.18.2', [mirage]), false);
    assert.equal(isNewerMirageRelease('0.18.2', 'v0.18.3', [mirage]), true);
    assert.equal(isNewerMirageRelease('0.18.2', 'v1.0.0', [{ ...mirage, name: 'Mirage.Setup.1.0.0.exe' }]), true);
    assert.equal(selectPlatformReleaseAsset([legacy], 'win32', 'x64').installer, null);
    assert.equal(selectPlatformReleaseAsset([legacy, mirage], 'win32', 'x64').installer.name, mirage.name);
});
const SAMPLE_SUMS = [
    '561747a4203c85702dc34b9eb6293f1efdd8061fe25315f9a55bfd685c41ac7e  Mirage Setup 0.18.3.exe',
    '957777e58f358a6e65ae0661487191a5afe594ec3e7f0d21cfe3eea2fe6ddb91  Mirage-0.18.3-arm64.dmg',
    'dde2b0e7ad86d8493b5da823d0935424a7436d5041c7e2087c0559087ee9da20  Mirage-0.18.3.AppImage',
    'c68c5528395843861fb30f7284865c359a14d7bc314fd2bcf7bc31f585de3357  mirage_0.18.3_amd64.deb',
].join('\n');

test('parseLatestReleaseTagFromLocation extracts official release tags and rejects untrusted redirects', () => {
    const parsed = parseLatestReleaseTagFromLocation(
        'https://github.com/go-hare/Mirage/releases/tag/v0.18.3',
        REPO_URL,
    );
    assert.deepEqual(parsed, {
        tagName: 'v0.18.3',
        releaseUrl: 'https://github.com/go-hare/Mirage/releases/tag/v0.18.3',
    });

    assert.throws(
        () =>
            parseLatestReleaseTagFromLocation(
                'https://evil.example/go-hare/Mirage/releases/tag/v0.18.3',
                REPO_URL,
            ),
        /非官方/,
    );
    assert.throws(
        () =>
            parseLatestReleaseTagFromLocation(
                'https://github.com/go-hare/Mirage/releases',
                REPO_URL,
            ),
        /标签/,
    );
});

test('parseSha256Sums matches both exact names and GitHub dot-normalized Windows installer names', () => {
    assert.equal(
        normalizeGitHubAssetName('./Mirage Setup 0.18.3.exe'),
        'Mirage.Setup.0.18.3.exe',
    );
    assert.equal(
        parseSha256Sums(SAMPLE_SUMS, 'Mirage Setup 0.18.3.exe'),
        '561747a4203c85702dc34b9eb6293f1efdd8061fe25315f9a55bfd685c41ac7e',
    );
    assert.equal(
        parseSha256Sums(SAMPLE_SUMS, 'Mirage.Setup.0.18.3.exe'),
        '561747a4203c85702dc34b9eb6293f1efdd8061fe25315f9a55bfd685c41ac7e',
    );
});

test('buildReleasePayloadFromTagAndSums reconstructs verifiable multi-platform assets when GitHub API is rate-limited', () => {
    const payload = buildReleasePayloadFromTagAndSums({
        repoUrl: REPO_URL,
        tagName: 'v0.18.3',
        sumsText: SAMPLE_SUMS,
    });
    assert.equal(payload.tag_name, 'v0.18.3');
    assert.equal(
        payload.html_url,
        'https://github.com/go-hare/Mirage/releases/tag/v0.18.3',
    );

    const win = selectPlatformReleaseAsset(payload.assets, 'win32', 'x64');
    assert.equal(win.installer?.name, 'Mirage.Setup.0.18.3.exe');
    assert.equal(
        win.installer?.downloadUrl,
        'https://github.com/go-hare/Mirage/releases/download/v0.18.3/Mirage.Setup.0.18.3.exe',
    );
    assert.equal(
        win.checksumAsset?.downloadUrl,
        'https://github.com/go-hare/Mirage/releases/download/v0.18.3/SHA256SUMS.txt',
    );
    assert.equal(
        parseSha256Sums(SAMPLE_SUMS, win.installer.name),
        '561747a4203c85702dc34b9eb6293f1efdd8061fe25315f9a55bfd685c41ac7e',
    );

    const mac = selectPlatformReleaseAsset(payload.assets, 'darwin', 'arm64');
    assert.equal(mac.installer?.name, 'Mirage-0.18.3-arm64.dmg');

    const linux = selectPlatformReleaseAsset(payload.assets, 'linux', 'x64');
    assert.equal(linux.installer?.name, 'Mirage-0.18.3.AppImage');
});
