# AXION Development Guide

Target platforms: **Windows 11 x64** (primary, tested locally), **macOS Apple Silicon**
(`aarch64-apple-darwin`), **Linux x64** (`linux-x64`), and the **Android APK**
(`mobile/android/`). All are built and packaged by GitHub Actions CI. Linux produces
AppImage and `.deb` packages; Android produces `AXION-1.0.0-android.apk`.

## Prerequisites

| Tool | Version / notes |
| --- | --- |
| Node.js + npm | Node 20+ (verified with Node 24) |
| Rust | 1.88+ (`rustup`). Windows MSVC toolchain needs Visual Studio C++ Build Tools **and the Windows SDK** |
| .NET SDK | 10.x. Either on PATH or in `.dotnet/` (`scripts/download-local-dotnet.ps1` downloads 10.0.405). The root `global.json` pins SDK 10.0.203 (`latestFeature`) so CI does not pick a newer preinstalled major. |
| WebView2 | Preinstalled on Windows 11 |
| WebKitGTK 4.1 / GTK 3 | Linux only; see the package list in section 5 |
| Git | For workspace status/diff and source control |

## 1. Engine host

`AxionHost` is the .NET 10 console host around KeylessAgent Core. Publish it
self-contained so the desktop app does not require a machine-wide .NET runtime.

### Windows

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

### Linux / macOS

```bash
# Linux x64: use -r linux-x64 and engine-dist/linux-x64
# macOS arm64: use -r osx-arm64 and engine-dist/osx-arm64
RID=linux-x64
dotnet publish engine/KeylessAgent/src/UI/ImanSoftware.KeylessAgent.Host/AxionHost.csproj \
  -c Release -r "$RID" --self-contained true --nologo -o "engine-dist/$RID"
mkdir -p desktop/src-tauri/resources/engine desktop/src-tauri/resources/remote
cp -R "engine-dist/$RID/"* desktop/src-tauri/resources/engine/
mkdir -p "engine-dist/$RID/remote"
cp -R remote/* "engine-dist/$RID/remote/"
cp -R remote/* desktop/src-tauri/resources/remote/
chmod +x "engine-dist/$RID/AxionHost" desktop/src-tauri/resources/engine/AxionHost
find "engine-dist/$RID" desktop/src-tauri/resources/engine -path '*/.playwright/node/*' -type f -name node -exec chmod +x {} +
```

The executable bit on `AxionHost` and the bundled Playwright Node runtime matters on
Linux/macOS; Tauri preserves file permissions in the AppImage, `.deb` and macOS app.

`desktop/src-tauri/tauri.conf.json` maps the directories in map form
(`"resources/engine": "resources/engine"`, `"resources/remote": "resources/remote"`)
rather than using `resources/engine/*` globs: Tauri's list-glob resource iterator skips
directories, which dropped the nested `.playwright` runtime files from dev builds and installers.

