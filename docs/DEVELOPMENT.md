# AXION Development Guide

Target platform for the first release: **Windows 11 x64**. macOS/Linux are not validated.

## Prerequisites

| Tool | Version / notes |
| --- | --- |
| Node.js + npm | Node 20+ (verified with Node 24) |
| Rust | 1.88+ (`rustup`). Windows MSVC toolchain needs Visual Studio C++ Build Tools **and the Windows SDK** |
| .NET SDK | 10.x. Either on PATH or in `.dotnet/` (`scripts/download-local-dotnet.ps1` downloads 10.0.405) |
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
   `desktop/src-tauri/resources/engine/` (both gitignored).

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
# Frontend: 7 test files
cd desktop && npx tsc --noEmit && npx vitest run && npm run build

# Host protocol smoke test (uses the published AxionHost.exe)
python tests/host_smoke.py

# Rust unit tests (host allowlist, probe parsing, id parsing, path checks)
cd desktop/src-tauri && cargo test
```

`tests/host_smoke.py` checks startup `host.ready`, probe capabilities, workspace inspect,
git status/file, traversal rejection, undo confirmation gate, approval mode validation,
system diagnostics, unknown method, empty turn rejection and graceful shutdown exit.

## 4. Installers

With a complete MSVC Rust toolchain + Windows SDK:

```bash
cd desktop
npm run tauri build
```

Artifacts appear under `desktop/src-tauri/target/release/bundle/`. Tauri downloads NSIS
and WiX tooling on first run; signing is not configured. Windows builds are unsigned.

## Toolchain notes and local verification limits

These notes describe the machine used for the current verification pass; they are not
requirements for normal development with a full Visual Studio Build Tools install.

- **Missing Windows SDK**: the default MSVC linker (`link.exe`) fails because
  `rc.exe` and Windows SDK libraries are absent. Install "Desktop development with C++"
  (which includes the Windows SDK) to use `cargo test`/`npm run tauri build` normally.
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
| Frontend tests (`vitest run`) | 7 files, 34 tests pass |
| Frontend production build (`npm run build`) | pass (large-chunk warning only) |
| Host compile + self-contained publish + copy | pass |
| Host protocol smoke test (`tests/host_smoke.py`) | pass (all checks, including graceful shutdown) |
| Rust `cargo check` (GNU, clean-path copy) | pass |
| Rust unit tests `cargo test` (GNU, rlib-only test copy) | 6 passed |
| Rust release binary (`cargo build --release --bin axion-desktop`, GNU copy) | pass, 23.7 MB exe |
| Tauri installer bundle (NSIS/MSI) | not built (no MSVC Windows SDK; GNU bundle not attempted) |
| Live agent turn against a real LLM / logged-in Chrome | not verified (requires provider session) |
| Tauri window visual / runtime check | not verified end-to-end |

## Upstream trees

- `desktop/legacy/` is the original Grok Build Desktop tree (Apache-2.0), preserved for
  attribution and reference. It is excluded from the active build.
- `engine/KeylessAgent/` is the upstream KeylessAgent engine (MIT); only the host project
  and protocol server received AXION fixes (shutdown cancellation and protocol handling).
- Upstream git histories are preserved via merge commits on branch `axion`; remotes
  `upstream-desktop` and `upstream-engine` point to the origin projects.
