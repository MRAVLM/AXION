# AXION Integration Protocol

The Rust `HostManager` and the .NET 10 `AxionHost` exchange newline-delimited JSON
(UTF-8) over stdin/stdout. stderr carries human diagnostics only and is kept in a bounded
tail displayed in Doctor.

## Framing

Client → host request:

```json
{"id":"req-1","method":"host.ping","params":{}}
```

Host → client success:

```json
{"id":"req-1","result":{"name":"AXION Runtime Host","protocolVersion":"1", "...":"..."}}
```

Host → client error:

```json
{"id":"req-1","error":{"code":"AXION_INVALID_INPUT","message":"..."}}
```

Host → client notification/event (no `id`):

```json
{"method":"event","params":{"type":"host.ready","payload":{ "...":"..." }}}
```

Every request needs an `id`. A method without `id` is rejected with
`AXION_INVALID_INPUT`. JSON that cannot be parsed gets `AXION_INVALID_JSON` with
`id: null`. Requests may run concurrently; each is dispatched on its own task.

## Tauri commands (webview → Rust)

| Command | Purpose |
| --- | --- |
| `axion_bootstrap` | Starts the host if needed, returns status |
| `axion_host_status` | Returns current status/probe/stderr tail |
| `axion_call` | Calls an allowlisted host method (`method`, `params`) |
| `axion_respond_ui` | Answers a host UI callback (`id`, `result`) |
| `axion_restart_host` | Restarts the host process |
| `axion_shutdown_host` | Gracefully stops the host |

Rust rejects any `axion_call` method not in `ALLOWED_METHODS` with
`AXION_UNKNOWN_METHOD` before it reaches .NET. Events are emitted to the webview as
`axion:event` with `{type, payload}`.

## Allowlisted methods

Rust allowlist (18): `host.ping`, `workspace.inspect`, `git.status`, `git.file`,
`changes.undo_latest`, `config.get`, `config.set_approval_mode`, `config.set_browser`,
`browser.status`, `browser.launch`, `browser.show`, `browser.hide`, `browser.close`,
`diagnostics.system`, `diagnostics.chat`, `remote.status`, `turn.run`, `turn.cancel`.

The host additionally accepts `host.shutdown` for its own lifecycle; Rust calls it
internally with a request `id`, awaits `{ok: true}`, then falls back to killing the
process if it does not exit. The webview cannot call it.

### Methods

| Method | Params | Result |
| --- | --- | --- |
| `host.ping` | `{}` | Probe: name, versions, runtime, `capabilities` |
| `host.shutdown` | `{}` | `{ok:true}`; host exits shortly after |
| `workspace.inspect` | `{path}` | Workspace info (exists, git, permissions, write probe) |
| `git.status` | `{path}` | Changed files / branch status |
| `git.file` | `{path, file}` | Original and current content for diff |
| `changes.undo_latest` | `{path, confirm:true}` | Restores latest Core backup; requires `confirm:true` |
| `config.get` | `{path}` | Core config for the workspace |
| `config.set_approval_mode` | `{path, mode}` | Validated approval mode |
| `config.set_browser` | `{path, ...options}` | Validated browser options (Chrome path must exist if set) |
| `browser.status` | `{path}` | Browser launch status/diagnostics |
| `browser.launch` | `{path}` | Opens browser integration |
| `browser.show` / `browser.hide` / `browser.close` | `{path}` | Controls the Core browser window |
| `diagnostics.system` | `{path}` | Real environment checks (host, runtime, tools) |
| `diagnostics.chat` | `{path}` | Provider/chat connectivity diagnostics |
| `remote.status` | `{path}` | Starts/returns the LAN remote server status: enabled, port, URL, LAN URLs, token, workspace, clients |
| `turn.run` | `{sessionId, path, request, dryRun?, pace?, verbose?}` | Turn envelope |
| `turn.cancel` | `{sessionId}` | Cancels the active turn |

### UI callbacks (host → webview)

When Core needs a decision, the host emits a request-shaped line with an `id` of the
form `ui-N` and waits for the client's answer:

| Host method | Params | Client result |
| --- | --- | --- |
| `ui.confirm` | `{title, details, operationType}` | `{approved: boolean}` (host also accepts raw `true`/`false`; anything else = `false`) |
| `ui.ask` | `{question}` | string answer |
| `ui.choice` | `{...options}` | `{selectedId, cancelled}` |

