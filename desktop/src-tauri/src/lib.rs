//! AXION desktop host.
//!
//! The Rust side owns one child process: the AXION Runtime Host, a .NET 10 process that
//! wraps KeylessAgent Core over a newline-delimited JSON protocol. The webview never sees
//! the process directly; it calls an allowlisted `axion_call` command and listens for
//! `axion:event` notifications.

mod host;

use std::sync::Arc;

use host::{HostManager, RpcError};
use serde_json::{json, Value};
use tauri::{Manager, State};

/// Allowlisted protocol methods. Anything outside this list is rejected in Rust before it
/// can reach the .NET host.
pub const ALLOWED_METHODS: &[&str] = &[
    "host.ping",
    "workspace.inspect",
    "git.status",
    "git.file",
    "changes.undo_latest",
    "config.get",
    "config.set_approval_mode",
    "config.set_browser",
    "browser.status",
    "browser.launch",
    "browser.show",
    "browser.hide",
    "browser.close",
    "diagnostics.system",
    "diagnostics.chat",
    "remote.status",
    "turn.run",
    "turn.cancel",
];

#[tauri::command]
async fn axion_bootstrap(state: State<'_, Arc<HostManager>>) -> Result<Value, RpcError> {
    state.ensure_started().await?;
    Ok(serde_json::to_value(state.status().await).unwrap_or_else(|_| json!({})))
}

#[tauri::command]
async fn axion_host_status(state: State<'_, Arc<HostManager>>) -> Result<Value, RpcError> {
    Ok(serde_json::to_value(state.status().await).unwrap_or_else(|_| json!({})))
}

#[tauri::command]
async fn axion_call(
    state: State<'_, Arc<HostManager>>,
    method: String,
    params: Option<Value>,
) -> Result<Value, RpcError> {
    if !ALLOWED_METHODS.contains(&method.as_str()) {
        return Err(RpcError::new(
            "AXION_UNKNOWN_METHOD",
            format!("Method is not allowed: {method}"),
        ));
    }
    state
        .call(&method, params.unwrap_or_else(|| json!({})))
        .await
}

#[tauri::command]
async fn axion_respond_ui(
    state: State<'_, Arc<HostManager>>,
    id: String,
    result: Value,
) -> Result<(), RpcError> {
    state.respond_ui(&id, result).await
}

#[tauri::command]
async fn axion_restart_host(state: State<'_, Arc<HostManager>>) -> Result<Value, RpcError> {
    state.restart().await;
    Ok(serde_json::to_value(state.status().await).unwrap_or_else(|_| json!({})))
}

#[tauri::command]
async fn axion_shutdown_host(state: State<'_, Arc<HostManager>>) -> Result<Value, RpcError> {
    state.shutdown().await;
    Ok(serde_json::to_value(state.status().await).unwrap_or_else(|_| json!({})))
}

/// Builds and runs the AXION desktop application.
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let manager = Arc::new(HostManager::new(app.handle().clone()));
            app.manage(manager.clone());
            tauri::async_runtime::spawn(async move {
                // Startup is lazy-safe: a failure is stored and shown in Doctor, never hidden.
                let _ = manager.ensure_started().await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            axion_bootstrap,
            axion_host_status,
            axion_call,
            axion_respond_ui,
            axion_restart_host,
            axion_shutdown_host,
        ])
        .build(tauri::generate_context!())
        .expect("error while building AXION");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            let manager = handle.state::<Arc<HostManager>>().inner().clone();
            tauri::async_runtime::block_on(async move {
                manager.shutdown().await;
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn method_allowlist_rejects_shell_and_unknown_methods() {
        assert!(!ALLOWED_METHODS.contains(&"shell.exec"));
        assert!(!ALLOWED_METHODS.contains(&"fs.read"));
        assert!(!ALLOWED_METHODS.contains(&"turn.run; rm -rf /"));
        assert!(ALLOWED_METHODS.contains(&"turn.run"));
        assert!(ALLOWED_METHODS.contains(&"git.file"));
        assert!(ALLOWED_METHODS.contains(&"remote.status"));
        assert_eq!(ALLOWED_METHODS.len(), 18);
    }

    #[test]
    fn method_allowlist_has_no_duplicates() {
        let mut seen = std::collections::HashSet::new();
        for method in ALLOWED_METHODS {
            assert!(seen.insert(*method), "duplicate method: {method}");
        }
    }
}
