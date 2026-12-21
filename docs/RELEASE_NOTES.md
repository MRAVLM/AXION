# AXION 1.0.0

**Released:** 2026-12-21

AXION is a desktop coding environment for [KeylessAgent](https://github.com/ImanEstiri/KeylessAgent)
that pairs a Tauri 2 + React 19 glass shell with the real KeylessAgent Core .NET 10 engine.
Every agent turn runs in a workspace you choose, asks for approval before guarded
operations, shows execution receipts, and keeps a backup so the latest change can be undone.

This first tagged release ships **Windows, macOS, Linux and Android packages together in
one GitHub Release**.

## Downloads

Pick the file for your computer. All assets below are attached to this release.

| Platform | Architecture | Asset | Notes |
| --- | --- | --- | --- |
| Windows 10 / 11 | x64 | `AXION_1.0.0_x64-setup.exe` (NSIS) or `AXION_1.0.0_x64_en-US.msi` (MSI) | WebView2 is preinstalled on Windows 11 |
| macOS | Apple Silicon (arm64) | `AXION_1.0.0_aarch64.dmg` or `AXION-macos-arm64.app.zip` | Intel Macs are not packaged yet |
| Linux | x64 | `AXION_1.0.0_amd64.AppImage` (portable) or `AXION_1.0.0_amd64.deb` (Debian/Ubuntu) | Needs WebKitGTK 4.1 (Ubuntu 22.04+, Debian 12+) |
| Android | arm64 / x64 phones and tablets | `AXION-1.0.0-android.apk` (mobile companion app) | Android 7.0+; connects to AXION on your computer over the same Wi-Fi |

> **Unsigned builds:** no code-signing certificate is configured for 1.0.0. Windows
> SmartScreen and macOS Gatekeeper will show a warning on first launch. The steps below
> explain how to allow the app.

## Highlights

- **Real agent runtime** — every turn runs through KeylessAgent Core (`IAgentLoop`), with
  streamed activity, tool calls, inline diffs, command output, execution receipts and
  cancellable runs. No mock backend is used inside the desktop app.
- **Approval gate** — guarded actions pause with `ui.confirm` / `ui.ask` / `ui.choice`
  prompts. Closing or rejecting a prompt answers "no". Core's policies (path sandbox,
  protected branches, backups, undo, dry run) remain in force.
- **Changes and undo** — git status and per-file diffs; **Undo latest** restores from
  Core's backup after an explicit confirmation.
- **Sessions and projects** — open folders, switch projects, create/rename/delete sessions,
  and keep local history.
- **Remote access and installable PWA** — an authenticated LAN server (default port
  `17890`) serves the bundled mobile web app so a phone on the same Wi-Fi can send
  commands, answer approvals and review changes. Shell execution is never exposed remotely.
- **Browser page** — live status of the dedicated KeylessAgent Chrome/Chromium profile,
  debug port, detected browser path, chat diagnostics, and show/hide/close controls.
- **Doctor** — real checks for the runtime host, .NET, KeylessAgent Core, Git, workspace
  permissions, tools, Chrome/profile and application storage, plus the host stderr tail.
- **Shell and design** — glass title bar/sidebar/inspector/status bar, Command Center
  (`Ctrl+K` / `Cmd+K`), Focus and Zen modes, background themes, English and Persian (RTL,
  Vazirmatn), reduced motion and performance mode.
- **Cross-platform engine** — Chrome/Chromium lookup, browser process inspection, shell
  and environment probing now work on Linux and macOS as well as Windows.
- **Android companion app** — `AXION-1.0.0-android.apk` wraps the AXION Remote mobile web
  app in a native WebView. Enter the desktop address and remote token once to send
  commands, answer approvals and review changes from a phone on the same Wi-Fi.
- **One release job** — GitHub Actions tests and builds all platforms on every run;
  a `v*` tag publishes every installer and the Android APK together in this single
  release.

## Install

### Windows (x64)

1. Download either the NSIS setup `.exe` or the `.msi` package.
2. Run it. If Microsoft Defender SmartScreen appears, choose **More info → Run anyway**.
3. Follow the installer and launch **AXION** from the Start menu or desktop shortcut.
4. When you enable Remote access, allow AXION on private networks if Windows Firewall
   asks.

### macOS (Apple Silicon)

1. Download the `.dmg` (recommended) or the `.app.zip`.
2. Open the `.dmg` and drag **AXION** into **Applications** (for the zip, unzip it and move
   `AXION.app` to Applications).
3. The build is not notarized yet. On first launch, right-click **AXION.app → Open → Open**,
   or remove the quarantine flag from Terminal:

   ```bash
   xattr -dr com.apple.quarantine /Applications/AXION.app
   ```

