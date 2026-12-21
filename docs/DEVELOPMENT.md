# AXION Development Guide

Target platforms: **Windows 11 x64** (primary, tested locally) and **macOS Apple Silicon**
(`aarch64-apple-darwin`, built by GitHub Actions CI). Linux is not packaged yet.

## Prerequisites

| Tool | Version / notes |
| --- | --- |
| Node.js + npm | Node 20+ (verified with Node 24) |
| Rust | 1.88+ (`rustup`). Windows MSVC toolchain needs Visual Studio C++ Build Tools **and the Windows SDK** |
| .NET SDK | 10.x. Either on PATH or in `.dotnet/` (`scripts/download-local-dotnet.ps1` downloads 10.0.405). The root `global.json` pins SDK 10.0.203 (`latestFeature`) so CI does not pick a newer preinstalled major. |
| WebView2 | Preinstalled on Windows 11 |
| Git | For workspace status/diff and source control |

## 1. Engine host

`AxionHost` is the .NET 10 console host around KeylessAgent Core. Publish it
self-contained so the desktop app does not require a machine-wide .NET runtime:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-engine.ps1
```

The script:

1. Resolves `dotnet` (`./.dotnet/dotnet.exe`, `DOTNET_ROOT`, or PATH) and checks it can
   target .NET 10.
2. Restores the win-x64 runtime pack if needed.
3. Publishes `engine/KeylessAgent/src/UI/ImanSoftware.KeylessAgent.Host/AxionHost.csproj`
   (`-c Release -r win-x64 --self-contained true`).
4. Copies the publish output (minus `.pdb`/`.xml`) to `engine-dist/win-x64/` and
   `desktop/src-tauri/resources/engine/` (both gitignored), then copies the `remote/`
   PWA into `engine-dist/win-x64/remote/` and `desktop/src-tauri/resources/remote/`
   (gitignored, regenerated from `remote/`).

`desktop/src-tauri/tauri.conf.json` maps the directories in map form
(`"resources/engine": "resources/engine"`, `"resources/remote": "resources/remote"`)
rather than using `resources/engine/*` globs: Tauri's list-glob resource iterator skips
directories, which dropped the nested `.playwright` runtime files from dev builds and installers.

Manual fallback: run `dotnet publish` without `-o` (the host project hits MSB3094 with
`-o`), then copy files from
`engine/KeylessAgent/src/UI/ImanSoftware.KeylessAgent.Host/bin/Release/net10.0/win-x64/publish/`.

## 2. Desktop shell

```bash
cd desktop
npm install
npm run tauri dev
```

Other commands:

```bash
npm run dev        # Vite only; append ?demo=1 for the dev-only preview
npm run build      # tsc + vite build
npm test           # vitest run
npx tsc --noEmit   # typecheck
```

## 3. Tests

```bash
# Frontend: 8 test files
cd desktop && npx tsc --noEmit && npx vitest run && npm run build

# .NET Host integration tests (in-process protocol harness over channel-backed stdio)
dotnet test engine/KeylessAgent/src/tests/ImanSoftware.KeylessAgent.Host.Tests/ImanSoftware.KeylessAgent.Host.Tests.csproj -c Release

# Host protocol smoke test (uses the published AxionHost.exe)
python tests/host_smoke.py

# Rust unit tests (host allowlist, probe parsing, id parsing, path checks)
cd desktop/src-tauri && cargo test
```

`tests/host_smoke.py` checks startup `host.ready`, probe capabilities (including
`remote: true`), workspace inspect, git status/file, traversal rejection, undo
confirmation gate, approval mode validation, system diagnostics, `remote.status`
(server start, token, LAN addresses, workspace), public `/api/health`, `401` without a
token, unknown method, empty turn rejection and graceful shutdown exit.

## 4. Remote server and mobile PWA

`RemoteServer.cs` (inside `AxionHost`) starts an authenticated LAN HTTP server when
`remote.status` is first called with a workspace path:

- Default port `17890` (`AXION_REMOTE_PORT` overrides); token generated once and stored
  in `%LOCALAPPDATA%\AXION\remote-token.txt` (`AXION_REMOTE_STATE_DIR` /
  `AXION_REMOTE_TOKEN` override for tests).
- Static PWA files are served from `remote/` (resolved via `AXION_REMOTE_DIR`, next to
  the host, or parent directories). The same folder is copied to GitHub Pages at
  `/remote/`.
- Routes: `GET /api/health` (public), `GET /api/status`, `POST /api/call`
  (`{method, params}` with workspace auto-injection), `GET /api/events` (SSE with pending
  UI request replay and 15 s keepalive), `POST /api/ui` (approval/ask/choice answers).
  Every `/api/*` route except health requires the token (query or Bearer, constant-time
  comparison).
- Remote method allowlist: `workspace.inspect`, `git.status`, `git.file`,
  `changes.undo_latest`, `config.get`, `browser.status`, `diagnostics.system`, `turn.run`,
  `turn.cancel`, `remote.status`. Shell/execution methods are never forwarded.
- The desktop `Remote` page calls `remote.status`, shows server state, LAN URLs, a QR
  code (npm `qrcode`), copyable link/token and the GitHub Pages preview link.
- The phone app is zero-build vanilla JS in `remote/` (`index.html`, `app.js`,
  `styles.css`, `manifest.webmanifest`, `sw.js`, icons). It is installable when served
  over the LAN address; the HTTPS Pages copy cannot call a local `http://` host and says
  so on its connect screen.

## 5. Installers and CI

Installers are built by GitHub Actions, not on the development machine:

- `.github/workflows/ci.yml` has two jobs:
  - `windows` on `windows-latest` (MSVC + Windows SDK + WebView2): frontend `npm ci`,
    `tsc --noEmit`, `vitest run`, `npm run build`; .NET Host tests;
    `scripts/build-engine.ps1`; `tests/host_smoke.py`; `cargo test`; then
    `npm run tauri build -- --bundles nsis,msi`.
  - `macos` on `macos-latest`: frontend checks; `dotnet publish -r osx-arm64
    --self-contained true` into `engine-dist/osx-arm64` plus `remote/` copies into the
    Tauri resources; `npm run tauri build -- --target aarch64-apple-darwin --bundles app,dmg`;
    zips the `.app` with `ditto` and collects the `.dmg`.
- Installers are uploaded as the `axion-windows-x64-installer` and
  `axion-macos-arm64-installer` workflow artifacts on every run. A tag push `v*` also
  creates a GitHub Release with the NSIS `.exe`, MSI `.msi`, `.app.zip` and `.dmg`.
  There is no silent auto-updater in 1.0.0.
- `.github/workflows/pages.yml` builds the online demo with `VITE_AXION_DEMO=1` and
  `--base=./`, copies `remote/` to `dist/remote`, and deploys it to GitHub Pages
  (https://mravlm.github.io/AXION/ and https://mravlm.github.io/AXION/remote/).

Local equivalent for the installer (optional, needs MSVC build tools + Windows SDK):

```bash
cd desktop
npm run tauri build
```

Artifacts appear under `desktop/src-tauri/target/release/bundle/`. Tauri downloads NSIS
and WiX tooling on first run; signing is not configured. Windows builds are unsigned.
`Cargo.toml` uses a size-oriented release profile (`opt-level = "s"`, fat LTO,
`codegen-units = 1`, `panic = "abort"`, `strip = true`). Frontend pages are lazy-loaded
and brand WebP images are generated by `python scripts/optimize-brand-assets.py`.

## Toolchain notes and local verification limits

These notes describe the machine used for the current verification pass; they are not
requirements for normal development with a full Visual Studio Build Tools install.

- **Apostrophe in the workspace path**: `rc.exe` cannot compile Tauri's generated
  resource file when the repository path contains `'` (`H:\code's\...`). Build/package a
  copy at a clean path (e.g. `H:\axion-live`) or use a path without apostrophes.
- **Missing Windows SDK** (older machine note): without `rc.exe` and Windows SDK libraries,
  install "Desktop development with C++" to use `cargo test`/`npm run tauri build` normally.
- **GNU toolchain workaround** (used to validate Rust code and build a release exe
  locally): portable WinLibs MinGW (`dlltool.exe`, `gcc.exe`, `windres.exe`) added to
  PATH, `cargo +stable-x86_64-pc-windows-gnu`, and a **copy of `desktop/` at a path
  without an apostrophe** (the workspace path contains `code's`; GNU windres/ld in the
  toolchain cannot handle `'` in resource paths).
  - Cargo 1.99's nested build-script layout conflicts with `tauri-build` 2.6.3's GNU
    branch; creating `<target>/<profile>/build/build` lets the build script proceed.
  - `cargo test` on the GNU target hits a binutils `export ordinal too large` error when
    linking the `cdylib`; tests pass when run in the copy with `crate-type = ["rlib"]`.
    Do not commit that manifest change for MSVC builds.
  - The GNU release executable runs on Windows and links WebView2; installer bundling
    was not completed in this pass.
- Keep these workarounds outside the repository (`H:/axion-build`, `H:/axion-test-src`);
  nothing from them is committed.

## Verified in the current pass

| Check | Result |
| --- | --- |
| Frontend typecheck (`tsc --noEmit`) | pass |
| Frontend tests (`vitest run`) | 8 files, 41 tests pass |
| Frontend production build (`npm run build`) | pass (lazy pages + vendor chunks) |
| .NET Host integration tests (xUnit, `Host.Tests` project) | 21 tests pass (incl. 4 remote server tests) |
| Host compile + self-contained publish + copy | pass (host + `remote/` copied) |
| Host protocol smoke test (`tests/host_smoke.py`) | pass (all checks, including remote status/health/401 and graceful shutdown) |
| Remote server unit tests | 4 pass: auth/health/static, remote.status allowlist, SSE UI request/answer round-trip, chunked request body |
| Tauri dev build (`cargo build`, clean-path copy) | pass; resources map copies `.playwright` (117 files) into `target/debug/resources/engine` |
| Rust unit tests | 6 passed (GNU rlib-only copy; see workarounds above) |
| Live AXION turn through desktop app + KeylessAgent DeepSeek Chrome profile | pass: `AXION_OK`, status `completed`, branch `agent/20261220-1148-test`, change set `selectors.json`, approval modal `ui.choice` |
| Demo preview UI (`?demo=1`) in browser | checked: send turn, session list, theme/persian switch, About |
| Tauri installer bundle (NSIS/MSI) | built by GitHub Actions only (not built locally) |
| GitHub Actions CI + Pages | verified on branch `axion` after enabling Pages workflow build |

## Upstream trees

- `desktop/legacy/` is the original Grok Build Desktop tree (Apache-2.0), preserved for
  attribution and reference. It is excluded from the active build.
- `engine/KeylessAgent/` is the upstream KeylessAgent engine (MIT); only the host project
  and protocol server received AXION fixes (shutdown cancellation and protocol handling).
- Upstream git histories are preserved via merge commits on branch `axion`; remotes
  `upstream-desktop` and `upstream-engine` point to the origin projects.
- AXION fix in `HostUserInterface.ConfirmAsync`: the desktop sends `{approved: bool}`
  for `ui.confirm`; the host now accepts that object and a raw boolean, and treats
  anything else as `false`.
