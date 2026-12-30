# Changelog

This file records Mirage releases.

## [0.19.3] - 2026-12-30

### Added

- Dual native C++ anti-fingerprint engines: primary `fingerprint-chromium` 148 (32-bit deterministic hardware noise, zero JS hooks, zero extensions) and optional on-demand `Camoufox` 159 (Firefox C++ anti-fingerprint kernel).
- Bundled `sing-box` 1.14.4 proxy core with subscription sync (Clash YAML/JSON, Base64 node lists) and manual proxy node management across HTTP, HTTPS, SOCKS5, VLESS, VMess, Trojan, Shadowsocks, Hysteria2, and TUIC.
- Pastel Silk (`light`), Pure White (`pure-white`), Dark (`dark`), and System (`system`) themes powered by Tailwind CSS v4, HeroUI v3, and Zustand v5, with the `Mirage` brand logo (`assets/icon.svg`).
- Automatic per-profile window theme colors and dedicated offline `mirage-startpage.html` start page pinned at index 0 of the Bookmarks Bar (avoiding Windows Chromium 148 `Secure Preferences` HMAC resets).
- Silent 5-item pre-launch safety check (pausing with a dialog only on issues or manual inspection) and automatic exit-IP timezone/language alignment.
- One-click data directory migration (including `proxy-subscriptions.json`) and `.miragebackup` (`scrypt + AES-256-GCM`) encrypted offline backups.
- Loopback-only (`127.0.0.1:18922`) Guarded CDP, REST, and MCP control plane with `mr_live_` token authentication, Bezier humanized input shaping, and atomic single-owner session locking (`409 PROFILE_BUSY`).
- Nx 24 modular monorepo architecture (`apps/desktop`, `apps/web`, `libs/*`) enforced by CI layering and UI copy policy tests.

### 中文说明

- 支持双核 C++ 原生抗指纹引擎：默认主内核 `fingerprint-chromium` 148（32-bit 确定性硬件噪声、零 JS Hook、零扩展），以及可选按需下载的 `Camoufox` 159（Firefox C++ 原生抗指纹内核）。
- 开箱内置 `sing-box` 1.14.4 代理核心，支持订阅链接同步（Clash YAML/JSON、Base64 节点列表）与手动代理节点（HTTP/HTTPS/SOCKS5/VLESS/VMess/Trojan/SS/Hysteria2/TUIC）。
- 基于 Tailwind CSS v4 + HeroUI v3 + Zustand v5 重构多主题工作台（柔雾 Pastel Silk、纯白、深色、跟随系统），启用全新 Mirage 柔雾双影 M 品牌标识。
- 支持每环境自动窗口配色与离线专属 `mirage-startpage.html` 起始页（固定于书签栏首位，规避 Windows Chromium 148 `Secure Preferences` HMAC 校验重置）。
- 支持启动前静默 5 项安全自检（全部通过无感放行，异常或手动点击时弹窗）与代理出口 IP 时区/语言自动对齐。
- 支持一键数据目录迁移（完整迁移 `proxy-subscriptions.json` 等配置）与 `.miragebackup`（`scrypt + AES-256-GCM`）离线加密备份。
- 内置仅监听 `127.0.0.1:18922` 的 Guarded CDP、REST 与 MCP 控制面，采用 `mr_live_` 令牌鉴权、贝塞尔拟人化输入整形与原子级单会话占用锁（冲突返回 `409 PROFILE_BUSY`）。
- 采用 Nx 24 模块化 Monorepo 架构（`apps/desktop`、`apps/web`、`libs/*`），由 CI 自动校验分层依赖 DAG 与文案规范。
