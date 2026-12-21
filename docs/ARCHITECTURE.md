# AXION Architecture

## Overview

AXION is a desktop shell around the real KeylessAgent Core. It has three process layers
and one protocol between the last two:

```
┌──────────────────────────────────────────────────────────────────────┐
│ Tauri Webview (React 19 + TypeScript)                               │
│  AxionApp → useHost / useWorkspace / useSessions / useSettings      │
│  Bridge: invoke("axion_call") · invoke("axion_respond_ui")          │
│          listen("axion:event")                                      │
└───────────────────────────┬──────────────────────────────────────────┘
                            │ Tauri IPC (allowlisted commands only)
┌───────────────────────────▼──────────────────────────────────────────┐
│ Tauri Rust host (desktop/src-tauri)                                  │
│  lib.rs   commands + 18-method ALLOWED_METHODS + unit tests         │
│  host.rs  HostManager: locate/spawn AxionHost, NDJSON handshake,    │
│           request correlation, event forwarding, stderr tail,        │
│           graceful shutdown with kill fallback                       │
└───────────────────────────┬──────────────────────────────────────────┘
                            │ stdin/stdout NDJSON (stderr = diagnostics)
┌───────────────────────────▼──────────────────────────────────────────┐
│ AXION Runtime Host (AxionHost.exe, .NET 10, self-contained)          │
│  ProtocolServer.cs   host.ready, method dispatch, UI callbacks,     │
│                      turn lifecycle, approval/undo/config validation │
│  RemoteServer.cs     authenticated LAN HTTP + SSE server + PWA       │
│  HostUserInterface.cs  IUserInterface implementation over stdio      │
│  KeylessAgent Core   IAgentLoop, tools, approvals, path sandbox,     │
│                      protected branches, backups, undo, dry run      │
└──────────────────────────────────────────────────────────────────────┘
```

AXION does not reimplement agent behavior. The host wraps Core's `IAgentLoop` and
exposes a bounded protocol; the Rust layer and webview cannot call arbitrary shell or
file methods.

## Frontend

- `src/axion/AxionApp.tsx` owns page navigation, settings, host bootstrap, workspace
  state, sessions, ambient accent state, Command Center, Focus/Zen modes and confirm
  dialogs.
- `bridge.ts` wraps Tauri `invoke` and exposes a typed allowlist matching Rust's list.
  In non-Tauri builds (or `?demo=1` during Vite dev) it reports an unavailable host;
  `mockBridge.ts` provides the clearly marked DEMO PREVIEW only in dev.
- `useSessions.ts` manages turns: submits `turn.run`, consumes `axion:event` events
  (status, activity, message, receipt, result, error), routes `ui.*` requests to
  `ApprovalModal`, and records history locally for the session view.
- `useWorkspace.ts` handles folder selection, inspection, git status, file diffs and
  undo (`changes.undo_latest` with `confirm: true`).
- `useHost.ts` bootstraps the host, tracks status/probe/stderr, and restarts it.
- `useSettings.ts` persists UI preferences (design config is fixed; theme density,
  motion, language direction, reduced motion, performance mode, inspector visibility).

Pages: Agent, Activity, Projects, Changes, History, Browser, Remote, Doctor, Settings,
About. The shell adds TitleBar, Sidebar, Inspector, StatusBar, Command Palette and modals.

## Host protocol

Newline-delimited JSON on stdio:

- Request from Rust: `{"id":"<id>","method":"<name>","params":{...}}`
- Response: `{"id":"<id>","result":{...}}` or `{"id":"<id>","error":{"code":"...","message":"..."}}`
- Host event: `{"method":"event","params":{"type":"...","payload":{...}}}`
- Host UI request: `{"id":"ui-N","method":"ui.confirm|ui.ask|ui.choice","params":{...}}`
- Rust answers with `{"id":"ui-N","result":...}` through `axion_respond_ui`.

On startup the host emits `host.ready`; `host.ping` returns the probe with capabilities
(`realAgentLoop: true`, `fakeChat: false`, etc.). Full details are in
[INTEGRATION.md](INTEGRATION.md).

## Workspace and changes flow

1. User picks a folder with the native dialog; `workspace.inspect` validates it.
2. `git.status` and `git.file` populate the Changes page and inspector.
3. `turn.run` executes a Core agent turn with `dryRun`, `pace` and `verbose` options.
4. Core asks for approval through `HostUserInterface`; the host sends `ui.confirm` to
   Rust, which emits an `axion:event`; the webview shows `ApprovalModal`. Closing or
   rejecting answers `{approved: false}`.
5. `turn.run` returns `{status, result, error, startedAt, finishedAt}`. The UI builds an
   execution receipt and refreshes changes.
6. Undo calls `changes.undo_latest` with `{path, confirm: true}` after a confirmation
   dialog; the host refuses without `confirm: true` (`AXION_CONFIRMATION_REQUIRED`).

## Browser integration

`config.set_browser`, `browser.status`, `browser.launch`, `browser.show`, `browser.hide`
and `browser.close` are forwarded to Core's browser settings/window controller. AXION
does not automate logins; Chrome must already be available and, for authenticated sites,
logged in by the user.

## Remote access

`RemoteServer` (inside `AxionHost`) is an authenticated LAN HTTP server started lazily by
`remote.status`. It serves the zero-build PWA in `remote/` and exposes `/api/status`,
`/api/call`, `/api/events` (SSE) and `/api/ui` behind a persisted token; `/api/health` is
public. Remote calls go through `ProtocolServer.InvokeRemoteAsync`, which enforces a
narrow allowlist (`workspace.inspect`, `git.status`, `git.file`, `changes.undo_latest`,
`config.get`, `browser.status`, `diagnostics.system`, `remote.status`, `turn.run`,
`turn.cancel`) and injects the active workspace path. Host events and pending UI
requests are streamed to connected phones; the first answer from desktop or phone wins.

## Packaging

- `scripts/build-engine.ps1` publishes `AxionHost` (`win-x64`, self-contained) into
  `engine-dist/win-x64` and `desktop/src-tauri/resources/engine`, and copies `remote/`
  into `engine-dist/win-x64/remote` and `desktop/src-tauri/resources/remote`.
- On macOS and Linux, CI publishes `AxionHost` for `osx-arm64` or `linux-x64` into
  `engine-dist/<rid>` and `desktop/src-tauri/resources/engine`, copies `remote/` into
  both `engine-dist/<rid>/remote` and `desktop/src-tauri/resources/remote`, and sets the
  executable bit on `AxionHost` and the bundled Playwright Node runtime.
- `desktop/src-tauri/tauri.conf.json` maps `resources/engine` and `resources/remote` in
  map form and uses a strict CSP.
- `.github/workflows/ci.yml` builds Windows x64 (NSIS + MSI), macOS arm64 (app + DMG) and
  Linux x64 (AppImage + deb). A tag push `v*` runs one `release` job after all three
  platform jobs succeed and publishes every asset together in a single GitHub Release.
- `desktop/legacy/` keeps the original Grok Build Desktop tree for attribution/reference;
  it is not built.

## Platform status

Windows 11 x64 is the primary locally tested platform. macOS Apple Silicon
(`aarch64-apple-darwin`) and Linux x64 (`linux-x64`) are built and packaged by GitHub
Actions CI, including Linux AppImage and `.deb` packages. Intel macOS and Linux arm64
packages are not produced yet. AXION 1.0.0 has no silent auto-updater and the installers
are unsigned.