Manual fallback on Windows: run `dotnet publish` without `-o` (the host project hits MSB3094 with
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

# Host protocol smoke test (uses the published AxionHost for this platform)
python tests/host_smoke.py

# Rust unit tests (host allowlist, probe parsing, id parsing, path checks)
cd desktop/src-tauri && cargo test
```

`tests/host_smoke.py` checks startup `host.ready`, probe capabilities (including
`remote: true`), workspace inspect, git status/file, traversal rejection, undo
confirmation gate, approval mode validation, system diagnostics, `remote.status`
(server start, token, LAN addresses, workspace), public `/api/health`, `401` without a
token, unknown method, empty turn rejection and graceful shutdown exit. It picks the
default host path per platform (`win-x64/AxionHost.exe`, `osx-arm64/AxionHost`,
`linux-x64/AxionHost`) or accepts an explicit path argument.

## 4. Remote server and mobile PWA

`RemoteServer.cs` (inside `AxionHost`) starts an authenticated LAN HTTP server when
`remote.status` is first called with a workspace path:

- Default port `17890` (`AXION_REMOTE_PORT` overrides); token generated once and stored
  in `%LOCALAPPDATA%\AXION\remote-token.txt` on Windows or
  `~/.local/share/AXION/remote-token.txt` on Linux/macOS (`AXION_REMOTE_STATE_DIR` /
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

Installers are built by GitHub Actions on every push and pull request:

- `.github/workflows/ci.yml` has five jobs:
  - `windows` on `windows-latest` (MSVC + Windows SDK + WebView2): frontend `npm ci`,
    `tsc --noEmit`, `vitest run`, `npm run build`; .NET Host tests;
    `scripts/build-engine.ps1`; `tests/host_smoke.py`; `cargo test`; then
    `npm run tauri build -- --bundles nsis,msi`; uploads `axion-windows-x64-installer`.
  - `macos` on `macos-latest`: frontend checks; `dotnet publish -r osx-arm64
    --self-contained true` into `engine-dist/osx-arm64` plus `remote/` copies into the
    Tauri resources with executable bits; `npm run tauri build -- --target
    aarch64-apple-darwin --bundles app,dmg`; zips the `.app` with `ditto` and collects the
    `.dmg`; uploads `axion-macos-arm64-installer`.
  - `linux` on `ubuntu-22.04` (24.04's libraries break linuxdeploy): installs Tauri system
    dependencies (`libwebkit2gtk-4.1-dev`,
    `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`,
    `libxdo-dev`, `libssl-dev`, `build-essential`, `curl`, `wget`, `file`, and
    `libfuse2t64`/`libfuse2` when available); frontend checks; .NET Host tests;
    `dotnet publish -r linux-x64 --self-contained true` into `engine-dist/linux-x64` plus
    `remote/` copies with executable bits; host protocol smoke test; `cargo test`;
    `npm run tauri build -- --bundles appimage,deb` (with `APPIMAGE_EXTRACT_AND_RUN=1` and
    `NO_STRIP=true`, because linuxdeploy's old strip fails on modern `.relr.dyn` sections,
    and removing the optional `libcoreclrtraceptprovider.so`, whose `liblttng-ust.so.0`
    dependency Ubuntu 22.04+ no longer ships);
    uploads `axion-linux-x64-installer` containing the `.AppImage` and `.deb`.
  - `android` on `ubuntu-latest`: Java 17, Android SDK platform 35 + build-tools 35.0.0,
    Gradle 8.9; runs `gradle assembleRelease` in `mobile/android` (the Gradle task copies
    `remote/` into the APK assets); uploads `AXION-1.0.0-android.apk` as
    `axion-android-apk`.
  - `release` (tag pushes `v*` only, after all platform jobs succeed): downloads all
    workflow artifacts with `actions/download-artifact@v4` (`merge-multiple: true`) and
    publishes them together in **one GitHub Release** using
    `softprops/action-gh-release@v2` with `body_path: docs/RELEASE_NOTES.md`. Assets:
    Windows NSIS `.exe` + MSI `.msi`, macOS `.dmg` + `.app.zip`, Linux `.AppImage` + `.deb`,
    Android `.apk`.
- Non-tag pushes upload the platform installers as workflow artifacts only. There is no
  silent auto-updater in 1.0.0.
- `.github/workflows/pages.yml` builds the online demo with `VITE_AXION_DEMO=1` and
  `--base=./`, copies `remote/` to `dist/remote`, and deploys it to GitHub Pages
  (https://mravlm.github.io/AXION/ and https://mravlm.github.io/AXION/remote/).

Local equivalent for the installer (optional, needs the platform toolchain):

```bash
# Windows
cd desktop
npm run tauri build -- --bundles nsis,msi

# Linux
cd desktop
npm run tauri build -- --bundles appimage,deb

# macOS arm64
cd desktop
npm run tauri build -- --target aarch64-apple-darwin --bundles app,dmg
```

Artifacts appear under `desktop/src-tauri/target/release/bundle/` (or
`target/aarch64-apple-darwin/release/bundle/` on macOS). Tauri downloads NSIS/WiX and
AppImage tooling on first run; signing is not configured, so all installers are unsigned.
`Cargo.toml` uses a size-oriented release profile (`opt-level = "s"`, fat LTO,
`codegen-units = 1`, `panic = "abort"`, `strip = true`). Frontend pages are lazy-loaded
and brand WebP images are generated by `python scripts/optimize-brand-assets.py`.

## Toolchain notes and local verification limits

These notes describe the machine used for local verification; they are not requirements for
normal development with a full toolchain install.

- **Apostrophe in the workspace path**: `rc.exe` cannot compile Tauri's generated
  resource file when the repository path contains `'` (`H:\code's\...`). Build/package a
  copy at a clean path (e.g. `H:\axion-clean`) or use a path without apostrophes.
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
- Keep these workarounds outside the repository (`H:/axion-clean`, etc.); nothing from
  them is committed.
- Linux AppImage/`.deb` cannot be launched on the Windows development machine; they are
  validated by the GitHub Actions Linux job (host tests, smoke test, Rust tests, bundle
  build) and by inspecting the downloaded release assets.

## Verified in the current pass

| Check | Result |
| --- | --- |
| Frontend typecheck (`tsc --noEmit`) | pass |
| Frontend tests (`vitest run`) | 8 files, 41 tests pass |
| Frontend production build (`npm run build`) | pass (lazy pages + vendor chunks) |
| .NET Host integration tests (xUnit, `Host.Tests` project) | pass (incl. remote server tests) |
| Host compile + self-contained publish + copy | pass (host + `remote/` copied) |
| Host protocol smoke test (`tests/host_smoke.py`) | pass (all checks, including remote status/health/401 and graceful shutdown) |
| Remote server unit tests | 4 pass: auth/health/static, remote.status allowlist, SSE UI request/answer round-trip, chunked request body |
| Tauri dev build (`cargo build`, clean-path copy) | pass; resources map copies `.playwright` into `target/debug/resources/engine` |
| Rust unit tests | 6 passed (GNU rlib-only copy; see workarounds above) |
| Live AXION turn through desktop app + KeylessAgent DeepSeek Chrome profile | pass: `AXION_OK`, status `completed`, approval modal `ui.choice` |
| Demo preview UI (`?demo=1`) in browser | checked: send turn, session list, theme/persian switch, About |
| GitHub Actions CI + Pages | Windows, macOS and Linux jobs + single release job on tag `v*`; Pages demo at https://mravlm.github.io/AXION/ |

## Upstream trees

- `desktop/legacy/` is the original Grok Build Desktop tree (Apache-2.0), preserved for
  attribution and reference. It is excluded from the active build.
- `engine/KeylessAgent/` is the upstream KeylessAgent engine (MIT); AXION fixes are limited
  to the host/protocol layer and cross-platform browser/process compatibility (Chrome
  lookup and launch, process inspection, shell/environment probing) without changing
  Core's security behavior.
- Upstream git histories are preserved via merge commits on branch `axion`; remotes
  `upstream-desktop` and `upstream-engine` point to the origin projects.
- AXION fix in `HostUserInterface.ConfirmAsync`: the desktop sends `{approved: bool}`
  for `ui.confirm`; the host now accepts that object and a raw boolean, and treats
  anything else as `false`.

## License and copyright

AXION © 2026 Amir Ali Marjani (MRAVLM) — امیرعلی مرجانی. Licensed under Apache-2.0
(see `LICENSE` and `NOTICE`). KeylessAgent is MIT (`engine/KeylessAgent/LICENSE`); Grok
Build Desktop is Apache-2.0 (`desktop/LICENSE`, `desktop/NOTICE`).
