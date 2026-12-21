<p align="center">
  <img src="desktop/src/assets/brand/axion-logo.png" alt="AXION — Engineered for Intelligence" width="420">
</p>

<h1 align="center">AXION</h1>

<p align="center"><strong>ENGINEERED FOR INTELLIGENCE</strong></p>

AXION is a desktop coding environment for [KeylessAgent](https://github.com/ImanEstiri/KeylessAgent).
It pairs a Tauri 2 + React 19 glass shell with the real KeylessAgent Core .NET 10 engine.
Every agent turn runs in a workspace you choose, asks for approval before guarded
operations, shows execution receipts, and keeps a backup so the latest change can be undone.

The main logo is `desktop/src/assets/brand/AXION-logo(mian).svg`; the app uses renders
derived from it (`axion-logo.webp`, `axion-mark.webp`, `axion-app-icon.png`).

| Link | URL |
| --- | --- |
| Download all installers (Windows, macOS, Linux) | **https://github.com/MRAVLM/AXION/releases** |
| Online demo (UI preview, no real agent) | **https://mravlm.github.io/AXION/** |
| Mobile web app (installable PWA preview) | **https://mravlm.github.io/AXION/remote/** |
| Source repository | **https://github.com/MRAVLM/AXION** |

---

## Install AXION

Every tagged release (`v*`) publishes **one GitHub Release** containing the Windows,
macOS, Linux and Android packages together. Download the file that matches your computer
or phone from the [latest release](https://github.com/MRAVLM/AXION/releases).

| Platform | Architecture | Release assets | Notes |
| --- | --- | --- | --- |
| Windows 11 / 10 | x64 | `AXION_1.0.0_x64-setup.exe` (NSIS installer) or `AXION_1.0.0_x64_en-US.msi` (MSI) | WebView2 is preinstalled on Windows 11 |
| macOS | Apple Silicon (arm64) | `AXION_1.0.0_aarch64.dmg` or `AXION-macos-arm64.app.zip` | Intel Macs are not packaged yet |
| Linux | x64 | `AXION_1.0.0_amd64.AppImage` (portable) or `AXION_1.0.0_amd64.deb` (Debian/Ubuntu) | Needs WebKitGTK 4.1 (Ubuntu 22.04+, Debian 12+) |
| Android | arm64 / x64 phones and tablets | `AXION-1.0.0-android.apk` (mobile companion app) | Android 7.0+; connects to AXION on your computer over the same Wi-Fi |

> Release builds are **unsigned** in 1.0.0 (no code-signing certificate is configured yet).
> Windows SmartScreen and macOS Gatekeeper therefore show a warning on first launch; the
> steps below explain how to allow the app you downloaded from this repository.

### Windows (x64)

1. Download either the NSIS setup `.exe` or the `.msi` package from the release.
2. Run it. If Microsoft Defender SmartScreen appears, choose **More info → Run anyway**.
3. Follow the installer and launch **AXION** from the Start menu or desktop shortcut.
4. Windows may ask once for permission to use private networks when you enable Remote
   access — allow it for your home/office Wi-Fi so your phone can connect.

### macOS (Apple Silicon)

1. Download the `.dmg` (recommended) or the `.app.zip` from the release.
2. Open the `.dmg` and drag **AXION** into **Applications** (for the zip, unzip it and move
   `AXION.app` to Applications).
3. The build is not notarized yet. The first time, right-click **AXION.app → Open → Open**,
   or remove the quarantine flag from Terminal:

   ```bash
   xattr -dr com.apple.quarantine /Applications/AXION.app
   ```

4. If macOS says the app is damaged, confirm you moved it to Applications and run the
   `xattr` command above, then open it again.
5. If you enable Remote access and macOS asks whether to allow incoming connections, allow
   it for your local network.

### Linux (x64)

Choose **AppImage** for a portable app or **.deb** for a system install on Debian/Ubuntu.

**AppImage (recommended for any distribution):**

```bash
chmod +x AXION_1.0.0_amd64.AppImage
./AXION_1.0.0_amd64.AppImage
```

If FUSE is not installed, either install it (`sudo apt install libfuse2t64` on Ubuntu
24.04+, or `libfuse2` on older releases) or run the AppImage without FUSE:

```bash
./AXION_1.0.0_amd64.AppImage --appimage-extract-and-run
```

**Debian / Ubuntu `.deb`:**

```bash
sudo apt install ./AXION_1.0.0_amd64.deb
# If apt reports missing dependencies:
sudo apt -f install
axion-desktop
```

You can also launch **AXION** from your applications menu. The desktop package needs
WebKitGTK 4.1 (`libwebkit2gtk-4.1-0`), GTK 3 and the Ayatana AppIndicator library; these
are present on Ubuntu 22.04+/24.04+ and Debian 12+, or can be installed with:

```bash
sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1 librsvg2-2
```

On Linux/macOS, Chromium can be used instead of Google Chrome; AXION auto-detects common
Chrome/Chromium paths, or you can set the path explicitly in **Settings → Browser**.

### Android (mobile app)

The Android app is the AXION Remote companion app. It bundles the same mobile web app as
the PWA, wrapped in a native WebView, and controls AXION on your computer over the same
Wi-Fi.

1. Download `AXION-1.0.0-android.apk` from the release.
2. On your phone, allow **Install unknown apps** for the browser or file manager, then
   open the APK and tap **Install**. Android may warn that the app is from an unknown
   source or built for testing because 1.0.0 is signed with a local key.
3. Start AXION on the computer, open a workspace, then open the **Remote** page.
4. Open the **AXION** app on the phone. On the connect screen, enter the **AXION address**
   (for example `http://192.168.1.20:17890`) and paste the **remote token** from the
   desktop Remote page, then tap **Connect**. Both devices must be on the same Wi-Fi.

The APK is signed with the standard local debug key in 1.0.0, so it installs directly on
any Android 7.0+ phone or emulator. A release keystore and Play Store listing are not set
up yet.

---

## First run: connect DeepSeek (no API keys)

AXION does **not** ask for, store or use DeepSeek API keys. It drives the real DeepSeek
web chat through KeylessAgent's dedicated Chrome profile, exactly as a signed-in user
would. The login stays in that isolated Chrome profile on your computer.

1. Launch AXION and open a project folder (**Projects → Open folder**, or the folder
   picker on the Agent page). AXION creates a git-backed workspace configuration on first
   use; open a Git repository for the best experience.
2. Go to **Browser** and press **Launch browser** (or **Open Chrome** in the setup card).
   AXION starts Chrome/Chromium with its own profile directory and remote-debugging port.
3. In that Chrome window, sign in at **https://chat.deepseek.com/** once. Complete any
   verification DeepSeek asks for. The session is saved inside the dedicated profile.
4. Return to AXION and go to **Agent**. Write a request and send it. Every turn runs
   through KeylessAgent Core; guarded operations pause and ask for your approval.
5. Keep the dedicated Chrome window available while AXION works. Use **Browser → Show
   window / Hide window** to bring it forward or tuck it into the corner. **Browser →
   Close dedicated Chrome** closes only the AXION-owned profile process.

The dedicated profile path is shown in **Browser → Dedicated profile**. Typical defaults:

| OS | Chrome profile | Remote token |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%\KeylessAgent\chrome-profile` | `%LOCALAPPDATA%\AXION\remote-token.txt` |
| Linux / macOS | `~/.local/share/KeylessAgent/chrome-profile` | `~/.local/share/AXION/remote-token.txt` |

AXION never reads browser cookies, passwords or tokens. If Chrome is installed in a
non-standard location, open **Settings → Browser** and set **Chrome path**, or edit
`Browser.ChromePath` in the workspace's `keyless.json`.

---

## Using AXION

- **Agent** — send a request to the real `IAgentLoop`; watch streamed activity, tool calls,
  inline diffs, command output and execution receipts. Runs can be cancelled while active.
- **Approvals** — guarded actions open an approval prompt (`ui.confirm`, `ui.ask`,
  `ui.choice`). Closing or rejecting a prompt answers "no". Approval mode can be changed in
  **Settings** (`Ask`, `AutoSafe`, `Auto`), and Core's policies remain in force.
- **Changes and undo** — the Changes page shows git status and file diffs; **Undo latest**
  asks for confirmation and restores from Core's backup of the latest change.
- **Sessions and projects** — the sidebar switches projects and sessions, creates, renames
  and deletes sessions, and remembers locally recorded history.
- **Composer attachments** — the paperclip adds workspace files as path context. The Core
  probe reports `attachments: false`, so this is not a binary upload.
- **Command Center** — press `Ctrl+K` (`Cmd+K` on macOS) for navigation and actions.
  Focus Mode and Zen Mode reduce the interface while you work.
- **Browser** — live status of the dedicated profile, debug port, Chrome path, chat
  diagnostics and window show/hide/close controls.
- **Doctor** — real checks for the runtime host, .NET, KeylessAgent Core, Git, workspace
  permissions, tools, Chrome/profile and application storage, plus the host stderr tail.
- **Settings** — themes, ambient/fixed accent, English/Persian (RTL), reduced motion,
  performance mode, approval mode and browser options.
- **About** — version, runtime probe, licenses, notices and copyright information.

---

## Remote access and mobile PWA

AXION Remote lets a phone on the same Wi-Fi/LAN send commands, answer approvals and
review changes while the desktop keeps working.

1. Open a workspace on the desktop, then open the **Remote** page. The authenticated LAN
   server starts on port **17890** (override with `AXION_REMOTE_PORT`).
2. Connect your phone to the **same Wi-Fi network** as the computer.
3. Scan the QR code on the Remote page, or copy the **Mobile link** and open it in Chrome
   or Safari. The link includes the access token:
   `http://<LAN-IP>:17890/?token=<token>`.
4. Use the browser's **Add to Home Screen** / **Install app** action to install the PWA.
   It is served from the bundled `remote/` folder on your LAN.
5. The access token is persisted in the token file shown in the table above. It can be
   overridden for testing with `AXION_REMOTE_TOKEN`, and the state directory with
   `AXION_REMOTE_STATE_DIR`. Treat the token as a password: anyone with it on your LAN can
   reach the remote allowlist.

Notes:

- The remote API forwards only a narrow allowlist (`workspace.inspect`, `git.status`,
  `git.file`, `changes.undo_latest`, `config.get`, `browser.status`,
  `diagnostics.system`, `turn.run`, `turn.cancel`, `remote.status`). Shell execution and
  arbitrary file access are never exposed. The first answer to a pending approval from
  desktop or phone wins.
- Windows Defender Firewall may ask once to allow AXION on private networks — allow it.
  On Linux, allow TCP 17890 through `ufw`/`firewalld` if a firewall is enabled. On macOS,
  allow incoming connections if the firewall prompts.
- The GitHub Pages copy at https://mravlm.github.io/AXION/remote/ is an **installable
  preview only**: browsers block an HTTPS page from calling a local `http://` host. Use the
  LAN link from the desktop **Remote** page for real control.

---

## Troubleshooting

| Problem | What to do |
| --- | --- |
| **Runtime host is offline** | Open **Doctor** and read the host error/stderr tail. Reinstall from the release or rebuild the host (`scripts/build-engine.ps1` on Windows, or the `dotnet publish` command below). Check that `AXION_HOST_EXE` / `AXION_HOST_DLL` do not point to a missing file. |
| **Chrome not found / Launch browser fails** | Install Google Chrome or Chromium, or set **Settings → Browser → Chrome path** to the executable. Linux examples: `/usr/bin/google-chrome`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`. macOS: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. |
| **Agent says DeepSeek is not logged in** | Open the dedicated Chrome window from **Browser**, sign in at `https://chat.deepseek.com/` in that window, complete verification, then send the request again. Do not use your normal Chrome profile — AXION uses the isolated profile shown on the Browser page. |
| **Remote page will not open on my phone** | Confirm phone and computer are on the same Wi-Fi (not guest/isolated Wi-Fi), use the exact `http://<LAN-IP>:17890/?token=...` link, and allow port 17890 through the firewall. Refresh **Remote** after changing networks. |
| **Remote shows no LAN address** | Connect the computer to Wi-Fi or Ethernet (not only a loopback/VPN adapter) and press **Refresh status**. |
| **AppImage will not start** | `chmod +x` the file. If FUSE is missing, install `libfuse2`/`libfuse2t64` or run with `--appimage-extract-and-run`. |
| **`.deb` install reports missing dependencies** | Run `sudo apt -f install`, or install `libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1 librsvg2-2`. |
| **macOS blocks the app** | Right-click **Open** the first time, or run `xattr -dr com.apple.quarantine /Applications/AXION.app`. |
| **Windows SmartScreen warning** | Choose **More info → Run anyway**; 1.0.0 installers are unsigned. |
| **Build fails on a path with an apostrophe** | `cargo`/`tauri-winres` can fail when the repository path contains `'`. Build from a copy at a clean path (for example `C:\axion-build` or `H:\axion-clean`). |
| **Doctor shows a warning for a tool** | Warnings are informational; the agent only needs tools for commands it actually runs. Install Git, Node.js, Python or .NET as needed for your project. |

---

## What is in this repository

| Path | Contents |
| --- | --- |
| `desktop/` | Tauri 2 + React 19 + TypeScript desktop shell, design system, tests |
| `engine/KeylessAgent/` | Upstream KeylessAgent .NET 10 engine, including `AxionHost` |
| `remote/` | Zero-build mobile web app (PWA) served by the host for phone control on the same Wi-Fi |
| `mobile/android/` | Android WebView shell that packages the `remote/` PWA into the release APK |
| `docs/` | Architecture, design system, integration protocol, security, development, release notes |
| `scripts/` | Helper scripts (local .NET SDK download, host publish, brand asset optimization) |
| `.github/workflows/` | CI + Windows/macOS/Linux installers + single GitHub Release job, and GitHub Pages demo |
| `tests/host_smoke.py` | End-to-end protocol smoke test against the published `AxionHost` |
| `desktop/legacy/` | Preserved upstream Grok Build Desktop tree and historical docs |

## Features

- **Agent** workspace with real `IAgentLoop` turns, streamed activity, inline diff previews, terminal-style command output, execution receipts and cancellable runs. The agent can create, read, edit, rename and delete files, manage folders, and run allowlisted terminal commands with live output; guarded actions still pass through approval prompts.
- **Session and project management** in the sidebar: switch projects, open folders, create, switch, rename and delete sessions.
- **Composer file context**: the paperclip adds files from the workspace. AXION mentions their paths in the request; the Core probe reports `attachments: false`, so this is not a binary upload.
- **Approval gate** backed by host UI callbacks (`ui.confirm`, `ui.ask`, `ui.choice`); closing a prompt answers "no".
- **Remote page and mobile app**: an authenticated LAN server (default port 17890, token in the per-user AXION data folder) serves the installable PWA in `remote/`. Scan the QR code or open the token link on a phone on the same Wi-Fi to send commands, answer approvals, view terminal output and review changes. The remote API forwards only an allowlist (no shell execution).
- **Projects, Changes, History, Browser, Remote, Doctor, Settings, About** pages (lazy-loaded chunks).
- **Hidden Chrome**: the auto-launched KeylessAgent Chrome profile can run in `WindowMode: "Hidden"` (tiny-corner geometry so automation stays out of the way while Chrome still renders unthrottled; Windows additionally applies a tool-window style).
- **Shell**: glass title bar, sidebar, inspector, status bar, Command Center (`Ctrl+K`), Focus Mode and Zen Mode. Window decorations are drawn by the app itself (native decorations off), so there is only one set of minimize/maximize/close controls.
- **Design system**: logo lockup once in the sidebar, animated orbital logo, changeable background themes from the logo palette plus a custom color, ambient/fixed accent, English and Persian (RTL, Vazirmatn), reduced motion and performance mode.
- **Security**: strict CSP, minimal Tauri capabilities, 18-method Rust allowlist, path sandbox, Core approvals untouched and a token-authenticated remote allowlist.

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

## Build from source

### Windows 11 (x64)

Prerequisites: Node.js 20+, Rust 1.88+ with the MSVC toolchain and Windows SDK, and
the .NET 10 SDK (installed globally or in `.dotnet/`).

```powershell
# 1. Publish the self-contained .NET host into engine-dist and desktop/src-tauri/resources/{engine,remote}
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-engine.ps1

# 2. Install and run the desktop shell
cd desktop
npm install
npm run tauri dev

# 3. Build installers (NSIS + MSI)
npm run tauri build -- --bundles nsis,msi
```

If the .NET 10 SDK is not installed, `scripts/download-local-dotnet.ps1` downloads it
into `.dotnet/` (ignored by Git). The engine script uses `./.dotnet/dotnet.exe` automatically.

### Linux / macOS

Prerequisites: Node.js 20+, Rust 1.88+, .NET 10 SDK, Git, and on Linux the Tauri system
packages:

```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev patchelf libxdo-dev libssl-dev build-essential curl wget file
```

Publish the self-contained host for your platform and copy the PWA resources:

```bash
# Linux x64: use -r linux-x64 and engine-dist/linux-x64; macOS arm64: -r osx-arm64 and engine-dist/osx-arm64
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

cd desktop
npm install
npm run tauri dev

# Package (Linux: AppImage + deb; macOS arm64: app + dmg)
npm run tauri build -- --bundles appimage,deb
# macOS: npm run tauri build -- --target aarch64-apple-darwin --bundles app,dmg
```

### Browser-only UI preview

For a browser-only UI preview without Tauri:

```bash
cd desktop
npm run dev
# open http://localhost:1420/?demo=1
```

The GitHub Pages workflow builds the same preview with `VITE_AXION_DEMO=1` and deploys it
to https://mravlm.github.io/AXION/. Demo mode uses an in-memory mock bridge and is clearly
marked "DEMO PREVIEW"; it is never used as the real backend inside Tauri.

### Tests

```bash
cd desktop && npx tsc --noEmit && npx vitest run && npm run build   # frontend
dotnet test engine/KeylessAgent/src/tests/ImanSoftware.KeylessAgent.Host.Tests/ImanSoftware.KeylessAgent.Host.Tests.csproj -c Release   # .NET Host tests
python tests/host_smoke.py                                         # host protocol + remote server smoke test
cd desktop/src-tauri && cargo test                                 # Rust unit tests (18-method allowlist)
```

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for toolchain notes, CI job details and
verification limits.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)
- [docs/INTEGRATION.md](docs/INTEGRATION.md)
- [docs/SECURITY.md](docs/SECURITY.md)
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md)
- [desktop/README.md](desktop/README.md)

