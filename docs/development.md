# Development & Build Guide

English · [简体中文](development_zh.md)

## Prerequisites

- Node.js `22+` / `24+`
- `pnpm` (`packageManager`: `pnpm@12.30.1`)
- Git

## Local Development

```bash
git clone https://github.com/go-hare/Mirage.git
cd Mirage

# Install dependencies
pnpm install

# Start Vite renderer dev server + Electron
pnpm run dev
```

## Common Verification Commands

```bash
# ESLint across all 15 workspace projects
pnpm run lint

# TypeScript type checks
pnpm run check

# Web unit tests (Vitest)
pnpm run test:web

# Desktop unit, integration, architecture layering & UI copy policy tests
pnpm run test:desktop

# Production build (Vite renderer + Electron main process)
pnpm run build

# Full local CI gate (lint + check + test:web + test:desktop + build)
pnpm run ci
```

To run the real `sing-box` integration tests in `tests/singboxCore.test.js`, first fetch the SHA-256 verified binary (gitignored under `resources/sing-box`):

```bash
pnpm run prepare:singbox
pnpm run test:desktop
```

## End-to-End & Live Audits

```bash
# L2 offline security & anti-detection E2E
pnpm run test:e2e

# Optional L2 live mode against external local proxies (isolated temp userData)
pnpm run test:e2e -- --live --proxy-a=http://127.0.0.1:10808 --proxy-b=http://127.0.0.1:10809

# L3 desktop GUI & MCP client smoke suite (isolated temp userData)
pnpm run test:ui
pnpm run test:ui -- --desktop-only

# L4 on-demand live anti-detect site audit (not run in CI)
pnpm run audit:live -- --proxy="MyProxy"
pnpm run audit:live -- --env="Profile-1"
```

## Local Packaging

Run `pnpm run build` before packaging:

```bash
pnpm run build

# Output installers are written to release/
pnpm run package:win    # Windows x64 NSIS installer (.exe)
pnpm run package:mac    # macOS Apple Silicon (.dmg / .zip, ad-hoc signed)
pnpm run package:linux  # Linux (.AppImage / .deb)
```

## Desktop UI & Copy Guidelines

| Area | Convention |
| :--- | :--- |
| Stack & State | React 19 + Vite 8 + Tailwind CSS v4 + HeroUI v3 + Zustand v5. Shared primitives live in `libs/shared/ui` (`@mirage/shared-ui`). Do not introduce Fluent UI. |
| Themes & Brand | Four theme modes: Pastel Silk (`light`, default), Pure White (`pure-white`), Dark (`dark`), and System (`system`). Brand icon uses `<MirageLogo />` (`assets/icon.svg`). |
| Layering & IPC | All renderer IPC calls must go through `libs/shared/util-desktop`, enforced by [architectureLayering.test.js](../tests/architectureLayering.test.js). |
| Bilingual UI & Copy | Defaults to English (`en-US`) with instant switch to Simplified Chinese (`zh-CN`). Provide both locales via `useI18n()`. Avoid slash-paired dual phrasings, enforced by [uiCopyPolicy.test.js](../tests/uiCopyPolicy.test.js). |
| Layout & A11y | Keep dialogs, rows, and logs readable in narrow viewports and dark/light themes; keep visible keyboard focus and respect `prefers-reduced-motion`. |

## Contributing

Before committing or pushing, verify that changes contain no real proxy nodes, subscription URLs, credentials, local OS usernames, or profile data (see [CONTRIBUTING.md](../CONTRIBUTING.md)).
