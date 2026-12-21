//! Runtime host process manager.
//!
//! The manager spawns `AxionHost` (or `dotnet AxionHost.dll`), performs a bounded handshake,
//! correlates requests and responses, forwards host-initiated UI callbacks to the webview,
//! and always tears the process down on app exit. The host's stdout is parsed only as JSON
//! protocol lines; stderr is kept in a bounded diagnostic tail.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{oneshot, Mutex as TokioMutex};

const PROTOCOL_VERSION: &str = "1";
const MAX_STDERR_TAIL: usize = 40;

/// A structured error returned to the webview.
#[derive(Debug, Clone, Serialize)]
pub struct RpcError {
    pub code: String,
    pub message: String,
}

impl RpcError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self { code: code.into(), message: message.into() }
    }
}

/// The handshake payload announced by the .NET host.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostProbe {
    pub name: String,
    pub host_version: String,
    pub protocol_version: String,
    pub engine: String,
    pub engine_version: String,
    pub dotnet_version: String,
    pub os: String,
    pub architecture: String,
    pub process_id: u32,
    pub capabilities: Value,
}

/// Status shown in the title bar, status bar, Doctor and About pages.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostStatus {
    pub running: bool,
    pub phase: String,
    pub host_path: Option<String>,
    pub runtime: String,
    pub error: Option<String>,
    pub probe: Option<Value>,
    pub stderr_tail: Vec<String>,
    pub protocol_version: String,
}

type PendingMap = Arc<TokioMutex<HashMap<String, oneshot::Sender<Result<Value, RpcError>>>>>;

pub(crate) struct RunningHost {
    generation: u64,
    child: TokioMutex<Child>,
    stdin: Arc<TokioMutex<ChildStdin>>,
    pending: PendingMap,
    probe: HostProbe,
    host_path: String,
    runtime: String,
}

struct HostSpec {
    program: String,
    args: Vec<String>,
    host_path: String,
    runtime: String,
    dotnet_root: Option<String>,
}

/// Owns the single runtime host process for this AXION instance.
pub struct HostManager {
    app: AppHandle,
    inner: TokioMutex<Option<Arc<RunningHost>>>,
    start_lock: TokioMutex<()>,
    last_error: StdMutex<Option<String>>,
    stderr_tail: Arc<StdMutex<Vec<String>>>,
    next_generation: AtomicU64,
    next_id: AtomicU64,
}

impl HostManager {
    pub fn new(app: AppHandle) -> Self {
        Self {
            app,
            inner: TokioMutex::new(None),
            start_lock: TokioMutex::new(()),
            last_error: StdMutex::new(None),
            stderr_tail: Arc::new(StdMutex::new(Vec::new())),
            next_generation: AtomicU64::new(1),
            next_id: AtomicU64::new(1),
        }
    }

    /// Returns the live host, starting it once when needed.
    pub async fn ensure_started(self: &Arc<Self>) -> Result<Arc<RunningHost>, RpcError> {
        {
            let guard = self.inner.lock().await;
            if let Some(host) = guard.as_ref() {
                return Ok(host.clone());
            }
        }

        let _start_guard = self.start_lock.lock().await;
        {
            let guard = self.inner.lock().await;
            if let Some(host) = guard.as_ref() {
                return Ok(host.clone());
            }
        }

        self.start_process().await
    }

