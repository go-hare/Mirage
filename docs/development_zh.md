# 开发与构建指南（Development）

[English](development.md) · 简体中文

## 环境要求

- Node.js `22+` / `24+`
- `pnpm`（项目 `packageManager` 为 `pnpm@12.30.1`）
- Git

## 本地开发

```bash
git clone https://github.com/go-hare/Mirage.git
cd Mirage

# 安装依赖
pnpm install

# 启动 Vite 前端热更新 + Electron 开发模式
pnpm run dev
```

## 常用校验命令

```bash
# ESLint 代码规范检查（全工作区 15 个项目）
pnpm run lint

# TypeScript 类型检查
pnpm run check

# 前端 Vitest 单元测试
pnpm run test:web

# 桌面端单元、集成、架构分层与文案策略测试
pnpm run test:desktop

# 完整生产构建（Vite 渲染进程 + Electron 主进程）
pnpm run build

# 一键运行完整 CI 门禁（lint + check + test:web + test:desktop + build）
pnpm run ci
```

如需在本地运行 `tests/singboxCore.test.js` 的真实代理核心集成测试，可先拉取经 SHA-256 校验的 `sing-box` 二进制（`resources/sing-box` 二进制已忽略，不进入 git 仓库）：

```bash
pnpm run prepare:singbox
pnpm run test:desktop
```

## 端到端与真站抽检

```bash
# L2 离线端到端回归（Fail-Closed + 反检测对抗）
pnpm run test:e2e

# 可选：指定外部本地代理执行 L2 线上模式（数据隔离在临时目录，结束后自动清理）
pnpm run test:e2e -- --live --proxy-a=http://127.0.0.1:10808 --proxy-b=http://127.0.0.1:10809

# L3 桌面界面与 MCP 客户端冒烟测试（独立临时 userData）
pnpm run test:ui
pnpm run test:ui -- --desktop-only

# L4 外网真站指纹抽检（手动按需执行，不进 CI）
pnpm run audit:live -- --proxy="MyProxy"
pnpm run audit:live -- --env="Profile-1"
```

## 本地打包安装包

在打包前请先执行 `pnpm run build`：

```bash
pnpm run build

# 按目标平台打包（产物输出至 release/ 目录）
pnpm run package:win    # Windows x64 NSIS 安装包
pnpm run package:mac    # macOS Apple Silicon (.dmg / .zip，ad-hoc 签名)
pnpm run package:linux  # Linux (.AppImage / .deb)
```

## 桌面界面与文案规范

| 维度 | 实现约定 |
| :--- | :--- |
| 技术栈与状态 | React 19 + Vite 8 + Tailwind CSS v4 + HeroUI v3 + Zustand v5；共享原语统一收口在 `libs/shared/ui`（`@mirage/shared-ui`），禁止引入 Fluent UI 或直接跨层调用 `window.electronAPI`。 |
| 主题与配色 | 支持四套模式：柔雾 Pastel Silk（`light` 默认）、纯白极简（`pure-white`）、深色主题（`dark`）与跟随系统（`system`）；品牌 Logo 统一使用 `<MirageLogo />`（`assets/icon.svg` 柔雾双影 M）。 |
| 架构与网关 | 前端所有 IPC 请求必须经过 `libs/shared/util-desktop`，由 [architectureLayering.test.js](../tests/architectureLayering.test.js) 自动校验。 |
| 双语与文案 | 默认英文（`en-US`）并支持一键切换简体中文（`zh-CN`）。所有用户可见文案需通过 `useI18n()` 提供双语；禁止在界面文案中使用斜杠堆叠双近义词，由 [uiCopyPolicy.test.js](../tests/uiCopyPolicy.test.js) 自动检查。 |
| 布局与交互 | 遵循窄窗口与深浅主题可读性，危险操作（如「结束运行」、删除）使用明确视觉区分与二次确认；键盘焦点清晰可见，动效尊重 `prefers-reduced-motion`。 |

## 贡献约定

提交与推送前请核查变更，确保不包含真实代理节点、订阅链接、凭据、本地路径用户名或用户数据文件（详见 [CONTRIBUTING.md](../CONTRIBUTING.md)）。
