# Testing & Verification

English · [简体中文](verification_zh.md)

Mirage uses a four-layer verification model covering pure domain logic and architectural boundaries, offline security E2E, desktop GUI & MCP client regressions, and optional live anti-detect audits.

## 1. Four Verification Layers

| Layer | Command | Scope |
| :--- | :--- | :--- |
| **L1 Static Checks, Unit & Architecture** | `pnpm run ci`, `pnpm run test:desktop`, `pnpm run test:web`, `pnpm run test:coverage` | ESLint across 15 workspace projects, TypeScript type checks, web Vitest tests, desktop domain/proxy/MCP/CDP Guard/backup/start-page tests, 5-layer DAG fitness (`architectureLayering.test.js`), UI copy policy (`uiCopyPolicy.test.js`), and full production build. |
| **L2 Security E2E** | `pnpm run test:e2e` | Offline simulated proxies and leak probes verifying exclusive proxy routing, fail-closed zero-direct drop, WebRTC lock, anti-hook (`lies=0`), and deterministic fingerprints across restarts. |
| **L3 Desktop & MCP Clients** | `pnpm run test:ui`, `pnpm run test:ui -- --desktop-only` | Isolated temp `userData` covering Electron navigation, theme persistence, settings dialogs, proxy import, and real MCP / Playwright / DevTools client connections with humanized input shaping. |
| **L4 Live Site Audit** | `pnpm run audit:live -- --proxy="<Name>"` or `--env="<Name>"` | Optional manual audit (excluded from offline CI) against CreepJS, BrowserScan, BrowserLeaks, and PixelScan over a real managed proxy. |

For custom data directories, write the absolute path (single-line UTF-8) to `.tmp/e2e-data-dir.txt`, or override with `--kernel=<executable>`. Use `--require-kernel` to fail fast when no fingerprint kernel is installed.

After building, run `pnpm run test:settings` to verify first-run setup, component install/retry, data directory switching, and copy migration in isolated temporary folders.

## 2. Acceptance & Release Gates

- **Routine changes**: Run `pnpm run ci` (`lint`, `check`, `test:web`, `test:desktop`, `build`). Offline tests run with temp directories and synthetic fixtures.
- **Proxy / kernel / CDP / launch changes**: Add L2 (`pnpm run test:e2e`).
- **UI / dialog / state changes**: Add L3 (`pnpm run test:ui` or `--desktop-only`).
- **Windows launch safety**: Before spawning fresh Chromium directories on Windows, the launcher guards against blank-password `LogonUserW` probes and monitors browser PIDs for failed logon events where Security auditing is available (see [Chromium issue 541310282](https://issues.chromium.org/issues/541310282)).
- **Release & privacy hygiene**: Confirm `CHANGELOG.md` matches `package.json` version, ensure zero real proxy nodes, exit IPs, subscription URLs, credentials, or OS usernames appear in commits/reports, and record any third-party bot challenge separately as `CAPTCHA/Challenge` (never as pass).

## 3. Automated CI & Releases

- **CI ([ci.yml](../.github/workflows/ci.yml))**: Runs type checks, lint, verified `sing-box` preparation, unit/integration tests with V8 coverage, build, and desktop GUI checks on Windows and Ubuntu on pushes and PRs to `main`.
- **Releases ([release.yml](../.github/workflows/release.yml))**: Builds Windows (`.exe`), macOS Apple Silicon (`.dmg` / `.zip`, ad-hoc signed), and Linux (`.AppImage` / `.deb`) with `SHA256SUMS.txt` on matching `v*` tags; [resume-release.yml](../.github/workflows/resume-release.yml) supports resuming publication from already verified workflow artifacts.
- **macOS signing**: Packages are ad-hoc signed without Apple notarization and checked via `scripts/verify-mac-package.mjs` for ARM64 architecture, signature integrity, and entitlements; allow via [Apple's Open Anyway guide](https://support.apple.com/en-us/102445) if prompted.
