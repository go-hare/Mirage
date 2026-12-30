<div align="center">

<img src="assets/icon.png" alt="Mirage" width="72" />

# Mirage

**Open-Source, Local-First Fingerprint Browser for Multi-Account Isolation & AI Agents**

[![CI](https://github.com/go-hare/Mirage/actions/workflows/ci.yml/badge.svg)](https://github.com/go-hare/Mirage/actions/workflows/ci.yml)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue.svg)](https://github.com/go-hare/Mirage)
[![License](https://img.shields.io/badge/license-AGPL--3.0%20%7C%20Commercial-orange.svg)](LICENSE)

English · [简体中文](README_ZH.md)

[Features](#features) · [Install](#install) · [Manual Usage](#manual-usage) · [AI Agent Setup](#ai-agent-setup) · [Verification](#verification) · [License](#license)

</div>

---

**Mirage** is an open-source, local-first **fingerprint (anti-detect) browser** built for multi-account isolation and **AI Agent** automation. Each profile gets an isolated local sandbox, persistent native C++ anti-fingerprint engine, and bundled fail-closed proxy tunnel — manage accounts manually or let AI agents safely share the exact same logged-in session over **MCP + Guarded CDP**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png" />
    <img src="docs/images/overview-light.png" alt="Mirage workspace overview" width="100%" />
  </picture>
</p>

## Features

- **Dual Native C++ Anti-Fingerprint Engines**: Primary **`fingerprint-chromium` 148** (deterministic 32-bit seed for Canvas, Audio, Font, ClientRects, and GPU noise, **zero JS hooks, zero extensions**), plus optional **`Camoufox` 159** (Firefox C++ anti-fingerprint kernel, install on demand in **Settings → Components**).
- **Bundled Fail-Closed Zero-Leak Proxies**: Ships with **`sing-box` 1.14.4** built in (no manual core download required). Supports subscription sync and manual proxy nodes (HTTP/HTTPS/SOCKS5/VLESS/VMess/Trojan/SS/Hysteria2/TUIC and Clash YAML/JSON); blocks QUIC/UDP, WebRTC, and local DNS leaks; never falls back to direct and cuts CDP on drop; silently runs a 5-item pre-launch leak check and aligns timezone/language to the exit IP.
- **Open Control Plane + Guarded CDP**: Built-in **MCP** (HTTP/stdio) and **REST** (`/api/v1/*`) manage profiles, IP rotation, and cookies; page interaction uses **Guarded CDP** (`127.0.0.1:18922`, `mr_live_` token authentication, Bezier humanized input shaping, and atomic single-session lock returning `409 PROFILE_BUSY` on conflict).
- **100% Local-First & Multi-Theme Workspace**: Zero cloud sync or telemetry. OS-keychain (`safeStorage`) credential encryption, `.miragebackup` (`scrypt + AES-256-GCM`) offline backups, one-click data directory migration, Pastel Silk / Pure White / Dark / System themes, automatic per-profile window theme colors, and a dedicated `Mirage` start page.

```text
AI Agent (Claude Code / Cursor / Codex / Windsurf / Cline / Playwright)
  ├── Control Plane ──► Mirage MCP (/mcp, stdio) · REST (/api/v1/*)
  └── Data Plane    ──► @playwright/mcp · chrome-devtools-mcp · connectOverCDP
                             ▼
        Mirage Guarded CDP (127.0.0.1:18922 · mr_live_ Token · Humanized Input)
                             ▼
   Isolated Profiles (fingerprint-chromium / Camoufox) ──► Bundled Fail-Closed sing-box
```

## Install

- **Run from Source** (requires Git + Node.js `22+` / `24+` + `pnpm`):
  ```bash
  git clone https://github.com/go-hare/Mirage.git && cd Mirage && pnpm install && pnpm run dev
  ```
- **Build Local Installers**:
  ```bash
  pnpm run package:win     # Windows NSIS (.exe)
  pnpm run package:mac     # macOS Apple Silicon (.dmg / .zip, ad-hoc signed)
  pnpm run package:linux   # Linux (.AppImage / .deb)
  ```
- **First-Run Setup**: `sing-box` 1.14.4 is bundled out of the box. Confirm your data directory, then open **Settings → Components** to install SHA-256 verified `fingerprint-chromium` (and optionally `Camoufox` 159 for Firefox, ~1.29 GB, not downloaded by default).

## Manual Usage

1. **Add a Proxy** *(optional)*: Click **Add subscription** in the sidebar to sync a subscription/share URI/Clash YAML/JSON or add a manual proxy node, then verify its exit IP.
2. **Create a Profile**: Click **New profile** in the sidebar, choose persistent or ephemeral mode, pick a browser engine (`fingerprint-chromium` or `Camoufox`) and device preset, and bind a proxy (supports bulk creation with sequential proxy assignment).
3. **Launch Browser**: Click **Launch**. Mirage silently runs pre-launch safety checks (pausing with a dialog only on issues or manual inspection), aligns timezone/language to the proxy exit, and opens the dedicated `Mirage` start page.
4. **Daily Management**: From profile details you can switch to window, stop, run safety checks, regenerate the fingerprint seed, clear cache or purge sandbox data, clone, or move to Trash. The title bar provides multi-window grid tiling and the collapsible log drawer; **Settings → General** handles `.miragebackup` encrypted backups and data directory migration.

## AI Agent Setup

1. **Enable Local Service**: Go to **Settings → Automation & MCP**, turn on **Enable local CDP and MCP** (`127.0.0.1:18922`, token-authenticated; keep **Humanize CDP input** on), and click **Test connection**.
2. **Copy Setup**: Switch between **Playwright MCP**, **DevTools MCP**, and **CDP Script**, then click **Copy setup** to copy the ready-to-use config containing your live `mr_live_` token (paste only into your local client config, keep private, and rotate anytime via **Reset token**).
3. **Paste Into Your AI Agent or Script**:

   **MCP Agents** *(single-task default-slot setup for Claude Code, Cursor, Windsurf, Cline; use TOML in Codex)*:
   ```json
   {
     "mcpServers": {
       "mirage": { "url": "http://127.0.0.1:18922/t/<ACCESS_TOKEN>/mcp" },
       "playwright": {
         "command": "npx",
         "args": ["-y", "@playwright/mcp@0.0.86", "--cdp-endpoint", "ws://127.0.0.1:18922/t/<ACCESS_TOKEN>/devtools/browser"]
       }
     }
   }
   ```
   *(Switch to **DevTools MCP** for `chrome-devtools-mcp@1.14.0`; stdio-only clients can run `node scripts/mcp-stdio.mjs` with `MIRAGE_API_URL` and `MIRAGE_API_TOKEN`.)*

   **Playwright / CDP Scripts** *(parallel multi-profile isolation; requires `npm i playwright`)*:
   ```javascript
   import { chromium } from 'playwright';
   const token = process.env.MIRAGE_TOKEN;
   const res = await fetch('http://127.0.0.1:18922/api/v1/profiles/start', {
     method: 'POST',
     headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
     body: JSON.stringify({ name: 'Profile-1' }),
   });
   if (!res.ok) throw new Error(await res.text());
   const { data } = await res.json();
   const browser = await chromium.connectOverCDP(data.wsEndpoint, { headers: { Authorization: `Bearer ${token}` } });
   const page = browser.contexts()[0].pages()[0] || (await browser.contexts()[0].newPage());
   ```
   *(For parallel agents, always connect to each profile's returned `wsEndpoint` and reuse `browser.contexts()[0]` instead of `newContext()`. Disconnect CDP when done to return the profile to `idle`.)*

4. **Built-in MCP Tools**: `list_profiles`, `start_profile`, `stop_profile`, `switch_active_profile`, and `manage_profile` (`create`, `clone`, `rotate_ip`, `clear_cache`, `import_cookies`, `export_cookies`), plus `mirage://playbook` and `mirage://diagnostics`.

## Verification

| Layer | Command | Scope |
| :--- | :--- | :--- |
| **L1 Lint, Checks & Unit Tests** | `pnpm run ci` · `pnpm run test:desktop` · `pnpm run test:web` | Lint, type checks, desktop & web unit/architecture/copy policy tests, and build |
| **L2 Security E2E** | `pnpm run test:e2e` | Offline proxy isolation, fail-closed zero leak, WebRTC lock, and anti-hook verification |
| **L3 Desktop & MCP** | `pnpm run test:ui` · `pnpm run test:ui -- --desktop-only` | Full desktop GUI + live Playwright/DevTools MCP & CDP clients |
| **L4 Live Audit** | `pnpm run audit:live -- --proxy="<Name>"` | Optional on-demand audit on CreepJS, BrowserScan, BrowserLeaks & PixelScan |

See [Verification](docs/verification.md).

## Docs

- [Architecture](docs/architecture.md) · [Product](docs/product.md) · [Verification](docs/verification.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Development](docs/development.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## License

Dual-licensed under **GNU AGPL v3.0 (`AGPL-3.0-only`)** and a **Commercial License** (free for personal and AGPL-3.0 open-source use; closed-source or proprietary integration requires a commercial license). The Mirage name and logo remain reserved trademarks; bundled and optional `sing-box`, `fingerprint-chromium`, and `Camoufox` retain their upstream licenses. [LICENSE](LICENSE) · [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)