    async fn start_process(self: &Arc<Self>) -> Result<Arc<RunningHost>, RpcError> {
        self.set_error(None);
        if let Ok(mut tail) = self.stderr_tail.lock() {
            tail.clear();
        }

        let spec = match resolve_host(&self.app) {
            Ok(spec) => spec,
            Err(message) => {
                self.fail_start(&message).await;
                return Err(RpcError::new("AXION_HOST_NOT_FOUND", message));
            }
        };

        let mut command = Command::new(&spec.program);
        command
            .args(&spec.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .env("DOTNET_NOLOGO", "1")
            .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
            .env("DOTNET_ROLL_FORWARD", "LatestMajor");
        if let Some(root) = &spec.dotnet_root {
            command.env("DOTNET_ROOT", root);
        }
        #[cfg(windows)]
        {
            command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                let message = format!("Could not start the AXION Runtime Host ({}): {error}", spec.host_path);
                self.fail_start(&message).await;
                return Err(RpcError::new("AXION_HOST_SPAWN_FAILED", message));
            }
        };

        let (Some(stdout), Some(stderr), Some(stdin)) = (child.stdout.take(), child.stderr.take(), child.stdin.take()) else {
            let _ = child.start_kill();
            let message = "The runtime host did not expose stdin/stdout/stderr pipes.".to_string();
            self.fail_start(&message).await;
            return Err(RpcError::new("AXION_HOST_PIPE_FAILED", message));
        };

        let generation = self.next_generation.fetch_add(1, Ordering::SeqCst);
        let pending: PendingMap = Arc::new(TokioMutex::new(HashMap::new()));
        let stdin = Arc::new(TokioMutex::new(stdin));
        let stderr_tail = self.stderr_tail.clone();

        // stderr is never parsed as protocol data. Keep a short bounded tail for diagnostics.
        let stderr_tail_task = stderr_tail.clone();
        let stderr_task = tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if let Ok(mut tail) = stderr_tail_task.lock() {
                    tail.push(line);
                    if tail.len() > MAX_STDERR_TAIL {
                        let overflow = tail.len() - MAX_STDERR_TAIL;
                        tail.drain(0..overflow);
                    }
                }
            }
        });

        // stdout reader: protocol lines only, plus host-initiated UI callbacks.
        let manager_for_reader = self.clone();
        let pending_for_reader = pending.clone();
        let reader_task = tokio::spawn(async move {
            let mut reader = BufReader::new(stdout).lines();
            loop {
                match reader.next_line().await {
                    Ok(Some(line)) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        let value: Value = match serde_json::from_str(trimmed) {
                            Ok(value) => value,
                            Err(_) => {
                                // Never execute or parse arbitrary console text as protocol data.
                                eprintln!("[AXION] Runtime host wrote a non-protocol stdout line; ignored.");
                                continue;
                            }
                        };
                        manager_for_reader.handle_host_line(value, &pending_for_reader).await;
                    }
                    Ok(None) => break,
                    Err(_) => break,
                }
            }

            fail_all_pending(&pending_for_reader, "AXION_HOST_EXITED", "The runtime host closed its output stream.").await;
            manager_for_reader.mark_dead(generation, "The runtime host exited.").await;
        });

        // Handshake: one request with a bounded timeout so a hung host never blocks startup forever.
        let (tx, rx) = oneshot::channel();
        pending.lock().await.insert("boot".to_string(), tx);
        let boot_line = json!({"id": "boot", "method": "host.ping", "params": {}}).to_string();
        let write_result = write_line(&stdin, &boot_line).await;
        if let Err(error) = write_result {
            let message = format!("Could not write the handshake to the runtime host: {error}");
            let _ = child.start_kill();
            reader_task.abort();
            stderr_task.abort();
            self.fail_start(&message).await;
            return Err(RpcError::new("AXION_HOST_HANDSHAKE_FAILED", message));
        }

        let handshake = tokio::time::timeout(Duration::from_secs(20), rx).await;
        let probe_value = match handshake {
            Ok(Ok(Ok(value))) => value,
            Ok(Ok(Err(error))) => {
                let message = format!("Runtime host rejected the handshake: {} ({})", error.message, error.code);
                let _ = child.start_kill();
                reader_task.abort();
                stderr_task.abort();
                self.fail_start(&message).await;
                return Err(RpcError::new("AXION_HOST_HANDSHAKE_FAILED", message));
            }
            Ok(Err(_)) => {
                let message = "Runtime host closed before completing the handshake.".to_string();
                reader_task.abort();
                stderr_task.abort();
                self.fail_start(&message).await;
                return Err(RpcError::new("AXION_HOST_HANDSHAKE_FAILED", message));
            }
            Err(_) => {
                let tail = self.stderr_tail_snapshot();
                let message = if tail.is_empty() {
                    "Runtime host did not answer the handshake within 20 seconds.".to_string()
                } else {
                    format!("Runtime host did not answer the handshake within 20 seconds. Last stderr: {}", tail.join(" | "))
                };
                let _ = child.start_kill();
                reader_task.abort();
                stderr_task.abort();
                self.fail_start(&message).await;
                return Err(RpcError::new("AXION_HOST_HANDSHAKE_TIMEOUT", message));
            }
        };

        let probe: HostProbe = match serde_json::from_value(probe_value.clone()) {
            Ok(probe) => probe,
            Err(error) => {
                let message = format!("Runtime host handshake payload is invalid: {error}");
                let _ = child.start_kill();
                reader_task.abort();
                stderr_task.abort();
                self.fail_start(&message).await;
                return Err(RpcError::new("AXION_HOST_HANDSHAKE_INVALID", message));
            }
        };
        if probe.protocol_version != PROTOCOL_VERSION {
            let message = format!(
                "Runtime host protocol {} does not match desktop protocol {PROTOCOL_VERSION}.",
                probe.protocol_version
            );
            let _ = child.start_kill();
            reader_task.abort();
            stderr_task.abort();
            self.fail_start(&message).await;
            return Err(RpcError::new("AXION_PROTOCOL_MISMATCH", message));
        }

        let running = Arc::new(RunningHost {
            generation,
            child: TokioMutex::new(child),
            stdin,
            pending,
            probe,
            host_path: spec.host_path.clone(),
            runtime: spec.runtime.clone(),
        });

        {
            let mut guard = self.inner.lock().await;
            *guard = Some(running.clone());
        }
        self.set_error(None);
        let _ = self.app.emit("axion:host-status", self.status().await);
        Ok(running)
    }

    async fn handle_host_line(self: &Arc<Self>, value: Value, pending: &PendingMap) {
        let method = value.get("method").and_then(Value::as_str);
        if let Some(method) = method {
            let params = value.get("params").cloned().unwrap_or_else(|| json!({}));
            if method == "event" {
                let _ = self.app.emit("axion:event", params);
                return;
            }
            if method.starts_with("ui.") {
                // Host-initiated callback: forward to the webview, which answers via axion_respond_ui.
                let id = value.get("id").and_then(id_to_string);
                if let Some(id) = id {
                    let _ = self.app.emit(
                        "axion:ui-request",
                        json!({ "id": id, "method": method, "params": params }),
                    );
                }
                return;
            }
            // Unknown host requests are ignored; they never alter desktop state.
            return;
        }

        let Some(id) = value.get("id").and_then(id_to_string) else {
            return;
        };
        let Some(sender) = pending.lock().await.remove(&id) else {
            return;
        };
        if let Some(result) = value.get("result") {
            let _ = sender.send(Ok(result.clone()));
        } else if let Some(error) = value.get("error") {
            let code = error.get("code").and_then(Value::as_str).unwrap_or("AXION_HOST_ERROR");
            let message = error.get("message").and_then(Value::as_str).unwrap_or("The runtime host returned an error.");
            let _ = sender.send(Err(RpcError::new(code, message)));
        } else {
            let _ = sender.send(Err(RpcError::new("AXION_HOST_PROTOCOL", "Runtime host response had no result or error.")));
        }
    }

    async fn mark_dead(&self, generation: u64, reason: &str) {
        let removed = {
            let mut guard = self.inner.lock().await;
            if guard.as_ref().map(|host| host.generation) == Some(generation) {
                guard.take();
                true
            } else {
                false
            }
        };
        if removed {
            self.set_error(Some(reason.to_string()));
            let _ = self.app.emit("axion:host-status", self.status().await);
        }
    }

    async fn fail_start(&self, message: &str) {
        self.set_error(Some(message.to_string()));
        let status = HostStatus {
            running: false,
            phase: "unavailable".to_string(),
            host_path: None,
            runtime: "not connected".to_string(),
            error: Some(message.to_string()),
            probe: None,
            stderr_tail: self.stderr_tail_snapshot(),
            protocol_version: PROTOCOL_VERSION.to_string(),
        };
        let _ = self.app.emit("axion:host-status", status);
    }

    fn set_error(&self, error: Option<String>) {
        if let Ok(mut slot) = self.last_error.lock() {
            *slot = error;
        }
    }

    fn stderr_tail_snapshot(&self) -> Vec<String> {
        self.stderr_tail.lock().map(|tail| tail.clone()).unwrap_or_default()
    }

    /// Returns the current host connection status.
    pub async fn status(&self) -> HostStatus {
        let guard = self.inner.lock().await;
        let error = self.last_error.lock().ok().and_then(|slot| slot.clone());
        let stderr_tail = self.stderr_tail_snapshot();
        match guard.as_ref() {
            Some(host) => HostStatus {
                running: true,
                phase: "connected".to_string(),
                host_path: Some(host.host_path.clone()),
                runtime: host.runtime.clone(),
                error: None,
                probe: serde_json::to_value(&host.probe).ok(),
                stderr_tail,
                protocol_version: PROTOCOL_VERSION.to_string(),
            },
            None => HostStatus {
                running: false,
                phase: if error.is_some() { "unavailable".to_string() } else { "stopped".to_string() },
                host_path: None,
                runtime: "not connected".to_string(),
                error,
                probe: None,
                stderr_tail,
                protocol_version: PROTOCOL_VERSION.to_string(),
            },
        }
    }

    /// Sends an allowlisted request and waits for the correlated response.
    pub async fn call(self: &Arc<Self>, method: &str, params: Value) -> Result<Value, RpcError> {
        let host = self.ensure_started().await?;
        let id = format!("r{}", self.next_id.fetch_add(1, Ordering::SeqCst));
        let (tx, rx) = oneshot::channel();
        host.pending.lock().await.insert(id.clone(), tx);

        let line = json!({ "id": id, "method": method, "params": params }).to_string();
        if let Err(error) = write_line(&host.stdin, &line).await {
            host.pending.lock().await.remove(&id);
            return Err(RpcError::new("AXION_HOST_IO", format!("Could not write to the runtime host: {error}")));
        }

        let wait = match method {
            "turn.run" => Duration::from_secs(30 * 60),
            "browser.launch" | "diagnostics.chat" => Duration::from_secs(150),
            _ => Duration::from_secs(60),
        };
        match tokio::time::timeout(wait, rx).await {
            Ok(Ok(result)) => result,
            Ok(Err(_)) => Err(RpcError::new("AXION_HOST_EXITED", "The runtime host stopped before answering.")),
            Err(_) => {
                host.pending.lock().await.remove(&id);
                Err(RpcError::new("AXION_TIMEOUT", format!("The runtime host did not answer {method} in time.")))
            }
        }
    }

    /// Answers a host-initiated UI callback (confirm / ask / choice).
    pub async fn respond_ui(&self, id: &str, result: Value) -> Result<(), RpcError> {
        if !id.starts_with("ui-")
            || id.len() > 64
            || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(RpcError::new("AXION_INVALID_INPUT", "Invalid UI callback id."));
        }
        let stdin = {
            let guard = self.inner.lock().await;
            guard.as_ref().map(|host| host.stdin.clone())
        };
        let Some(stdin) = stdin else {
            return Err(RpcError::new("AXION_HOST_NOT_RUNNING", "The runtime host is not running."));
        };
        let line = json!({ "id": id, "result": result }).to_string();
        write_line(&stdin, &line)
            .await
            .map_err(|error| RpcError::new("AXION_HOST_IO", format!("Could not answer the runtime host: {error}")))
    }

    /// Stops the host process. Safe to call repeatedly.
    pub async fn shutdown(&self) {
        let host = {
            let mut guard = self.inner.lock().await;
            guard.take()
        };
        if let Some(host) = host {
            // Ask for graceful shutdown first; stdin closes when the host exits.
            let _ = write_line(&host.stdin, &json!({"id": "shutdown", "method": "host.shutdown", "params": {}}).to_string()).await;
            tokio::time::sleep(Duration::from_millis(350)).await;

            let mut child = host.child.lock().await;
            match tokio::time::timeout(Duration::from_secs(2), child.wait()).await {
                Ok(_) => {}
                Err(_) => {
                    let _ = child.start_kill();
                    let _ = tokio::time::timeout(Duration::from_secs(2), child.wait()).await;
                }
            }
            fail_all_pending(&host.pending, "AXION_HOST_STOPPED", "The runtime host was stopped.").await;
        }
        let _ = self.app.emit("axion:host-status", self.status().await);
    }

    /// Stops and starts the host again (used by the Reconnect action).
    pub async fn restart(self: &Arc<Self>) {
        self.shutdown().await;
        self.set_error(None);
        if let Err(error) = self.ensure_started().await {
            self.set_error(Some(error.message));
        }
    }
}