## Status and limits

- **Windows 11 x64** is the primary locally tested platform. **macOS Apple Silicon**
  (`aarch64-apple-darwin`) and **Linux x64** (`linux-x64`) are built and packaged by
  GitHub Actions CI on every run; the Linux job also runs the host protocol smoke test and
  produces AppImage and `.deb` packages. Intel macOS and Linux arm64 packages are not
  produced yet.
- Real agent turns require a logged-in DeepSeek web chat inside KeylessAgent's dedicated
  Chrome/Chromium profile (`Browser → Launch browser`, then sign in once). AXION does not
  ask for or store API keys. The About page explains these steps in the app.
- Remote control works when the phone is on the same Wi-Fi/LAN and opens the LAN address
  shown in **Remote** (for example `http://192.168.x.x:17890/?token=...`). The GitHub Pages
  copy is an installable preview only, because browsers block an HTTPS page from calling
  a local HTTP address.
- GitHub Actions (`.github/workflows/ci.yml`) runs tests and builds the Windows NSIS + MSI
  installers, the macOS arm64 `.app`/`.dmg`, and the Linux x64 AppImage + `.deb`. Tagged
  pushes (`v*`) run one final `release` job that downloads all platform artifacts and
  publishes them together in a single GitHub Release with these release notes; other pushes
  upload installers as workflow artifacts. AXION 1.0.0 has no silent auto-updater. See
  `docs/DEVELOPMENT.md` for verification status.
- Builds are unsigned: Windows SmartScreen and macOS Gatekeeper warnings are expected until
  signing/notarization certificates are configured.

## License and copyright

**AXION © 2026 Amir Ali Marjani (MRAVLM) — امیرعلی مرجانی.** Licensed under the
Apache License, Version 2.0 (see [LICENSE](LICENSE) and [NOTICE](NOTICE)).

It includes and builds on:

- **KeylessAgent** © 2026 Iman Estiri — MIT, preserved in `engine/KeylessAgent/LICENSE`.
- **Grok Build Desktop** © 2026 Grok Build Desktop contributors — Apache-2.0, preserved in `desktop/LICENSE` and `desktop/NOTICE`, with its tree kept in `desktop/legacy/`.

See [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). AXION is an
independent project and is not affiliated with or endorsed by xAI, SpaceXAI, DeepSeek, or
the KeylessAgent maintainers.
