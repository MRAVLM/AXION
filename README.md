<p align="center">
  <img src="desktop/src/assets/brand/axion-logo.png" alt="AXION — Engineered for Intelligence" width="420">
</p>

<h1 align="center">AXION</h1>

<p align="center"><strong>ENGINEERED FOR INTELLIGENCE</strong></p>

AXION is a desktop coding environment for [KeylessAgent](https://github.com/ImanEstiri/KeylessAgent).
It pairs a Tauri + React glass shell with the real KeylessAgent Core .NET 10 engine.
Every agent turn runs in a workspace you choose, asks for approval before guarded
operations, shows execution receipts, and keeps a backup so the latest change can be undone.

The main logo is `desktop/src/assets/brand/AXION-logo(mian).svg`; the app uses renders
derived from it (`axion-logo.webp`, `axion-mark.webp`, `axion-app-icon.png`).

Online demo (UI preview, no real agent): **https://mravlm.github.io/AXION/**
Windows installer downloads: **https://github.com/MRAVLM/AXION/releases**

## What is in this repository

| Path | Contents |
| --- | --- |
| `desktop/` | Tauri 2 + React 19 + TypeScript desktop shell, design system, tests |
| `engine/KeylessAgent/` | Upstream KeylessAgent .NET 10 engine, including `AxionHost` |
| `docs/` | Architecture, design system, integration protocol, security, development |
| `scripts/` | Helper scripts (local .NET SDK download, host publish, brand asset optimization) |
| `.github/workflows/` | CI + Windows MSVC installer + GitHub Release, and GitHub Pages demo |
| `tests/host_smoke.py` | End-to-end protocol smoke test against the published `AxionHost.exe` |
| `desktop/legacy/` | Preserved upstream Grok Build Desktop tree and historical docs |

## Features

- **Agent** workspace with real `IAgentLoop` turns, streamed activity, inline diff previews, execution receipts and cancellable runs.
- **Session and project management** in the sidebar: switch projects, open folders, create, switch, rename and delete sessions.
- **Composer file context**: the paperclip adds files from the workspace. AXION mentions their paths in the request; the Core probe reports `attachments: false`, so this is not a binary upload.
- **Approval gate** backed by host UI callbacks (`ui.confirm`, `ui.ask`, `ui.choice`); closing a prompt answers "no".
- **Projects, Changes, History, Browser, Doctor, Settings, About** pages (lazy-loaded chunks).
- **Shell**: glass title bar, sidebar, inspector, status bar, Command Center (`Ctrl+K`), Focus Mode and Zen Mode.
- **Design system**: logo lockup once in the sidebar, animated orbital logo, changeable background themes from the logo palette plus a custom color, ambient/fixed accent, English and Persian (RTL, Vazirmatn), reduced motion and performance mode.
- **Security**: strict CSP, minimal Tauri capabilities, 17-method Rust allowlist, path sandbox and Core approvals untouched.

## Architecture

```
React/TypeScript webview
  └─ invoke("axion_call" | "axion_respond_ui") / listen("axion:event")
Tauri Rust HostManager (allowlist, process lifecycle, UI callback forwarding)
  └─ NDJSON over stdio
AXION Runtime Host (.NET 10, AxionHost)
  └─ KeylessAgent Core (IAgentLoop, tools, approvals, backups, undo)
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

## Quick start (Windows 11, x64)

Prerequisites: Node.js 20+, Rust 1.88+ with the MSVC toolchain and Windows SDK, and
the .NET 10 SDK (installed globally or in `.dotnet/`).

```powershell
# 1. Publish the self-contained .NET host into engine-dist and desktop/src-tauri/resources/engine
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-engine.ps1

# 2. Install and run the desktop shell
cd desktop
npm install
npm run tauri dev
```

If the .NET 10 SDK is not installed, `scripts/download-local-dotnet.ps1` downloads it
into `.dotnet/` (ignored by Git). The engine script uses `./.dotnet/dotnet.exe` automatically.

For a browser-only UI preview without Tauri:

```bash
cd desktop
npm run dev
# open http://localhost:1420/?demo=1
```

The GitHub Pages workflow builds the same preview with `VITE_AXION_DEMO=1` and deploys it
to https://mravlm.github.io/AXION/. Demo mode uses an in-memory mock bridge and is clearly
marked "DEMO PREVIEW"; it is never used as the real backend inside Tauri.

## Tests

```bash
cd desktop && npx tsc --noEmit && npx vitest run && npm run build   # frontend
dotnet test engine/KeylessAgent/src/tests/ImanSoftware.KeylessAgent.Host.Tests/ImanSoftware.KeylessAgent.Host.Tests.csproj -c Release   # .NET Host tests
python tests/host_smoke.py                                         # host protocol smoke test
cd desktop/src-tauri && cargo test                                 # Rust unit tests
```

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for toolchain notes and current
verification limits.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)
- [docs/INTEGRATION.md](docs/INTEGRATION.md)
- [docs/SECURITY.md](docs/SECURITY.md)
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- [desktop/README.md](desktop/README.md)

## Status and limits

- Windows 11 x64 is the first target. Other platforms are not validated yet.
- Real agent turns require a logged-in DeepSeek web chat inside KeylessAgent's dedicated
  Chrome profile (`Browser → Open Chrome`, then sign in once). AXION does not ask for or
  store API keys. The About page explains these steps in the app.
- GitHub Actions (`.github/workflows/ci.yml`, `windows-latest`) runs all tests and builds
  the NSIS + MSI installers with the MSVC toolchain. Tagged pushes (`v*`) publish a new
  GitHub Release; other pushes upload the installers as workflow artifacts. AXION 1.0.0
  has no silent auto-updater. See `docs/DEVELOPMENT.md` for verification status.

## License and attribution

AXION is licensed under Apache-2.0 (see [LICENSE](LICENSE)).
It includes and builds on:

- **KeylessAgent** © 2026 Iman Estiri — MIT, preserved in `engine/KeylessAgent/LICENSE`.
- **Grok Build Desktop** © 2026 Grok Build Desktop contributors — Apache-2.0, preserved in `desktop/LICENSE` and `desktop/NOTICE`, with its tree kept in `desktop/legacy/`.

See [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). AXION is an
independent project and is not affiliated with or endorsed by xAI.
