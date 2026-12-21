# AXION Security

AXION is a shell around KeylessAgent Core. Its security stance is to preserve Core's
guarantees and add a narrow, explicit boundary at every layer between the webview and
the engine.

## Preserved Core guarantees

The AxionHost does not weaken or bypass KeylessAgent Core behaviors:

- **Approval gates**: guarded operations go through Core's `IUserInterface`; the host
  routes `ui.confirm`, `ui.ask` and `ui.choice` to the user. Nothing is auto-approved.
- **Protected branches**: Core's protected-branch checks remain in force.
- **Path sandbox**: file tools operate inside the selected workspace; the host checks
  workspace paths and rejects traversal in its own handlers.
- **Backups and undo**: Core writes backups before changes. `changes.undo_latest`
  refuses to run without `confirm: true` (`AXION_CONFIRMATION_REQUIRED`); the UI adds an
  explicit confirmation dialog.
- **Dry run**: `turn.run` forwards `dryRun`, `pace` and `verbose` to Core.
- **Cancellation**: `turn.cancel` and host shutdown cancel the active turn through Core's
  cancellation token.

## Process and IPC boundary

- **Webview → Tauri**: only six commands (`axion_bootstrap`, `axion_host_status`,
  `axion_call`, `axion_respond_ui`, `axion_restart_host`, `axion_shutdown_host`).
  Tauri capabilities allow only window controls, native folder dialog and external URL
  opener (restricted to `https://github.com/MRAVLM/AXION`). No shell or generic FS plugin
  is exposed.
- **Method allowlist**: `ALLOWED_METHODS` in `src-tauri/src/lib.rs` has 18 methods.
  Unknown methods are rejected in Rust before reaching .NET; the host repeats an
  allowlist check. `host.shutdown` is internal to the Rust lifecycle and not callable
  from the webview.
- **Tauri → host**: NDJSON over anonymous pipes. Rust spawns one child process, owns
  stdin/stdout/stderr handles, parses only complete JSON lines with a bounded line size,
  correlates responses by id, times out requests, and caps the retained stderr tail.
  `AxionHost` stdout carries protocol JSON only; diagnostics go to stderr.
- **UI callbacks**: host-initiated UI prompts use unique ids (`ui-N`) tracked in a
  pending map; stale/duplicate/unknown responses are ignored. On shutdown or cancel,
  pending prompts are cancelled so the turn fails safe instead of proceeding.

## Webview hardening

- Strict CSP: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; worker-src 'self'; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'`.
- No `'unsafe-inline'` or `'unsafe-eval'`. Fonts are bundled via npm fontsource.
- Syntax highlighting uses highlight.js class output (no inline styles); diffs and
  markdown are rendered without raw HTML injection. URLs in markdown are filtered and
  external opens go only through the allowlisted opener scope.
- Approval prompts: closing, Escape, overlay click or an unavailable UI answers "no".
- Settings and history store UI preferences/session display data only.

## Remote access

- The phone/LAN server is bound by `AxionHost` only when `remote.status` is requested
  from the desktop Remote page. Every `/api/*` route except `GET /api/health` requires a
  random token compared in constant time (query `token` or `Authorization: Bearer`);
  the token is generated once and stored in `%LOCALAPPDATA%\AXION\remote-token.txt`
  (overridable for tests via `AXION_REMOTE_TOKEN` / `AXION_REMOTE_STATE_DIR`).
- The remote API uses a separate, narrower allowlist than the desktop protocol
  (`workspace.inspect`, `git.status`, `git.file`, `changes.undo_latest`, `config.get`,
  `browser.status`, `diagnostics.system`, `remote.status`, `turn.run`, `turn.cancel`).
  Shell/command execution and config mutation methods are never forwarded. The workspace
  path is injected by the host; callers cannot choose another folder.
- Requests are size/header bounded (64 KB headers, 2 MB body), reject path traversal when
  serving static files, and require the token for static PWA assets only via the API
  (the PWA shell itself is public HTML/JS with no secrets).
- Approval prompts (`ui.confirm`/`ui.ask`/`ui.choice`) are forwarded to connected
  phones as `ui.request` events and replayed to newly connected clients. The first
  answer from desktop or phone wins; cancel/shutdown clears pending prompts so turns
  fail safe.
- Anyone on the same network with the token can drive turns in the open workspace;
  treat the token like a password and use AXION Remote only on trusted networks. The
  GitHub Pages copy is a preview and cannot reach the local HTTP server from HTTPS.

## Credentials and privacy

- AXION does not collect, store or expose API keys, provider tokens, cookies or browser
  credentials. Provider and browser sessions remain in KeylessAgent/Core and Chrome's
  own profile.
- The UI redacts secret-like values in receipts/exported text (see `text.ts` and its
  tests).
- `diagnostics.chat` / `diagnostics.system` report only status and environment metadata;
  stderr tails are bounded and shown locally in Doctor.
- No telemetry or network calls are added by AXION. Vite/Tauri development tooling is
  local-only. Markdown/links cannot load remote content because `connect-src` and media
  sources are restricted to self/blob.

## Demo mode

`?demo=1` is available only in Vite development builds when not running under Tauri
(`isDemoMode()` checks `import.meta.env.DEV`, the URL query and `window.__TAURI_INTERNALS__`).
It uses an in-memory mock bridge marked "DEMO PREVIEW" and cannot drive the host,
filesystem or Core. Production builds do not select it.

## Threat model and residual risks

- A compromised webview is limited to the allowlisted commands; it can still submit
  agent turns in the selected workspace, which Core's approvals and sandbox govern.
- Core tool execution and browser automation capabilities are those of KeylessAgent;
  review upstream security notes for provider/browser risks.
- Running the app against untrusted repositories is a general coding-agent risk; use
  version control and review changes/approvals. Dry run is available.
- Local `.dotnet/` and `engine-dist/` directories are ignored by Git; ensure published
  host artifacts come from a trusted build (`scripts/build-engine.ps1`).

## Reporting

Report security issues privately to the maintainers of `https://github.com/MRAVLM/AXION`
rather than in a public issue with exploit details. Reports about KeylessAgent Core
should also go to its upstream maintainers.