4. If macOS says the app is damaged, confirm you moved it to Applications, run the `xattr`
   command above, and open it again.
5. If macOS asks whether to allow incoming connections for Remote access, allow it on your
   local network.

### Linux (x64)

Choose **AppImage** for a portable app or **.deb** for a system install on Debian/Ubuntu.

**AppImage:**

```bash
chmod +x AXION_1.0.0_amd64.AppImage
./AXION_1.0.0_amd64.AppImage
```

If FUSE is not installed, either install it (`sudo apt install libfuse2t64` on Ubuntu
24.04+, or `libfuse2` on older releases) or run without FUSE:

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

The desktop package needs WebKitGTK 4.1 (`libwebkit2gtk-4.1-0`), GTK 3 and the Ayatana
AppIndicator library; these are present on Ubuntu 22.04+/24.04+ and Debian 12+, or can be
installed with:

```bash
sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1 librsvg2-2
```

On Linux and macOS, Chromium can be used instead of Google Chrome. AXION auto-detects
common Chrome/Chromium paths, or you can set the path explicitly in **Settings → Browser**.

### Android (mobile app)

1. Download `AXION-1.0.0-android.apk`.
2. Allow **Install unknown apps** for your browser or file manager, open the APK and tap
   **Install**. Android may warn about an unknown source because the APK is signed with a
   local key.
3. Start AXION on the computer, open a workspace and open the **Remote** page.
4. Open the **AXION** app on the phone, enter the **AXION address** shown on the desktop
   (for example `http://192.168.1.20:17890`) and paste the **remote token**, then tap
   **Connect**. Both devices must be on the same Wi-Fi.

## First run: connect DeepSeek (no API keys)

AXION does **not** ask for, store or use DeepSeek API keys. It drives the real DeepSeek
web chat through KeylessAgent's dedicated Chrome/Chromium profile, exactly as a signed-in
user would. The login stays in that isolated profile on your computer.

1. Launch AXION and open a project folder (**Projects → Open folder**, or the folder picker
   on the Agent page). A Git repository gives the best experience.
2. Go to **Browser** and press **Launch browser** (or **Open Chrome** in the setup card).
   AXION starts Chrome/Chromium with its own profile directory and remote-debugging port.
3. In that browser window, sign in at **https://chat.deepseek.com/** once and complete any
   verification DeepSeek asks for. The session is saved inside the dedicated profile.
4. Return to AXION and go to **Agent**. Write a request and send it. Guarded operations
   pause and ask for your approval.
5. Keep the dedicated browser window available while AXION works. Use **Browser → Show
   window / Hide window** to bring it forward or tuck it into the corner, and **Close
   dedicated Chrome** to close only the AXION-owned profile process.

Dedicated profile and token locations:

| OS | Chrome/Chromium profile | Remote token |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%\KeylessAgent\chrome-profile` | `%LOCALAPPDATA%\AXION\remote-token.txt` |
| Linux / macOS | `~/.local/share/KeylessAgent/chrome-profile` | `~/.local/share/AXION/remote-token.txt` |

AXION never reads browser cookies, passwords or tokens. If Chrome/Chromium is installed in
a non-standard location, open **Settings → Browser** and set **Chrome path**, or edit
`Browser.ChromePath` in the workspace's `keyless.json`.

## Using AXION

- **Agent** — send a request to the real agent loop; watch streamed activity, tool calls,
  inline diffs, command output and execution receipts. Cancel a run while it is active.
- **Approvals** — guarded actions open an approval prompt. Approval mode can be changed in
  **Settings** (`Ask`, `AutoSafe`, `Auto`); Core's policies remain in force.
- **Changes and undo** — review git status and diffs; **Undo latest** restores from Core's
  backup of the latest change after confirmation.
- **Composer attachments** — the paperclip adds workspace files as path context. The Core
  probe reports `attachments: false`, so this is not a binary upload.
- **Command Center** — press `Ctrl+K` (`Cmd+K` on macOS) for navigation and actions.
- **Settings** — themes, ambient/fixed accent, English/Persian (RTL), reduced motion,
  performance mode, approval mode and browser options.
- **About** — version, runtime probe, licenses, notices and copyright information.

## Remote access and mobile PWA

AXION Remote lets a phone on the same Wi-Fi/LAN send commands, answer approvals and review
changes while the desktop keeps working.

1. Open a workspace on the desktop, then open the **Remote** page. The authenticated LAN
   server starts on port **17890** (override with `AXION_REMOTE_PORT`).
2. Connect your phone to the **same Wi-Fi network** as the computer.
3. Scan the QR code on the Remote page, or copy the **Mobile link** and open it in Chrome
   or Safari: `http://<LAN-IP>:17890/?token=<token>`.