async fn write_line(stdin: &Arc<TokioMutex<ChildStdin>>, line: &str) -> std::io::Result<()> {
    let mut guard = stdin.lock().await;
    guard.write_all(line.as_bytes()).await?;
    guard.write_all(b"\n").await?;
    guard.flush().await
}

async fn fail_all_pending(pending: &PendingMap, code: &str, message: &str) {
    let drained: Vec<_> = pending.lock().await.drain().map(|(_, sender)| sender).collect();
    for sender in drained {
        let _ = sender.send(Err(RpcError::new(code, message)));
    }
}

fn id_to_string(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

fn resolve_host(app: &AppHandle) -> Result<HostSpec, String> {
    let exe_name = if cfg!(windows) { "AxionHost.exe" } else { "AxionHost" };
    let local_dotnet_root = find_local_dotnet_root();

    if let Some(path) = std::env::var_os("AXION_HOST_EXE") {
        let path = PathBuf::from(path);
        if !path.is_file() {
            return Err(format!("AXION_HOST_EXE points to a missing file: {}", path.display()));
        }
        return Ok(exe_spec(path, local_dotnet_root));
    }
    if let Some(path) = std::env::var_os("AXION_HOST_DLL") {
        let path = PathBuf::from(path);
        if !path.is_file() {
            return Err(format!("AXION_HOST_DLL points to a missing file: {}", path.display()));
        }
        return dotnet_spec(path, local_dotnet_root);
    }

    let mut exe_candidates: Vec<PathBuf> = Vec::new();
    let mut dll_candidates: Vec<PathBuf> = Vec::new();

    if let Ok(resource_dir) = app.path().resource_dir() {
        for base in [
            resource_dir.join("resources").join("engine"),
            resource_dir.join("engine"),
            resource_dir.clone(),
        ] {
            exe_candidates.push(base.join(exe_name));
            dll_candidates.push(base.join("AxionHost.dll"));
        }
    }

    if let Some(repo_root) = repo_root() {
        let dist = repo_root.join("engine-dist").join(engine_dist_rid());
        exe_candidates.push(dist.join(exe_name));
        dll_candidates.push(dist.join("AxionHost.dll"));
        let bin_dir = repo_root
            .join("engine")
            .join("KeylessAgent")
            .join("src")
            .join("UI")
            .join("ImanSoftware.KeylessAgent.Host")
            .join("bin");
        for configuration in ["Release", "Debug"] {
            let target = bin_dir.join(configuration).join("net10.0");
            exe_candidates.push(target.join(exe_name));
            dll_candidates.push(target.join("AxionHost.dll"));
        }
    }

    for candidate in exe_candidates {
        if candidate.is_file() {
            return Ok(exe_spec(candidate, local_dotnet_root));
        }
    }
    for candidate in dll_candidates {
        if candidate.is_file() {
            return Ok(dotnet_spec(candidate, local_dotnet_root)?);
        }
    }

    Err("AXION Runtime Host was not found. Run scripts/build-engine.ps1, or set AXION_HOST_EXE / AXION_HOST_DLL.".to_string())
}

fn repo_root() -> Option<PathBuf> {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest.parent()?.parent().map(|path| path.to_path_buf())
}

/// Runtime identifier of the self-contained engine build that matches this desktop binary.
fn engine_dist_rid() -> &'static str {
    if cfg!(windows) {
        "win-x64"
    } else if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") { "osx-arm64" } else { "osx-x64" }
    } else if cfg!(target_arch = "aarch64") {
        "linux-arm64"
    } else {
        "linux-x64"
    }
}

