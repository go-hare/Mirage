import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import Database from 'better-sqlite3';
import ts from 'typescript';

const require = createRequire(import.meta.url);

function loadTsModule(filePath, overrides = {}) {
    const abs = path.resolve(filePath);
    const source = fs.readFileSync(abs, 'utf8');
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            esModuleInterop: true,
        },
        fileName: abs,
    });
    const mod = { exports: {} };
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', outputText);
    const customRequire = (spec) => {
        if (Object.prototype.hasOwnProperty.call(overrides, spec)) return overrides[spec];
        if (spec.startsWith('./') || spec.startsWith('../')) {
            const resolved = path.resolve(path.dirname(abs), spec);
            if (resolved.endsWith('.js') && fs.existsSync(resolved.replace(/\.js$/, '.ts'))) {
                return loadTsModule(resolved.replace(/\.js$/, '.ts'), overrides);
            }
        }
        return require(spec);
    };
    fn(customRequire, mod, mod.exports, abs, path.dirname(abs));
    return mod.exports;
}

test('EnvironmentRepository persists ephemeral mode and per-profile follow-proxy flags with idempotent migration', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirage-align-repo-'));
    try {
        const dbPath = path.join(tmpDir, 'environments.db');
        const legacyDb = new Database(dbPath);
        legacyDb.exec(`
            CREATE TABLE environments (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                groupName TEXT NOT NULL,
                notes TEXT,
                dataDir TEXT NOT NULL,
                tags TEXT,
                proxy TEXT,
                proxyLabel TEXT,
                userAgent TEXT,
                createdAt TEXT NOT NULL,
                lastUsed TEXT NOT NULL,
                deletedAt TEXT
            );
        `);
        legacyDb.close();

        const fpMod = await import('../apps/desktop/src/domain/fingerprintProfile.js');
        const tagsMod = await import('../apps/desktop/src/domain/environmentTags.js');
        const pathMod = await import('../apps/desktop/src/domain/storagePathPolicy.js');
        const groupMod = await import('../apps/desktop/src/repositories/groupRepository.js');
        const addrMod = await import('../apps/desktop/src/repositories/proxyAddressStorage.js');

        class FakeStore {
            constructor() { this.map = new Map(); }
            get(k, d) { return this.map.has(k) ? this.map.get(k) : d; }
            set(k, v) { this.map.set(k, v); }
        }
        const logger = { info() {}, warn() {}, error() {}, debug() {} };

        const repoMod = loadTsModule('apps/desktop/src/repositories/environmentRepository.ts', {
            'electron-store': FakeStore,
            'electron-log': logger,
            'better-sqlite3': Database,
            path,
            fs,
            '../domain/fingerprintProfile.js': fpMod,
            '../domain/environmentTags.js': tagsMod,
            '../domain/storagePathPolicy.js': pathMod,
            './groupRepository.js': groupMod,
            './proxyAddressStorage.js': addrMod,
        });

        const repo = new repoMod.EnvironmentRepository({
            appDataPath: tmpDir,
            dbPath,
            defaultChromeExecutable: '',
        });

        const now = new Date().toISOString();
        repo.insert({
            id: 'env-eph-1',
            name: 'Temp Profile',
            groupName: '默认分组',
            notes: '',
            dataDir: path.join(tmpDir, 'eph-1'),
            mode: 'ephemeral',
            tags: [],
            followProxyLanguage: true,
            followProxyTimezone: false,
            browserEngine: 'system-chrome',
            fingerprintConfig: fpMod.generateFingerprintConfig(),
            createdAt: now,
            lastUsed: now,
            isRunning: false,
        });

        const hydrated = repo.findActiveById('env-eph-1', false);
        assert.equal(hydrated.mode, 'ephemeral');
        assert.equal(hydrated.followProxyLanguage, true);
        assert.equal(hydrated.followProxyTimezone, false);

        const updated = repo.update(
            'env-eph-1',
            { followProxyLanguage: false, followProxyTimezone: true },
            fpMod.DEFAULT_FINGERPRINT_SETTINGS,
            false,
        );
        assert.equal(updated.followProxyLanguage, false);
        assert.equal(updated.followProxyTimezone, true);
        assert.equal(updated.mode, 'ephemeral', 'mode must stay immutable on update');
        repo.close();
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
