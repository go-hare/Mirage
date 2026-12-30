# Mirage Roadmap

English · [简体中文](ROADMAP_ZH.md)

Mirage is built for users and operators managing multiple AI service accounts, social profiles, or e-commerce storefronts in isolated sandboxes — usable manually or shared safely with AI agents via **MCP + Guarded CDP**.

## Current Baseline

| Workflow | Available Today | Gaps to Close |
| :--- | :--- | :--- |
| First-run manual use | Bundled `sing-box` 1.14.4, subscription sync and manual proxy nodes, dual native C++ anti-fingerprint kernels (`fingerprint-chromium` 148 + optional `Camoufox` 159), bulk creation, exit-IP timezone/language alignment, silent 5-item leak check, automatic window theme colors, and dedicated `Mirage` start page. | Streamline proxy setup, exit probe, kernel install, and first profile creation into one guided flow with side-by-side configured vs. observed values. |
| Migration & scripts | Extensionless JSON/Netscape Cookie transfer, `.miragebackup` (`scrypt + AES-256-GCM`) encrypted offline backups, one-click data directory migration, and Guarded CDP / REST / MCP with `mr_live_` token auth. | Add read-only preview/copy import for external Chromium profiles and expand cross-engine `Camoufox` automation parity. |
| Multi-platform & headless | Desktop packaging configs for Windows/Linux/macOS, `--tray` mode, and loopback `127.0.0.1` REST/MCP interfaces. | Add non-interactive headless Linux install, service management, and reproducible verification docs. |

See [CHANGELOG.md](CHANGELOG.md) for releases and [docs/verification.md](docs/verification.md) for verification scope.

## Planned Milestones

### 1. Guided Onboarding & Live Inspection

- [ ] Connect subscription/proxy setup, exit probe, kernel install, and first profile launch into a cohesive wizard with clear retry paths.
- [ ] Surface configured vs. observed exit region, timezone, and language side by side in profile details with one-click conflict fixes.
- [ ] Expand automated anti-leak regression coverage across both `fingerprint-chromium` 148 and `Camoufox` 159.

### 2. Safe Profile Migration & Agent Upgrades

- [ ] Add read-only compatibility preview and isolated copy import for external Chromium profiles.
- [ ] Enhance MCP / Guarded CDP with compact page snapshots and batch script execution to cut Agent token overhead.
- [ ] Provide one-click export/install of a Mirage automation skill for mainstream AI coding clients.

### 3. Headless Linux Server Support

- [ ] Provide non-interactive install, init, and service management (automation off by default; loopback `127.0.0.1` only when enabled).
- [ ] Verify end-to-end install, task execution, proxy-drop fail-closed blocking, restart recovery, and process cleanup on a clean headless Linux host.

## Future Candidates

- [ ] **Cross-device sync conflict protection**: Evaluate concurrent write risks and conflict detection under WebDAV / Syncthing folders.
- [ ] **Code signing & notarization**: Evaluate macOS Developer ID notarization and Windows code signing pipelines.