fn find_local_dotnet_root() -> Option<PathBuf> {
    if let Some(root) = std::env::var_os("DOTNET_ROOT") {
        let path = PathBuf::from(root);
        if path.join(dotnet_binary_name()).is_file() {
            return Some(path);
        }
    }
    let root = repo_root()?.join(".dotnet");
    if root.join(dotnet_binary_name()).is_file() {
        return Some(root);
    }
    None
}

fn dotnet_binary_name() -> &'static str {
    if cfg!(windows) { "dotnet.exe" } else { "dotnet" }
}

fn exe_spec(path: PathBuf, dotnet_root: Option<PathBuf>) -> HostSpec {
    HostSpec {
        program: path.to_string_lossy().to_string(),
        args: Vec::new(),
        host_path: path.to_string_lossy().to_string(),
        runtime: "bundled executable".to_string(),
        dotnet_root: dotnet_root.map(|root| root.to_string_lossy().to_string()),
    }
}

fn dotnet_spec(dll: PathBuf, local_root: Option<PathBuf>) -> Result<HostSpec, String> {
    let (program, root) = if let Some(explicit) = std::env::var_os("AXION_DOTNET") {
        (PathBuf::from(explicit), local_root)
    } else if let Some(root) = local_root.clone() {
        (root.join(dotnet_binary_name()), Some(root))
    } else {
        (PathBuf::from("dotnet"), None)
    };
    Ok(HostSpec {
        program: program.to_string_lossy().to_string(),
        args: vec!["exec".to_string(), dll.to_string_lossy().to_string()],
        host_path: dll.to_string_lossy().to_string(),
        runtime: format!(".NET via {}", program.display()),
        dotnet_root: root.map(|path| path.to_string_lossy().to_string()),
    })
}

