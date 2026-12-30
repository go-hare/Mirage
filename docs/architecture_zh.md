# 架构与核心机制（Architecture）

[English](architecture.md) · 简体中文

本文档说明 Mirage 的双核抗指纹隔离机制、内置 Fail-Closed 代理隧道、本地自动化控制面以及 Nx Monorepo 代码目录结构。

## 1. 双核 C++ 原生抗指纹引擎

每个环境使用独立的本地沙盒目录与持久化指纹种子，支持以下两种纯原生 C++ 抗指纹内核：

| 引擎 | 适用场景 | 核心机制 |
| :--- | :--- | :--- |
| **Fingerprint Chromium 148（主内核）** | 默认推荐，覆盖绝大多数多账号防关联与 AI Agent 自动化场景 | 每环境持久化独立 32-bit 确定性种子，在 C++ 引擎层完成 Canvas / WebGL / Audio / Fonts / ClientRects / 硬件核心数与视口隔离；**零 JS 原型链 Hook、零扩展**；内置按环境自动分配的窗口主题配色与离线 `mirage-startpage.html` 起始页（同步固定在书签栏首位，避免触发 Windows Chromium 148 `Secure Preferences` 的 HMAC 校验回滚） |
| **Camoufox 159（Firefox · 可选）** | 需要与 Chromium 渲染特征区分的跨内核隔离场景 | 基于 Camoucat 官方 Release 的 Firefox 159 C++ 原生抗指纹内核，默认不下载（约 1.29 GB）；用户在「设置 → 组件」按需下载校验后，即可在新建或编辑环境时自由切换 |

## 2. 内置 Fail-Closed 代理防泄露机制

Mirage 开箱内置经过 SHA-256 校验的 `SagerNet/sing-box` 1.14.4 核心（无需用户手动下载），支持订阅链接同步（含 Clash YAML/JSON 与 Base64 节点列表）以及手动代理节点（HTTP、HTTPS、SOCKS5、VLESS、VMess、Trojan、Shadowsocks、Hysteria2 与 TUIC）。

系统在浏览器与代理两层同步实施 Fail-Closed 约束：

- **禁止直连回退**：托管代理配置拒绝 `direct` 出口回退；上游断开或 `sing-box` 异常退出时立即阻断流量，并切断对应 Guarded CDP 连接。
- **阻断 UDP / QUIC 绕过**：启动参数注入 `--disable-quic` 与 `--proxy-bypass-list=<-loopback>`，并在原生 `Preferences` 中锁定 WebRTC 策略为 `disable_non_proxied_udp`。
- **远程 DNS 解析**：域名解析经由代理隧道在远端完成，避免本地 DNS 泄露。
- **凭据加密与审计**：代理订阅与节点凭据经系统密钥链（Electron `safeStorage`）加密存储；底部日志抽屉实时展示代理外联目标域名并脱敏敏感信息。

## 3. 环境一致性与静默安全自检

- **单飞自动对齐**：默认遵循「跟随代理（按出口 IP 自动匹配）」，启动前复用单飞 HTTPS `CONNECT` 出口探测自动对齐 IANA 时区与语言（同时覆盖主线程与 Dedicated/Shared Web Worker，并内置国家默认时区兜底）。
- **启动前防呆护栏**：核验内核就绪状态、绑定代理运行状态以及时区/语言与出口地区一致性，冲突时提供一键对齐修复。
- **静默 5 项安全自检**：启动前自动核验代理与出口 IP、时区/地理位置、语言策略、WebRTC & DNS 防泄露与内核状态；全部通过时无感静默放行，仅在出现异常或用户手动点击「安全自检」时弹窗展示报告。

## 4. 供应链安全与 SHA-256 校验

- **内置代理核心**：`sing-box` 1.14.4 在构建打包阶段经 `scripts/prepare-singbox.js` 校验官方 SHA-256 后内置于安装包的 `resources/sing-box` 中。
- **按需下载浏览器内核**：`fingerprint-chromium` 148 与可选的 `Camoufox` 159 由用户在「设置 → 组件」中按需下载，仅允许通过 HTTPS 访问官方 GitHub 域名白名单，解压前强制校验 GitHub Release 官方 SHA-256 摘要，校验失败立即中止并删除临时文件。
- **统一数据目录**：内核存放于 `<数据目录>/kernels/`，环境沙盒存放于 `<数据目录>/environments/`，与配置文件同树便于整体迁移或通过「设置 → 常规」一键切换目录。

## 5. 本地自动化与 Guarded CDP

桌面应用提供可选的本地自动化服务，默认关闭；启用后仅监听本机回环地址 `127.0.0.1`（默认端口 `18922`），使用 `mr_live_` 前缀访问令牌鉴权。`--tray` 支持驻留系统托盘。

| 职责 | 入口 | 行为 |
| :--- | :--- | :--- |
| 环境管理（控制面） | REST `/api/v1/profiles` 系列端点、内置 MCP（`POST /mcp` 或 stdio 桥接） | 共用环境服务。MCP 提供 `list_profiles`、`start_profile`、`stop_profile`、`switch_active_profile`、`manage_profile`，编排指引位于 `mirage://playbook`，诊断信息位于 `mirage://diagnostics`。 |
| 页面操作（数据面） | 环境专属 CDP 发现端点与 WebSocket | Playwright / Puppeteer 可直接连接 `wsEndpoint`；MCP 客户端可搭配 `@playwright/mcp` 或 `chrome-devtools-mcp` 操作页面。 |

