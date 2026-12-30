import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function listSourceFiles(dir) {
    const results = [];
    if (!fs.existsSync(dir)) return results;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...listSourceFiles(full));
        } else if (/\.(js|cjs|mjs|ts|tsx)$/.test(entry.name)) {
            results.push(full);
        }
    }
    return results;
}

function stripComments(source) {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
}

function extractModuleSpecifiers(content) {
    const clean = stripComments(content);
    const specs = [];
    const importFromRe =
        /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    const requireOrDynamicRe = /\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let match;
    while ((match = importFromRe.exec(clean)) !== null) {
        specs.push(match[1]);
    }
    while ((match = requireOrDynamicRe.exec(clean)) !== null) {
        specs.push(match[1]);
    }
    return specs;
}

const ELECTRON_LAYER_RANK = {
    domain: 0,
    repositories: 1,
    drivers: 1,
    services: 2,
    ipc: 3,
    transport: 3,
    app: 3,
    root: 4,
};

function getElectronLayer(filePath) {
    const rel = path
        .relative(path.join(ROOT, 'apps', 'desktop', 'src'), filePath)
        .replaceAll('\\', '/');
    const parts = rel.split('/');
    if (parts.length === 1) {
        return Object.prototype.hasOwnProperty.call(
            ELECTRON_LAYER_RANK,
            parts[0],
        )
            ? parts[0]
            : 'root';
    }
    return parts[0];
}

test('Backend (electron/) strictly obeys 5-layer bottom-up unidirectional dependency DAG', () => {
    const electronDir = path.join(ROOT, 'apps', 'desktop', 'src');
    const files = listSourceFiles(electronDir);
    assert.ok(files.length >= 25, 'Expected layered electron source files');

    const forbiddenDomainPackages = new Set([
        'fs',
        'node:fs',
        'fs/promises',
        'node:fs/promises',
        'http',
        'node:http',
        'https',
        'node:https',
        'child_process',
        'node:child_process',
        'tls',
        'node:tls',
        'electron',
        'better-sqlite3',
        'electron-store',
        'ws',
    ]);

    const violations = [];

    for (const file of files) {
        const relFile = path.relative(ROOT, file).replaceAll('\\', '/');
        const fromLayer = getElectronLayer(file);
        const fromRank = ELECTRON_LAYER_RANK[fromLayer];
        assert.notEqual(
            fromRank,
            undefined,
            `Unexpected top-level folder in electron/: ${relFile}`,
        );

        const rawContent = fs.readFileSync(file, 'utf8');
        const content = stripComments(rawContent);
        const specifiers = extractModuleSpecifiers(rawContent);

        // Rule 1: `ipcMain.handle` may ONLY appear inside `electron/ipc/`
        if (fromLayer !== 'ipc' && /\bipcMain\.handle\b/.test(content)) {
            violations.push(
                `${relFile}: ipcMain.handle is forbidden outside electron/ipc/`,
            );
        }

        // Rule 2: `BrowserWindow` may ONLY appear inside `electron/app/`, `electron/ipc/`, or `electron/main.ts`
        if (
            fromRank <= 2 &&
            /\bBrowserWindow\b/.test(content)
        ) {
            violations.push(
                `${relFile}: BrowserWindow is forbidden in ${fromLayer}/`,
            );
        }

        for (const spec of specifiers) {
            // Layer 0 (`domain`) must remain 100% pure (zero I/O, zero DB, zero Electron)
            if (fromLayer === 'domain' && forbiddenDomainPackages.has(spec)) {
                violations.push(
                    `${relFile}: domain module must not import I/O or framework package "${spec}"`,
                );
            }

            // Layer 2 (`services`) must not directly import `electron`, `better-sqlite3`, or `electron-store`
            if (
                fromLayer === 'services' &&
                (spec === 'electron' ||
                    spec === 'better-sqlite3' ||
                    spec === 'electron-store')
            ) {
                violations.push(
                    `${relFile}: service module must delegate "${spec}" to repositories/app layers`,
                );
            }

            if (spec.startsWith('.')) {
                const resolved = path.resolve(path.dirname(file), spec);
                if (resolved.startsWith(electronDir)) {
                    const toLayer = getElectronLayer(resolved);
                    const toRank = ELECTRON_LAYER_RANK[toLayer];
                    if (toRank !== undefined && toRank > fromRank) {
                        violations.push(
                            `${relFile} (L${fromRank}:${fromLayer}) -> ${spec} (L${toRank}:${toLayer}): upward dependency forbidden`,
                        );
                    }
                    // Sibling isolation at L3: `ipc`, `transport`, and `app` should not cross-import arbitrarily except ipc -> app/windowManager types if needed
                    if (
                        fromLayer === 'domain' &&
                        toLayer !== 'domain'
                    ) {
                        violations.push(
                            `${relFile}: domain module must only import sibling domain modules, got ${spec}`,
                        );
                    }
                }
            }
        }
    }

    assert.deepEqual(violations, []);
});

