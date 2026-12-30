# Architecture & Core Design

English · [简体中文](architecture_zh.md)

This document describes Mirage's dual native C++ anti-fingerprint engines, bundled fail-closed proxy tunnels, local automation control plane, and Nx monorepo structure.

## 1. Dual Native C++ Anti-Fingerprint Engines

Each profile uses an isolated local sandbox directory and persistent fingerprint seed, supporting two pure native C++ anti-fingerprint kernels:

| Engine | Best For | Core Mechanism |
| :--- | :--- | :--- |
| **Fingerprint Chromium 148 (Primary)** | Default choice for multi-account isolation and AI Agent automation | Persists a deterministic 32-bit seed per profile to apply Canvas / WebGL / Audio / Fonts / ClientRects / hardware concurrency and viewport noise natively in C++; **zero JS prototype hooks, zero extensions**; applies automatic per-profile window theme colors and an offline `mirage-startpage.html` (pinned at index 0 of the Bookmarks Bar to avoid Windows Chromium 148 `Secure Preferences` HMAC resets) |
| **Camoufox 159 (Firefox · Optional)** | Cross-engine isolation outside the Chromium rendering stack | Firefox 159 native C++ anti-fingerprint kernel from official Camoucat releases, not downloaded by default (~1.29 GB); install on demand in **Settings → Components** and switch per profile |

## 2. Bundled Fail-Closed Proxy Leak Prevention

Mirage ships with SHA-256 verified `SagerNet/sing-box` 1.14.4 bundled out of the box (no manual core download needed). It supports subscription sync (Clash YAML/JSON and Base64 node lists) as well as manual proxy nodes across HTTP, HTTPS, SOCKS5, VLESS, VMess, Trojan, Shadowsocks, Hysteria2, and TUIC.

Both the browser and proxy layers enforce fail-closed constraints:

- **No Direct Fallback**: Managed `sing-box` configurations reject `direct` outbound fallbacks; traffic drops immediately and Guarded CDP connections close if the upstream tunnel fails or exits.
- **Block UDP / QUIC Bypass**: Launch arguments inject `--disable-quic` and `--proxy-bypass-list=<-loopback>`, and lock native Chromium `Preferences` WebRTC policy to `disable_non_proxied_udp`.
- **Remote DNS Resolution**: Domain lookups resolve remotely over the proxy tunnel to avoid local DNS leaks.
- **Encrypted Credentials & Audit Logs**: Subscription and node credentials are encrypted via OS-backed Electron `safeStorage`; the collapsible log dock streams outbound target hostnames while redacting secrets.

## 3. Profile Consistency & Silent Safety Check

- **Single-Flight Geo Alignment**: Defaults to following the bound proxy exit IP via a single-flight HTTPS `CONNECT` exit probe to align IANA timezone and language (covering both the main thread and Dedicated/Shared Web Workers with country-level fallbacks).
- **Pre-Launch Consistency Guard**: Checks kernel readiness, bound proxy state, and timezone/language alignment against the proxy exit region, offering one-click fixes for mismatches.
- **Silent 5-Item Safety Check**: Evaluates proxy exit IP, timezone/geolocation, language policy, WebRTC & DNS leak locks, and kernel readiness before launch; passes silently when all checks succeed and only opens a dialog on issues or manual inspection.

## 4. Supply-Chain Security & SHA-256 Verification

- **Bundled Proxy Core**: `sing-box` 1.14.4 is verified against official SHA-256 digests by `scripts/prepare-singbox.js` during packaging and shipped inside `resources/sing-box`.
- **On-Demand Browser Kernels**: `fingerprint-chromium` 148 and optional `Camoufox` 159 are downloaded in **Settings → Components** exclusively over HTTPS from allowlisted official GitHub domains, verified against official GitHub Release SHA-256 digests before extraction, and aborted/cleaned up immediately on mismatch.
- **Unified Data Directory**: Kernels live under `<dataPath>/kernels/` alongside profiles under `<dataPath>/environments/` for portable migration via **Settings → General**.

## 5. Local Automation & Guarded CDP

The desktop app hosts an optional local automation service, disabled by default. When enabled, it binds strictly to loopback (`127.0.0.1`, default port `18922`) with `mr_live_` token authentication. `--tray` keeps the app running in the system tray.

| Responsibility | Interface | Behavior |
| :--- | :--- | :--- |
| Profile management (control plane) | REST `/api/v1/profiles` routes and built-in MCP (`POST /mcp` or stdio bridge) | Shares the same profile services. MCP exposes `list_profiles`, `start_profile`, `stop_profile`, `switch_active_profile`, and `manage_profile`, plus `mirage://playbook` and `mirage://diagnostics`. |
| Page operations (data plane) | Profile-scoped CDP discovery and WebSocket endpoints | Playwright/Puppeteer connect directly to `wsEndpoint`; MCP clients pair with `@playwright/mcp` or `chrome-devtools-mcp`. |