4. Use the browser's **Add to Home Screen** / **Install app** action to install the PWA.
5. The access token is persisted in the token file shown above. It can be overridden for
   testing with `AXION_REMOTE_TOKEN`, and the state directory with
   `AXION_REMOTE_STATE_DIR`. Treat the token as a password.

The remote API forwards only a narrow allowlist (`workspace.inspect`, `git.status`,
`git.file`, `changes.undo_latest`, `config.get`, `browser.status`, `diagnostics.system`,
`turn.run`, `turn.cancel`, `remote.status`). Shell execution and arbitrary file access are
never exposed, and the first answer to a pending approval from desktop or phone wins.

The GitHub Pages copy at <https://mravlm.github.io/AXION/remote/> is an **installable
preview only**: browsers block an HTTPS page from calling a local `http://` host. Use the
LAN link from the desktop **Remote** page for real control.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| **Runtime host is offline** | Open **Doctor** and read the host error/stderr tail. Reinstall from this release or rebuild the host (`scripts/build-engine.ps1` on Windows, or `dotnet publish` as described in the README). Check that `AXION_HOST_EXE` / `AXION_HOST_DLL` do not point to a missing file. |
| **Chrome not found / Launch browser fails** | Install Google Chrome or Chromium, or set **Settings → Browser → Chrome path**. Linux examples: `/usr/bin/google-chrome`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`. macOS: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. |
| **Agent says DeepSeek is not logged in** | Open the dedicated browser window from **Browser**, sign in at `https://chat.deepseek.com/`, complete verification, then send the request again. Use the isolated profile shown on the Browser page, not your normal browser profile. |
| **Remote page will not open on my phone** | Confirm phone and computer are on the same Wi-Fi (not guest/isolated Wi-Fi), use the exact `http://<LAN-IP>:17890/?token=...` link, and allow port 17890 through the firewall (`ufw`/`firewalld` on Linux, macOS firewall prompt, Windows Defender Firewall prompt). Refresh **Remote** after changing networks. |
| **Remote shows no LAN address** | Connect the computer to Wi-Fi or Ethernet (not only loopback/VPN) and press **Refresh status**. |
| **AppImage will not start** | `chmod +x` the file. If FUSE is missing, install `libfuse2`/`libfuse2t64` or run with `--appimage-extract-and-run`. |
| **`.deb` install reports missing dependencies** | Run `sudo apt -f install`, or install `libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1 librsvg2-2`. |
| **macOS blocks the app** | Right-click **Open** the first time, or run `xattr -dr com.apple.quarantine /Applications/AXION.app`. |
| **Windows SmartScreen warning** | Choose **More info → Run anyway**; 1.0.0 installers are unsigned. |
| **Doctor shows a warning for a tool** | Warnings are informational; the agent only needs tools for commands it actually runs. Install Git, Node.js, Python or .NET as needed for your project. |

## Build from source and verification

See [README.md](../README.md) for prerequisites and build commands on Windows, macOS and
Linux, and [docs/DEVELOPMENT.md](DEVELOPMENT.md) for CI job details and verification notes.

Local checks run before this release:

- Frontend: `npx tsc --noEmit`, `npx vitest run`, `npm run build`.
- .NET Host integration tests (Release) and the published host protocol smoke test
  (`tests/host_smoke.py`).
- Rust unit tests (`cargo test`).
- GitHub Actions: Windows x64 NSIS + MSI, macOS arm64 DMG + `.app.zip`, Linux x64 AppImage
  + `.deb`, all uploaded to this single release.

Known limits:

- 1.0.0 has **no silent auto-updater**. Download the new installer for your platform to
  update.
- Installers are unsigned; Windows SmartScreen and macOS Gatekeeper warnings are expected.
- Intel macOS and Linux arm64 packages are not produced yet.
- Real agent turns require a logged-in DeepSeek web chat inside the dedicated
  Chrome/Chromium profile; no API keys are used.

## License and copyright

**AXION © 2026 Amir Ali Marjani (MRAVLM) — امیرعلی مرجانی.** Licensed under the Apache
License, Version 2.0 (see [LICENSE](../LICENSE) and [NOTICE](../NOTICE)).

AXION includes and builds on:

- **KeylessAgent** © 2026 Iman Estiri — MIT, preserved in
  `engine/KeylessAgent/LICENSE`.
- **Grok Build Desktop** © 2026 Grok Build Desktop contributors — Apache-2.0, preserved in
  `desktop/LICENSE` and `desktop/NOTICE`, with its tree kept in `desktop/legacy/`.

See [NOTICE](../NOTICE) and [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md). AXION is an
independent project and is not affiliated with or endorsed by xAI, SpaceXAI, DeepSeek, or
the KeylessAgent maintainers.