test('Frontend Nx monorepo (apps/web/src and libs/) enforces IPC gateway encapsulation and zero Fluent UI', () => {
    const files = [
        ...listSourceFiles(path.join(ROOT, 'apps', 'web', 'src')),
        ...listSourceFiles(path.join(ROOT, 'libs')),
    ].filter((file) => !file.includes(`${path.sep}dist${path.sep}`) && !file.includes(`${path.sep}out-tsc${path.sep}`));
    assert.ok(files.length >= 25, 'Expected layered monorepo frontend files');

    const violations = [];
    const allowedElectronApiFiles = new Set([
        'libs/shared/util-domain/src/lib/types.ts',
        'libs/shared/util-desktop/src/lib/ipcGateway.ts',
    ]);

    for (const file of files) {
        const relFile = path.relative(ROOT, file).replaceAll('\\', '/');
        if (relFile.includes('.spec.') || relFile.includes('.test.')) {
            continue;
        }
        const rawContent = fs.readFileSync(file, 'utf8');
        const content = stripComments(rawContent);

        if (
            !allowedElectronApiFiles.has(relFile) &&
            /\belectronAPI\b/.test(content)
        ) {
            violations.push(
                `${relFile}: direct window.electronAPI access is forbidden outside libs/shared/util-desktop/src/lib/ipcGateway.ts`,
            );
        }

        const specifiers = extractModuleSpecifiers(rawContent);
        for (const spec of specifiers) {
            if (spec.startsWith('@fluentui/')) {
                violations.push(
                    `${relFile}: Fluent UI import "${spec}" is forbidden in the HeroUI v3 monorepo`,
                );
            }
        }
    }

    assert.deepEqual(violations, []);
});

test('Backend (apps/desktop/src) forbids deleted legacy aliases and internal dual-track dependency names', () => {
    const desktopSrcDir = path.join(ROOT, 'apps', 'desktop', 'src');
    const files = listSourceFiles(desktopSrcDir);
    const forbiddenAliasRe =
        /\b(ProxyIntegration|ChromeManager|ProxyManager|KernelManager|SettingsManager|AutomationConfigManager|AutomationIntegration)\b/g;
    const forbiddenParamRe = /\b(chromeManager|proxyIntegration)\b/g;

    const violations = [];

    for (const file of files) {
        const relFile = path.relative(ROOT, file).replaceAll('\\', '/');
        const rawContent = fs.readFileSync(file, 'utf8');
        let content = stripComments(rawContent);

        // Preserve external HTTP User-Agent identity header in githubProxyTransport.js
        if (relFile === 'apps/desktop/src/drivers/githubProxyTransport.js') {
            content = content.replaceAll("'Mirage-KernelManager'", "''");
        }

        const aliasMatches = content.match(forbiddenAliasRe);
        if (aliasMatches) {
            violations.push(
                `${relFile}: forbidden legacy alias(es): ${[...new Set(aliasMatches)].join(', ')}`,
            );
        }

        const paramMatches = content.match(forbiddenParamRe);
        if (paramMatches) {
            violations.push(
                `${relFile}: forbidden legacy internal dependency name(s): ${[...new Set(paramMatches)].join(', ')}`,
            );
        }
    }

    assert.deepEqual(violations, []);
});
