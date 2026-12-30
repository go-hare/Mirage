# Mirage Product Positioning

English · [简体中文](product_zh.md) · [Roadmap](../ROADMAP.md)

Mirage is an open-source, local-first anti-detect fingerprint browser built for operators managing multiple AI service accounts, social profiles, or e-commerce storefronts. Each account gets an isolated local sandbox, persistent native C++ anti-fingerprint engine, and fail-closed proxy tunnel — usable manually or shared safely with AI agents via **MCP + Guarded CDP**.

## Target Users & Workflows

| User | Desired Outcome |
| :--- | :--- |
| Multi-account AI users | Separate personal and work accounts into named persistent profiles that preserve login state and distinct hardware fingerprints across restarts. |
| Social & storefront operators | Bind dedicated proxies or subscription nodes per profile, avoid account mix-ups with automatic per-profile window theme colors and the `Mirage` start page, and track which account produced each result. |
| Automation developers | Manage lifecycle, IP rotation, and cookies via built-in REST/MCP while reusing existing Playwright or Puppeteer scripts over Guarded CDP (`mr_live_` token auth + humanized input shaping). |

## Core Differentiators

| Strength | Implementation | How to Verify |
| :--- | :--- | :--- |
| Dual Native C++ Anti-Fingerprint Engines | Primary `fingerprint-chromium` 148 (deterministic 32-bit native hardware noise, zero JS hooks, zero extensions), plus optional on-demand `Camoufox` 159 (Firefox C++ anti-fingerprint engine). | Sign into two profiles with separate states, restart, and inspect deterministic fingerprints and leak shields. |
| Bundled Fail-Closed Proxies | Ships with `sing-box` 1.14.4 supporting subscription sync and manual nodes. Blocks QUIC/UDP, WebRTC, and local DNS leaks; never falls back to direct and cuts CDP on drop. | Check automatic exit IP alignment and 5-item safety checks; drop the proxy during a test to confirm traffic halts. |
| 100% Local-First | Zero cloud sync or telemetry; OS-keychain (`safeStorage`) credential encryption, `.miragebackup` (`scrypt + AES-256-GCM`) offline backups, and one-click data directory migration. | Audit source code, SHA-256 kernel verification, and [SECURITY.md](../SECURITY.md). |
| Shared Human + AI Session | Control and data planes are decoupled with atomic single-owner CDP locking (`409 PROFILE_BUSY` on conflict); disconnecting CDP returns the profile to `idle` without closing the browser. | Enable **Settings → Automation & MCP** and connect a client following [architecture.md](architecture.md). |

Planned milestones and acceptance criteria are tracked in [ROADMAP.md](../ROADMAP.md).