- **Atomic Single-Owner Occupancy & Diagnostics**: Desktop and automation mutations share `ProxyCoordinator` to serialize per-profile lifecycles; active CDP sessions, pending lifecycle ops, and unhealthy bound proxies exclude profiles from `status=idle`; `cdpGuardRelay` enforces atomic occupancy during upgrade, rejecting conflicts (`start_profile`, `stop_profile` without `force: true`, or CDP upgrades) with `409 PROFILE_BUSY` in both responses and App Audit Logs.
- **Session Protection & Humanized Input**: Clients reuse `browser.contexts()[0]`; the gateway intercepts `Target.createBrowserContext` and external locale/timezone/geolocation/viewport/UA overrides. When enabled, input shaping transforms clicks, scrolls, and keystrokes into natural Bezier curves and typing cadence, aborting immediately on proxy drop. See [cdpGuardPolicy.js](../apps/desktop/src/domain/cdpGuardPolicy.js) and [cdpGuardRelay.js](../apps/desktop/src/transport/cdpGuardRelay.js).
- **Access Boundary**: Browser debugging ports are randomized and hidden behind the gateway. HTTP and WebSocket upgrades validate loopback `Host` headers and reject requests carrying an `Origin` header. See [verification](verification.md) for tested scenarios.

## 6. Offline Encrypted Backups & Native CDP Tooling

- **Encrypted Backups (`.miragebackup`)**: [encryptedBackup.js](../apps/desktop/src/domain/encryptedBackup.js) and [backupService.js](../apps/desktop/src/services/backupService.js) seal portable settings, re-encrypted proxy/subscription definitions, and profile metadata + 32-bit fingerprint seeds with per-export 16-byte salted `scrypt` + `AES-256-GCM` encryption (excluding bulky browser caches and User Data).
- **Extensionless Tooling**: Private CDP sessions handle JSON/Netscape cookie transfer ([cookieCodec.js](../apps/desktop/src/domain/cookieCodec.js)), humanized typing ([humanTypingPolicy.js](../apps/desktop/src/domain/humanTypingPolicy.js)), and multi-window grid tiling based on target display work areas ([windowTiling.js](../apps/desktop/src/domain/windowTiling.js)).

## 7. Nx Monorepo & Bottom-Up Vertical Layering

Mirage uses **Nx 24 + React 19 + Vite 8 + Tailwind CSS v4 + HeroUI v3 + Zustand v5 + Electron 44 + Node 24 ESM**. Both main and renderer processes obey a strict downward dependency DAG verified in CI by [architectureLayering.test.js](../tests/architectureLayering.test.js):

```text
Mirage/
├── apps/
│   ├── desktop/src/                  # Electron main process (5-layer downward DAG)
│   │   ├── domain/                   #   [L0] Pure rules, parsers & security policies (zero I/O, zero Electron)
│   │   ├── repositories/             #   [L1a] SQLite & safeStorage encrypted persistence
│   │   ├── drivers/                  #   [L1b] OS, sing-box, CDP, probing & filesystem drivers
│   │   ├── services/                 #   [L2] Orchestration (profiles, launch, proxies, subscriptions, kernels, backups, automation)
│   │   ├── ipc/                      #   [L3a] ipcMain.handle adapters & input validators
│   │   ├── transport/                #   [L3b] 127.0.0.1 Guarded CDP & MCP server
│   │   ├── app/                      #   [L3c] Window manager, tray, subscription fetcher & log buffer
│   │   ├── preload.cjs               #   Isolated contextBridge preload API
│   │   └── main.ts                   #   [L4] Composition root & lifecycle bootstrap
│   └── web/src/app/                  # React renderer shell (sidebar, title bar, notifications, CSS entry)
├── libs/                             # Nx modular frontend libraries
│   ├── environments/{data-access,feature}/  # Profiles list, detail view, editor modal, Trash
│   ├── proxies/{data-access,feature}/       # Subscriptions, manual nodes, batch import & config drawers
│   ├── logs/{data-access,feature}/          # Collapsible log dock & audit log viewer
│   ├── settings/{data-access,feature}/      # General, Components, Automation & MCP, About & setup dialog
│   └── shared/
│       ├── util-domain/              # Shared domain types & pure utilities
│       ├── util-i18n/                # Bilingual dictionary & backend message translation
│       ├── util-desktop/             # Typed IPC gateway (sole layer allowed to access window.electronAPI)
│       ├── data-access-ui/           # Shared notification & error formatting store
│       └── ui/                       # HeroUI v3 wrappers, MirageLogo & Pastel Silk design tokens
├── tests/                            # L1 unit, integration, architecture & UI copy policy tests
└── scripts/                          # Packaging, screenshot, L2 E2E, L3 UI & L4 live audit runners
```
