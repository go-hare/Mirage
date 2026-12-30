import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';

const executable = process.argv[2];
if (!executable || !path.isAbsolute(executable)) {
    throw new Error('Usage: node scripts/verify-packaged-gui.mjs <absolute installed executable path>');
}
const executablePath = await realpath(executable);
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const tempParent = await realpath(tmpdir());
const fixture = await mkdtemp(path.join(tempParent, 'mirage-package-gui-'));
const userData = path.join(fixture, 'userData');
const profileName = 'Package acceptance workspace';

process.env.MIRAGE_USER_DATA = userData;
process.env.MIRAGE_TEST_PROFILE_ROOT = fixture;
process.env.SKIP_DOTENV = 'true';
process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.NODE_ENV = 'production';
delete process.env.ELECTRON_RUN_AS_NODE;

async function openPackagedWindow(check) {
    const app = await electron.launch({
        executablePath,
        args: [`--user-data-dir=${userData}`],
        chromiumSandbox: true,
        cwd: fixture,
        timeout: 45_000,
    });
    try {
        const identity = await app.evaluate(({ app }) => ({
            packaged: app.isPackaged,
            version: app.getVersion(),
            userData: app.getPath('userData'),
        }));
        assert.equal(identity.packaged, true);
        assert.equal(identity.version, version);
        assert.equal(await realpath(identity.userData), await realpath(userData));
        const window = await app.firstWindow({ timeout: 30_000 });
        window.setDefaultTimeout(15_000);
        await window.waitForFunction(() => Boolean(window.electronAPI?.settings));
        const needsSetup = await window.evaluate(() => window.electronAPI.settings.getSettings().then(settings => settings.initialSetupCompleted === false));
        if (needsSetup) {
            await window.getByTestId('initial-setup-skip').click();
            await window.getByTestId('initial-setup-dialog').waitFor({ state: 'hidden' });
        }
        await window.getByRole('button', { name: 'New Profile', exact: true }).first().waitFor();
        await check(window);
    } finally {
        await app.close();
    }
}

try {
    await openPackagedWindow(async window => {
        await window.getByRole('button', { name: 'New Profile', exact: true }).first().click();
        const dialog = window.getByRole('dialog');
        await dialog.getByRole('textbox', { name: /Profile Name/ }).fill(profileName);
        await dialog.getByPlaceholder('Select or enter group name').fill('Acceptance group');
        await dialog.getByRole('button', { name: 'Create', exact: true }).click();
        await window.getByRole('row').filter({ hasText: profileName }).waitFor();
        await window.getByRole('button', { name: /^Settings\b/ }).click();
        await window.locator('label').filter({ has: window.getByRole('radio', { name: 'Mirage' }) }).click();
        await window.locator('html[data-palette="mirage"]').waitFor();
    });
    await openPackagedWindow(async window => {
        await window.getByRole('row').filter({ hasText: profileName }).waitFor();
        await window.locator('html[data-palette="mirage"]').waitFor();
    });
    console.log(`[PASS] Packaged Mirage ${version} GUI: create profile, change palette, quit and reopen (${process.platform}/${process.arch})`);
} finally {
    assert.equal(path.dirname(fixture), tempParent);
    await rm(fixture, { recursive: true, force: true, maxRetries: 3 });
}