- **原子单会话占用与双向诊断**：桌面端与自动化端共用 `ProxyCoordinator` 串行化单环境启停；活跃 CDP 会话、进行中的启停操作或异常代理会将环境自动排除出 `status=idle`；`cdpGuardRelay` 在升级握手前执行原子单会话锁，冲突请求（竞争 `start_profile`、无 `force: true` 的 `stop_profile` 或 CDP 连接）立即返回 `409 PROFILE_BUSY` 并同步写入应用审计日志。
- **会话保护与拟人化整形**：客户端复用默认上下文 `browser.contexts()[0]`；网关拦截 `Target.createBrowserContext` 及外部覆盖时区/语言/地理位置/视口/UA 的指令。开启「输入拟人化整形」后，按会话顺序将点击、滚轮与键入整形为贝塞尔轨迹与自然击键节拍；绑定代理断开时立即关闭连接并中止排队操作。参见 [cdpGuardPolicy.js](../apps/desktop/src/domain/cdpGuardPolicy.js) 与 [cdpGuardRelay.js](../apps/desktop/src/transport/cdpGuardRelay.js)。
- **访问边界**：浏览器调试端口随机分配且对外隐藏；HTTP 与 WebSocket 严格校验回环 `Host` 并拒绝携带 `Origin` 的跨站请求。已覆盖的客户端验证口径见 [验收与测试文档](verification_zh.md)。

## 6. 离线加密备份与原生 CDP 会话工具

- **离线加密备份（`.miragebackup`）**：通过 [encryptedBackup.js](../apps/desktop/src/domain/encryptedBackup.js) 与 [backupService.js](../apps/desktop/src/services/backupService.js)，基于随机 16 字节盐的 `scrypt` 密钥派生与 `AES-256-GCM` 认证加密，将设置、重加密后的代理/订阅配置、环境元数据与 32-bit 指纹种子打包为本地归档（排除体积较大的浏览器缓存与 User Data）。
- **免扩展工具集**：通过私有 CDP 会话直接导入/导出 JSON 与 Netscape Cookie（[cookieCodec.js](../apps/desktop/src/domain/cookieCodec.js)），执行拟人化键入（[humanTypingPolicy.js](../apps/desktop/src/domain/humanTypingPolicy.js)），并依据目标显示器工作区进行多窗口宫格平铺（[windowTiling.js](../apps/desktop/src/domain/windowTiling.js)）。

## 7. Nx Monorepo 与自底向上分层架构

仓库采用 **Nx 24 + React 19 + Vite 8 + Tailwind CSS v4 + HeroUI v3 + Zustand v5 + Electron 44 + Node 24 ESM**，主进程与前端均遵循严格单向依赖 DAG，由 [architectureLayering.test.js](../tests/architectureLayering.test.js) 在 CI 中自动校验：

```text
Mirage/
├── apps/
│   ├── desktop/src/                  # Electron 主进程（5 层单向依赖 DAG）
│   │   ├── domain/                   #   [L0] 纯领域规则与安全策略（零 I/O、零 Electron）
│   │   ├── repositories/             #   [L1a] SQLite 与 safeStorage 加密持久化仓库
│   │   ├── drivers/                  #   [L1b] OS、sing-box、CDP、探测与文件驱动
│   │   ├── services/                 #   [L2] 业务编排服务（环境/启动/代理/订阅/内核/备份/自动化）
│   │   ├── ipc/                      #   [L3a] ipcMain.handle 适配器与参数校验
│   │   ├── transport/                #   [L3b] 127.0.0.1 Guarded CDP 与 MCP 服务
│   │   ├── app/                      #   [L3c] 窗口、托盘、订阅抓取与日志缓冲外壳
│   │   ├── preload.cjs               #   隔离的 contextBridge 预加载桥接
│   │   └── main.ts                   #   [L4] 组合根与生命周期管理
│   └── web/src/app/                  # React 渲染进程应用壳（侧栏、顶栏、通知、样式入口）
├── libs/                             # Nx 模块化前端库（通过 tsconfig path alias 隔离）
│   ├── environments/{data-access,feature}/  # 环境列表、详情页、创建/编辑弹窗、回收站
│   ├── proxies/{data-access,feature}/       # 订阅管理、手动节点、批量导入与配置抽屉
│   ├── logs/{data-access,feature}/          # 底部日志抽屉与审计日志视图
│   ├── settings/{data-access,feature}/      # 常规、组件、自动化与 MCP、关于及首次引导
│   └── shared/
│       ├── util-domain/              # 共享领域类型与纯工具
│       ├── util-i18n/                # 中英双语文案与后端错误翻译
│       ├── util-desktop/             # 唯一允许访问 window.electronAPI 的类型化 IPC 网关
│       ├── data-access-ui/           # 通知与错误格式化共享状态
│       └── ui/                       # HeroUI v3 封装、MirageLogo 与 Pastel Silk 设计令牌
├── tests/                            # L1 单元、集成、架构分层与文案策略测试
└── scripts/                          # 打包、截图、L2 E2E、L3 UI 与 L4 外站抽检脚本
```
