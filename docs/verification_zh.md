# 测试体系与验证（Verification）

[English](verification.md) · 简体中文

Mirage 采用四层验证结构，分别覆盖纯业务逻辑与架构约束、离线安全与反检测对抗、桌面 GUI 与 MCP 客户端回归、以及按需外网检测站抽检。

## 1. 四层验证结构

| 层级 | 命令 | 定位与覆盖范围 |
| :--- | :--- | :--- |
| **L1 静态检查、单测与架构约束** | `pnpm run ci`、`pnpm run test:desktop`、`pnpm run test:web`、`pnpm run test:coverage` | 覆盖 ESLint（15 个项目）、TypeScript 类型检查、前端 Vitest、桌面端领域策略/代理/MCP/CDP Guard/备份/起始页单测、5 层单向依赖 DAG 检查（`architectureLayering.test.js`）、文案规范检查（`uiCopyPolicy.test.js`）及完整生产构建。 |
| **L2 安全对抗 E2E** | `pnpm run test:e2e` | 使用本地模拟代理与泄露探针，验证代理独占路由、断网 Fail-Closed 零直连泄露、WebRTC 零泄露、反 Hook（`lies=0`）与跨重启指纹确定性。 |
| **L3 桌面与 MCP 客户端** | `pnpm run test:ui`、`pnpm run test:ui -- --desktop-only` | 使用隔离临时 `userData` 验证 Electron 桌面导航、主题持久化、设置弹窗、代理导入以及真实 MCP / Playwright / DevTools 客户端连接与拟人化输入整形。 |
| **L4 外网检测站抽检** | `pnpm run audit:live -- --proxy="<代理名>"` 或 `--env="<环境名>"` | 手动按需执行（不进离线 CI）。使用真实受管代理抽检 CreepJS、BrowserScan、BrowserLeaks 与 PixelScan 的实际指标。 |

使用自定义数据目录时，可在 `.tmp/e2e-data-dir.txt` 写入该目录绝对路径（单行 UTF-8），或通过 `--kernel=<可执行文件>` 指定内核；`--require-kernel` 可在缺少指纹内核时立即报错。

构建后可运行 `pnpm run test:settings` 验证首次引导、组件安装与失败重试、数据目录切换与复制迁移逻辑（使用临时目录，不会修改真实用户配置）。

## 2. 验收与发布门禁

- **常规改动**：运行 `pnpm run ci`（包含 `lint`、`check`、`test:web`、`test:desktop` 与 `build`）。离线测试使用临时目录与合成配置。
- **代理 / 内核 / CDP / 启动逻辑改动**：追加 L2（`pnpm run test:e2e`）。
- **核心界面 / 弹窗 / 状态流转改动**：追加 L3（`pnpm run test:ui` 或 `--desktop-only`）。
- **Windows 安全防护**：Windows 启动器在拉起全新浏览器目录前会自动合并 Chromium 相关开关并排他写入空密码探测防护字段，在 GitHub 托管 VM 或启用审计的会话中监督浏览器 PID 的异常登录事件（详见 [Chromium 缺陷记录](https://issues.chromium.org/issues/541310282)）。
- **发版与隐私检查**：推送前核查提交历史与 `CHANGELOG.md` 是否与 `package.json` 版本号匹配，避免包含真实代理节点、出口 IP、订阅链接、凭据或本机用户名；外站测试若遇到人机验证单列为 `CAPTCHA/Challenge`，不计为通过。

## 3. 自动化构建与发布流程

- **CI 流水线（[ci.yml](../.github/workflows/ci.yml)）**：向 `main` 推送或提 PR 时，在 Windows 与 Ubuntu 上执行类型检查、Lint、`sing-box` 校验下载、单元与集成测试（含 V8 覆盖率）、构建与桌面 GUI 检查。
- **Release 流水线（[release.yml](../.github/workflows/release.yml)）**：推送与 `package.json` 版本一致的 `v*` 标签后并行构建 Windows (`.exe`)、macOS Apple Silicon (`.dmg` / `.zip`，ad-hoc 签名)、Linux (`.AppImage` / `.deb`)，生成 `SHA256SUMS.txt` 并发布至 GitHub Releases；如需基于已验证产物恢复发布，使用 [resume-release.yml](../.github/workflows/resume-release.yml)。
- **macOS 签名说明**：macOS 包采用 ad-hoc 签名、未经 Apple 公证，由 `scripts/verify-mac-package.mjs` 校验 ARM64 架构、签名完整性与权限，不做实机 GUI 验收声明；首次打开如被拦截，按 [Apple 指引](https://support.apple.com/en-us/102445)放行。
