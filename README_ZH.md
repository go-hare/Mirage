<div align="center">

<img src="assets/icon.png" alt="Mirage" width="72" />

# Mirage

**专为多账号隔离与 AI Agent 打造的开源本地指纹浏览器**

[![CI](https://github.com/go-hare/Mirage/actions/workflows/ci.yml/badge.svg)](https://github.com/go-hare/Mirage/actions/workflows/ci.yml)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue.svg)](https://github.com/go-hare/Mirage)
[![License](https://img.shields.io/badge/license-AGPL--3.0%20%7C%20Commercial-orange.svg)](LICENSE)

[English](README.md) · 简体中文

[核心特色](#核心特色) · [安装](#安装) · [手动使用](#手动使用) · [AI Agent 接入](#ai-agent-接入) · [测试与验证](#测试与验证) · [许可证](#许可证)

</div>

---

**Mirage** 是一款开源、本地优先（Local-First）的**指纹浏览器（防关联多账号浏览器）**，专为多账号隔离与 **AI Agent** 自动化设计。每个环境拥有独立本地沙盒、持久化 C++ 原生抗指纹内核及内置 Fail-Closed 代理隧道——既可手动管理多账号，也能通过内置 **MCP + Guarded CDP** 让 AI Agent 安全操作同一个已登录会话。

<p align="center">
  <img src="docs/images/overview-zh.png" alt="Mirage 工作台总览" width="100%" />
</p>

## 核心特色

- **双核 C++ 原生抗指纹**：主内核采用 `fingerprint-chromium` 148（独立 32-bit 种子驱动 Canvas、Audio、Font、ClientRects 与 GPU 硬件噪声，**默认零 JS Hook、零扩展**）；可选按需在**设置 → 组件**下载安装 `Camoufox` 159（Firefox C++ 原生抗指纹内核）。
- **内置 Fail-Closed 零泄露代理**：开箱内置 `sing-box` 1.14.4（无需手动下载），支持订阅链接同步与手动代理节点（HTTP/HTTPS/SOCKS5/VLESS/VMess/Trojan/SS/Hysteria2/TUIC 及 Clash YAML/JSON）；阻断 QUIC/UDP、WebRTC 与本地 DNS 泄露，断线绝不回退直连并立即切断 CDP；启动前静默执行 5 项防泄露自检并自动对齐出口 IP 的时区与语言。
- **控制面 + Guarded CDP 解耦**：内置 **MCP**（HTTP/stdio）与 **REST**（`/api/v1/*`）负责环境生命周期、换 IP 与 Cookie 管理；页面交互交由标准 Guarded CDP（`127.0.0.1:18922`，`mr_live_` 访问令牌鉴权，支持贝塞尔拟人化输入整形与原子级单会话锁，冲突返回 `409 PROFILE_BUSY`）。
- **100% 本地优先与多主题工作台**：零云端同步、零遥测；凭据经系统密钥链（`safeStorage`）加密，支持 `.miragebackup`（`scrypt + AES-256-GCM`）离线备份与一键数据目录迁移；提供柔雾 Pastel Silk、纯白、深色、跟随系统四套主题、每环境自动窗口配色及专属 `Mirage 起始页`。

```text
AI Agent（Claude Code / Cursor / Codex / Windsurf / Cline / Playwright）
  ├── 控制面 ──► Mirage 内置 MCP（/mcp、stdio）· REST（/api/v1/*）
  └── 数据面 ──► @playwright/mcp · chrome-devtools-mcp · connectOverCDP
                             ▼
            Mirage Guarded CDP（127.0.0.1:18922 · mr_live_ 令牌 · 拟人化输入）
                             ▼
     独立指纹环境（fingerprint-chromium / Camoufox）──► 内置 Fail-Closed sing-box 隧道
```

## 安装

- **从源码运行**（需 Git + Node.js `22+` / `24+` + `pnpm`）：
  ```bash
  git clone https://github.com/go-hare/Mirage.git && cd Mirage && pnpm install && pnpm run dev
  ```
- **本地打包安装包**：
  ```bash
  pnpm run package:win     # Windows NSIS (.exe)
  pnpm run package:mac     # macOS Apple Silicon (.dmg / .zip，ad-hoc 签名)
  pnpm run package:linux   # Linux (.AppImage / .deb)
  ```
- **首次启动引导**：`sing-box` 1.14.4 已内置开箱即用。确认数据目录后，前往**设置 → 组件**下载经 SHA-256 校验的 `fingerprint-chromium`（主内核），也可按需选装 `Camoufox` 159（Firefox，默认不下载，约 1.29 GB）。

## 手动使用

1. **添加代理**（直连可跳过）：点击侧边栏**添加订阅**，选择**订阅与节点链接**（支持订阅同步、分享链接、Clash YAML/JSON）或**手动代理**保存并检测出口 IP。
2. **新建环境**：点击侧边栏**新建环境**，选择持久或临时模式、浏览器内核（`fingerprint-chromium` / `Camoufox`）、指纹预设并绑定代理（支持批量创建并按顺序轮询分配代理）。
3. **启动浏览器**：点击**启动浏览器**。启动前静默执行安全自检（全部通过时无感放行，仅在异常或手动点击安全自检时弹窗），时区与语言默认自动对齐代理出口，并自动打开专属 `Mirage 起始页`。
4. **日常管理**：在环境详情页可执行**切换到窗口**、**结束运行**、**安全自检**、**重置种子**、**清理缓存**或彻底重置沙盒、复制环境与移入回收站；顶栏支持多窗口宫格平铺与底部日志抽屉；**设置 → 常规**支持 `.miragebackup` 加密备份与数据目录迁移。

## AI Agent 接入

1. **开启本地服务**：进入**设置 → 自动化与 MCP**，打开**启用本地自动化服务**（仅监听 `127.0.0.1:18922` 并校验访问令牌，建议保持开启**输入拟人化整形**），点击**测试连接**确认就绪。
2. **复制配置**：在下方切换 **Playwright MCP**、**DevTools MCP** 或 **CDP Script** 标签，点击**复制配置**即可得到带当前 `mr_live_` 令牌的完整接入文本（请仅写入本地客户端配置，切勿泄露；随时可点击**重置令牌**吊销旧连接）。
3. **粘贴到 AI 客户端或脚本**：

   **MCP 客户端**（默认槽单任务配置，适用 Claude Code、Cursor、Windsurf、Cline；Codex 请改写为 TOML）：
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
   （偏好 `chrome-devtools-mcp@1.14.0` 可切换至 **DevTools MCP** 标签；仅支持 stdio 的客户端可运行 `node scripts/mcp-stdio.mjs` 并传入 `MIRAGE_API_URL` 与 `MIRAGE_API_TOKEN`。）

   **Playwright / CDP 脚本**（多环境并发推荐，需先安装 `npm i playwright`）：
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
   （并发场景务必连接各环境专属 `wsEndpoint` 并复用 `browser.contexts()[0]`，不要调用 `newContext()`；任务结束断开 CDP 即可让环境立即回归空闲。）

4. **内置 MCP 工具**：提供 `list_profiles`、`start_profile`、`stop_profile`、`switch_active_profile`、`manage_profile`（创建、克隆、换 IP、清缓存、导入/导出 Cookie）及 `mirage://playbook`、`mirage://diagnostics`。

## 测试与验证

| 层级 | 命令 | 范围 |
| :--- | :--- | :--- |
| **L1 静态检查与单测** | `pnpm run ci` · `pnpm run test:desktop` · `pnpm run test:web` | Lint、类型检查、桌面与前端单元/架构分层/文案策略测试及构建 |
| **L2 安全对抗 E2E** | `pnpm run test:e2e` | 离线代理隔离、Fail-Closed 断网零直连、WebRTC 防泄露与反 Hook 验证 |
| **L3 桌面与 MCP** | `pnpm run test:ui` · `pnpm run test:ui -- --desktop-only` | 完整桌面 GUI + 真实 Playwright/DevTools MCP 与 CDP 客户端 |
| **L4 外网真站抽检** | `pnpm run audit:live -- --proxy="<代理名>"` | 按需抽检 CreepJS、BrowserScan、BrowserLeaks 与 PixelScan |

详见[验证文档](docs/verification_zh.md)。

## 文档

- [架构设计](docs/architecture_zh.md) · [产品定位](docs/product_zh.md) · [验证记录](docs/verification_zh.md) · [路线图](ROADMAP_ZH.md) · [更新日志](CHANGELOG.md) · [开发与打包](docs/development_zh.md) · [贡献指南](CONTRIBUTING.md) · [安全策略](SECURITY.md)

## 许可证

采用 **GNU AGPL v3.0（`AGPL-3.0-only`）与商业授权双许可**（个人及遵循 AGPL-3.0 的开源使用免费；闭源分发或商业集成需商业授权）。Mirage 名称与图标保留商标权；内置及可选组件 `sing-box`、`fingerprint-chromium` 与 `Camoufox` 遵循各自上游许可证。[LICENSE](LICENSE) · [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)