The Rust layer forwards these as an `axion:event`; the webview resolves them through
`axion_respond_ui(id, result)`. ApprovalModal never auto-approves: close, Escape and
overlay click send the safe rejection.

## Remote HTTP API (phone PWA)

`RemoteServer` listens on port `17890` (or `AXION_REMOTE_PORT`) and serves the `remote/`
folder. All `/api/*` routes except `/api/health` require the persisted token
(`?token=...` or `Authorization: Bearer ...`).

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Public `{ok: true, name, version}` liveness check |
| `GET /api/status` | Remote status: workspace, branch, pending UI, clients |
| `POST /api/call` | `{method, params}` → `{ok: true, result}` or `{ok: false, error}`; allowlisted methods only, workspace injected |
| `GET /api/events` | SSE stream of host events and `ui.request` prompts; replays pending prompts and pings every 15 s |
| `POST /api/ui` | Answers a pending UI prompt: `{id, result}` (same result shape as desktop UI callbacks) |

Remote allowlist: `workspace.inspect`, `git.status`, `git.file`, `changes.undo_latest`,
`config.get`, `browser.status`, `diagnostics.system`, `remote.status`, `turn.run`,
`turn.cancel`. Execution/shell methods are not exposed.

## Turn envelope

`turn.run` returns:

```json
{
  "status": "completed | cancelled | failed | ...",
  "result": { "...": "..." },
  "error": null,
  "startedAt": "ISO-8601",
  "finishedAt": "ISO-8601"
}
```

While running, the host emits events (`status`, activity/tool updates, assistant
messages/chunks, receipts, result, error). `turn.cancel` cancels the active Core turn
with a cancellation token and a reason.

## Error codes

| Code | Meaning |
| --- | --- |
| `AXION_INVALID_JSON` | Malformed protocol line |
| `AXION_INVALID_INPUT` | Missing/invalid request fields (including missing `id`, empty turn, bad approval mode, bad browser path) |
| `AXION_UNKNOWN_METHOD` | Method not in allowlist |
| `AXION_CONFIRMATION_REQUIRED` | Destructive operation (undo) attempted without `confirm:true` |
| `KA_CANCELLED` | Turn cancelled |
| `KA_INTERNAL` | Unexpected host failure (stderr has details) |

## Capabilities probe

`host.ping` returns `capabilities`:

```json
{
  "realAgentLoop": true,
  "fakeChat": false,
  "attachments": false,
  "streamingReply": false,
  "approvalCallbacks": true,
  "choices": true,
  "dryRun": true,
  "pace": true,
  "undoBackup": true,
  "backups": true,
  "gitFileDiff": true,
  "browserLaunch": true,
  "browserDiagnostics": true,
  "sessionHistoryFromEngine": false
}
```

The Agent page checks this probe; if `fakeChat` were true it would refuse to present
the engine as real.

## Host discovery and environment

`HostManager` resolves the host in this order:

1. `AXION_HOST_EXE` — existing executable file.
2. `AXION_HOST_DLL` — existing `AxionHost.dll`, launched with the locally installed
   `.NET` runtime (`./.dotnet/dotnet.exe`, `DOTNET_ROOT`, or PATH).
3. Tauri resource dir: `resources/engine/AxionHost.exe`, `engine/AxionHost.exe`, or
   the resource root.
4. Repository `engine-dist/win-x64/AxionHost.exe`, then host project
   `bin/Release|Debug/net10.0/AxionHost.exe` or `.dll`.

The self-contained win-x64 publish sets `DOTNET_ROOT` when a local runtime is present,
but the bundled `AxionHost.exe` runs without an installed SDK/runtime.

## Verification harness

`tests/host_smoke.py` launches the published `AxionHost.exe` over pipes and checks:
`host.ready`, `host.ping` capabilities, `workspace.inspect`, `git.status`/`git.file`,
path traversal rejection, undo confirmation requirement, approval-mode validation and
persistence, real system doctor checks, unknown method rejection, empty turn rejection,
and graceful `host.shutdown` process exit.

The published host has not been exercised against a live LLM provider in this
repository's automated tests; that requires a configured KeylessAgent provider session.