/// Validates a host executable path (used in tests and diagnostics).
#[allow(dead_code)]
pub fn is_executable_file(path: &Path) -> bool {
    path.is_file()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_accept_strings_and_numbers_only() {
        assert_eq!(id_to_string(&json!("ui-1")), Some("ui-1".to_string()));
        assert_eq!(id_to_string(&json!(42)), Some("42".to_string()));
        assert_eq!(id_to_string(&json!(null)), None);
        assert_eq!(id_to_string(&json!({"id": 1})), None);
    }

    #[test]
    fn host_probe_deserializes_camel_case_payload() {
        let probe: HostProbe = serde_json::from_value(json!({
            "name": "AXION Runtime Host",
            "hostVersion": "1.0.0",
            "protocolVersion": "1",
            "engine": "KeylessAgent Core",
            "engineVersion": "1.2.0",
            "dotnetVersion": "10.0.0",
            "os": "Windows",
            "architecture": "X64",
            "processId": 1234,
            "capabilities": { "realAgentLoop": true }
        }))
        .expect("probe");
        assert_eq!(probe.protocol_version, "1");
        assert_eq!(probe.process_id, 1234);
        assert_eq!(probe.engine, "KeylessAgent Core");
    }

    #[test]
    fn host_probe_requires_capabilities_field() {
        let parsed: Result<HostProbe, _> = serde_json::from_value(json!({
            "name": "AXION Runtime Host",
            "hostVersion": "1.0.0",
            "protocolVersion": "1",
            "engine": "KeylessAgent Core",
            "engineVersion": "1.2.0",
            "dotnetVersion": "10.0.0",
            "os": "Windows",
            "architecture": "X64",
            "processId": 1
        }));
        assert!(parsed.is_err());
    }

    #[test]
    fn local_paths_are_checked_without_panicking() {
        assert!(!is_executable_file(Path::new("definitely-not-a-real-executable-axion")));
    }
}
