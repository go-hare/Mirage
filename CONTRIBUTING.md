# Contributing to Mirage

Thank you for contributing to **Mirage**! Issues and Pull Requests in either English or Simplified Chinese are welcome.

---

## 1. Core Principles & Non-Negotiables

1. **Local-First & Zero Cloud Sync**: All profiles, fingerprint seeds, and encrypted proxy configurations stay strictly on the user's machine.
2. **Fail-Closed Proxy Isolation**: Bound proxies must never fall back to `direct` routing, must disable QUIC (`--disable-quic`), lock WebRTC to `disable_non_proxied_udp`, keep `--proxy-bypass-list=<-loopback>`, and resolve DNS remotely.
3. **Pure Native Stealth**: `fingerprint-chromium` and `Camoufox` profiles do not inject JS prototype hooks or auto-load unpacked extensions by default.
4. **Zero Plaintext Credentials**: Proxy configs, subscriptions, and automation tokens must be encrypted via Electron `safeStorage` and redacted in logs and API/MCP responses.
5. **Safe Persistence Migrations**: SQLite schema changes must use safe `ALTER TABLE` migrations; config directory and store updates must preserve existing local data.

---

## 2. Nx Monorepo & Bottom-Up Vertical Layering

Dependencies strictly flow **downward** (`Upper Layer -> Lower Layer`), enforced by `tests/architectureLayering.test.js`:

```text
Mirage/
├── apps/
│   ├── desktop/src/                  # Main process (5-layer downward DAG)
│   │   ├── domain/                   #   [L0] Pure rules, parsers & security policies (zero I/O, zero Electron)
│   │   ├── repositories/             #   [L1a] SQLite & safeStorage encrypted persistence
│   │   ├── drivers/                  #   [L1b] OS, sing-box, CDP, probing & filesystem drivers
│   │   ├── services/                 #   [L2] Use-case orchestration (zero BrowserWindow/ipcMain)
│   │   ├── ipc/                      #   [L3a] ipcMain.handle adapters & input validators
│   │   ├── transport/                #   [L3b] Loopback 127.0.0.1 Guarded CDP & MCP server
│   │   ├── app/                      #   [L3c] Host shell (windowManager, trayManager, applicationLogs)
│   │   ├── preload.cjs               #   Isolated contextBridge preload API
│   │   └── main.ts                   #   [L4] Composition root & lifecycle bootstrap
│   └── web/src/app/                  # React 19 renderer shell (Tailwind v4 + HeroUI v3)
├── libs/                             # Modular Nx libraries
│   ├── environments/{data-access,feature}/
│   ├── proxies/{data-access,feature}/
│   ├── logs/{data-access,feature}/
│   ├── settings/{data-access,feature}/
│   └── shared/{util-domain,util-i18n,util-desktop,data-access-ui,ui}/
├── tests/                            # L1 unit, integration, layering & copy policy tests
└── scripts/                          # Packaging, screenshot, L2 E2E, L3 UI & L4 live audit runners
```

- **Downward Logic Placement**: Place domain rules, parsers, and security policies in pure JS modules under `apps/desktop/src/domain/*.js` (or I/O adapters in `apps/desktop/src/drivers/*.js`) with L1 tests in `tests/*.test.js`.
- **IPC Gateway Rule**: Frontend components and stores must call `@mirage/shared-util-desktop` (`libs/shared/util-desktop`) rather than `window.electronAPI` directly.
- **UI Stack**: Use Tailwind CSS v4 + HeroUI v3 + `@mirage/shared-ui`. Do not introduce Fluent UI.
- **Bilingual Copy & Policy**: Provide both English (`en-US`) and Simplified Chinese (`zh-CN`) via `useI18n()`. Avoid slash-paired dual phrasings (checked by `tests/uiCopyPolicy.test.js`).

---

## 3. Development & Verification Gates

```bash
pnpm install
pnpm run dev
```

Before opening a Pull Request, run the required gates:

```bash
pnpm run lint          # ESLint across all 15 projects (0 errors)
pnpm run check         # TypeScript checks (0 errors)
pnpm run test:web      # Vitest web unit tests
pnpm run test:desktop  # L1 desktop, layering & copy policy tests
pnpm run build         # Vite web + Electron desktop build
# Or run all of the above in one step:
pnpm run ci
```

- For proxy, kernel, CDP, fingerprint, or launch changes, also run `pnpm run test:e2e`.
- For UI, modal, or state flow changes, also run `pnpm run test:ui` (or `--desktop-only`).

---

## 4. Pre-Commit Privacy Checklist

Never commit or include in issues/PRs:
- Real proxy nodes, subscription URLs, share URIs (`vless://`, `vmess://`, `trojan://`, `ss://`, `hy2://`, `tuic://`, `socks5://user:pass@...`), real server IPs, or UUIDs.
- API keys, `mr_live_` tokens, `.env*` files, cookies, or browser `User Data` directories.
- Local absolute paths containing real OS usernames (use RFC 5737 test IPs `192.0.2.x` / `198.51.100.x` / `203.0.113.x` and `.invalid` / `example.com` domains in tests).

---

## 5. Licensing & Contributor Terms

Mirage is dual-licensed under **GNU AGPL v3.0 (`AGPL-3.0-only`)** and a **Commercial License** (see [LICENSE](LICENSE) and [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)).

By submitting a Pull Request, patch, or other contribution to this repository, you confirm that you have the right to submit the contribution and grant the Mirage copyright holder a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, modify, distribute, and sublicense your contribution under both `AGPL-3.0-only` and commercial licensing terms.
