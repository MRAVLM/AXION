# AXION desktop shell

Tauri 2 + React 19 + TypeScript front end for AXION. The shell drives the real
KeylessAgent Core through the .NET 10 `AxionHost` child process; it contains no fake
backend. See [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

## Layout

```
desktop/
  index.html                 Vite entry
  src/
    main.tsx                 Fonts (@fontsource-variable) + CSS imports
    App.tsx                  Renders AxionApp
    styles/axion.css         Design tokens, glass, ambient, motion, RTL, modes
    styles/axion-redesign.css Glass shell, background themes, animated logo, sessions, Persian text
    axion/
      AxionApp.tsx           Root state, shortcuts, palette, lazy page switch
      bridge.ts              Typed Tauri IPC bridge + method allowlist + pickFiles
      mockBridge.ts          Demo preview (?demo=1 in dev, VITE_AXION_DEMO=1 on Pages)
      i18n.tsx               English / Persian (RTL) dictionary and provider
      theme.ts/text.ts/...   Ambient states, background themes, RTL text, redaction, receipts
      useHost/useWorkspace/useSessions/useSettings.ts
      components/            Brand (animated orb), TitleBar, Sidebar, Inspector, StatusBar, modals, diff...
      pages/                 Agent, Projects, Changes, History, Browser, Remote, Doctor, Settings, About
      __tests__/             8 Vitest suites
    lib/                     splitDiff.ts + highlight.ts (Apache-2.0 attribution)
    assets/brand/            AXION-logo(mian).svg, optimized WebP lockup/mark, icons
  src-tauri/
    src/lib.rs               Tauri commands + 18-method Rust allowlist
    src/host.rs              HostManager: spawn, handshake, correlation, events, shutdown
    tauri.conf.json          Window, strict CSP, resources, bundle config
    capabilities/default.json Minimal window/dialog/opener permissions
    icons/                   Generated with `npx tauri icon src/assets/brand/axion-app-icon.png`
    resources/engine/        Generated host publish output (gitignored)
    resources/remote/        Copied from ../remote by host publish steps (gitignored)
  legacy/                    Untouched upstream Grok Build Desktop tree (reference only)
```

The mobile PWA lives in `../remote/` (zero-build HTML/CSS/JS, manifest, service worker,
icons). It is served by the host's remote server and copied to GitHub Pages at `/remote/`.

## Commands

```bash
npm install
npm run dev            # Vite dev server at http://localhost:1420
npm run build          # tsc + vite build
npm test               # vitest run
npm run tauri dev      # run the desktop app (needs the published host)
npm run tauri build    # build installers (Windows: nsis,msi; Linux: appimage,deb; macOS: app,dmg)
```

Before running the desktop app, publish the host from the repository root.

Windows:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-engine.ps1
```

Linux / macOS:

```bash
cd desktop
RID=linux-x64   # or osx-arm64 on Apple Silicon
dotnet publish ../engine/KeylessAgent/src/UI/ImanSoftware.KeylessAgent.Host/AxionHost.csproj \
  -c Release -r "$RID" --self-contained true --nologo -o "../engine-dist/$RID"
mkdir -p src-tauri/resources/engine src-tauri/resources/remote
cp -R "../engine-dist/$RID/"* src-tauri/resources/engine/
cp -R ../remote/* src-tauri/resources/remote/
chmod +x "src-tauri/resources/engine/AxionHost"
find "src-tauri/resources/engine" -path '*/.playwright/node/*' -type f -name node -exec chmod +x {} +
```

## Host resolution

`src-tauri/src/host.rs` looks for the host in this order:

1. `AXION_HOST_EXE` environment variable (must be an existing file).
2. `AXION_HOST_DLL` environment variable (runs through `dotnet`, local `.dotnet/` or `DOTNET_ROOT`).
3. Tauri resource directory (`resources/engine/AxionHost` or `.exe`, `engine/AxionHost`, then the resource root).
4. Repository `engine-dist/<rid>/AxionHost` (`.exe` on Windows) or host `bin/Release|Debug/net10.0/`.

The host executable name is `AxionHost.exe` on Windows and `AxionHost` on Linux/macOS; the
runtime identifiers are `win-x64`, `osx-arm64`/`osx-x64` and `linux-x64`/`linux-arm64`.

## Demo preview

In Vite dev mode, append `?demo=1` to the URL to render the UI against `mockBridge.ts`
with a fixed demo workspace. The GitHub Pages workflow builds the public demo with
`VITE_AXION_DEMO=1` (https://mravlm.github.io/AXION/). The UI shows "DEMO PREVIEW"
badges. Demo mode is never selected inside Tauri, so the desktop app always uses the real
KeylessAgent runtime.

## Security notes

- CSP: `default-src 'self'; script-src 'self'; style-src 'self'; ... object-src 'none'; frame-ancestors 'none'`.
  Dynamic styling uses React style props/CSSOM, not inline CSS text.
- The webview can call only the six AXION commands, native folder dialog, external URL
  opener, and window controls.
- `ALLOWED_METHODS` in `src-tauri/src/lib.rs` has 18 protocol methods; anything else is
  rejected before reaching .NET.
- Approval prompts are never auto-approved; closing a prompt answers no.
- Undo requires an explicit confirmation dialog and `confirm: true`.

## Testing

```bash
npx tsc --noEmit
npx vitest run
```

Tests cover theme/ambient tokens, background themes, settings migration, English/Persian
dictionary, RTL/text/receipt/redaction helpers, command filtering, diff/highlight safety,
bridge allowlist, and mock bridge behaviour. Rust unit tests live in
`src-tauri/src/host.rs` and `lib.rs` (`cargo test`). The .NET Host tests live in
`../engine/KeylessAgent/src/tests/ImanSoftware.KeylessAgent.Host.Tests`.

## Licensing

AXION © 2026 Amir Ali Marjani (MRAVLM) — امیرعلی مرجانی. Licensed under Apache-2.0. Upstream
Grok Build Desktop notice is preserved in `NOTICE`; KeylessAgent MIT license is preserved
in `../engine/KeylessAgent/LICENSE`. See `../NOTICE` and `../THIRD_PARTY_NOTICES.md`.
