import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isDemoMode, mockCall, mockListen, mockPickFiles, mockRespondUi } from "./mockBridge";
import {
  BridgeError,
  type HostEvent,
  type HostStatus,
  type UiRequest,
} from "./types";

export type HostMethod =
  | "host.ping"
  | "workspace.inspect"
  | "git.status"
  | "git.file"
  | "changes.undo_latest"
  | "config.get"
  | "config.set_approval_mode"
  | "config.set_browser"
  | "config.set_openai"
  | "config.validate_openai"
  | "config.set_anthropic"
  | "config.validate_anthropic"
  | "browser.status"
  | "browser.launch"
  | "browser.show"
  | "browser.hide"
  | "browser.close"
  | "diagnostics.system"
  | "diagnostics.chat"
  | "remote.status"
  | "turn.run"
  | "turn.cancel";

export const isTauriRuntime =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function isDemo(): boolean {
  return !isTauriRuntime && isDemoMode();
}

export function normalizeBridgeError(error: unknown): BridgeError {
  if (error instanceof BridgeError) return error;
  if (typeof error === "object" && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    const code = typeof record.code === "string" ? record.code : "AXION_UNEXPECTED";
    const message =
      typeof record.message === "string"
        ? record.message
        : error instanceof Error
          ? error.message
          : "Unexpected runtime error.";
    return new BridgeError(code, message);
  }
  if (typeof error === "string") {
    try {
      const parsed = JSON.parse(error) as { code?: string; message?: string };
      if (parsed && typeof parsed === "object" && typeof parsed.message === "string") {
        return new BridgeError(parsed.code ?? "AXION_UNEXPECTED", parsed.message);
      }
    } catch {
      // Plain string errors are passed through below.
    }
    return new BridgeError("AXION_UNEXPECTED", error);
  }
  return new BridgeError("AXION_UNEXPECTED", "Unexpected runtime error.");
}

/// Sends an allowlisted request to the Rust host, which forwards it to the .NET runtime.
export async function call<T = unknown>(method: HostMethod, params: Record<string, unknown> = {}): Promise<T> {
  if (isDemo()) return mockCall<T>(method, params);
  if (!isTauriRuntime) {
    throw new BridgeError(
      "AXION_DESKTOP_REQUIRED",
      "This action needs the AXION desktop runtime. Start the app with `npm run tauri dev`.",
    );
  }
  try {
    return await invoke<T>("axion_call", { method, params });
  } catch (error) {
    throw normalizeBridgeError(error);
  }
}

export async function bootstrap(): Promise<HostStatus> {
  if (isDemo()) {
    return (await mockCall<HostStatus>("host.ping", {})) as unknown as HostStatus;
  }
  if (!isTauriRuntime) {
    throw new BridgeError("AXION_DESKTOP_REQUIRED", "The AXION desktop runtime is not available in a browser tab.");
  }
  try {
    return await invoke<HostStatus>("axion_bootstrap");
  } catch (error) {
    throw normalizeBridgeError(error);
  }
}

export async function hostStatus(): Promise<HostStatus> {
  if (isDemo()) return (await mockCall<HostStatus>("host.ping", {})) as unknown as HostStatus;
  if (!isTauriRuntime) {
    return {
      running: false,
      phase: "unavailable",
      hostPath: null,
      runtime: "not connected",
      error: "AXION desktop runtime is not available in a browser tab.",
      probe: null,
      stderrTail: [],
      protocolVersion: "1",
    };
  }
  try {
    return await invoke<HostStatus>("axion_host_status");
  } catch (error) {
    throw normalizeBridgeError(error);
  }
}

export async function restartHost(): Promise<HostStatus> {
  if (isDemo()) return hostStatus();
  return invoke<HostStatus>("axion_restart_host");
}

export async function respondUi(id: string, result: unknown): Promise<void> {
  if (isDemo()) {
    mockRespondUi(id, result);
    return;
  }
  try {
    await invoke("axion_respond_ui", { id, result });
  } catch (error) {
    throw normalizeBridgeError(error);
  }
}

export async function onHostEvent(handler: (event: HostEvent) => void): Promise<() => void> {
  if (isDemo()) return mockListen<HostEvent>("event", handler);
  if (!isTauriRuntime) return () => undefined;
  const unlisten: UnlistenFn = await listen<HostEvent>("axion:event", (event) => handler(event.payload));
  return unlisten;
}

export async function onUiRequest(handler: (request: UiRequest) => void): Promise<() => void> {
  if (isDemo()) return mockListen<UiRequest>("ui", handler);
  if (!isTauriRuntime) return () => undefined;
  const unlisten: UnlistenFn = await listen<UiRequest>("axion:ui-request", (event) => handler(event.payload));
  return unlisten;
}

export async function onHostStatus(handler: (status: HostStatus) => void): Promise<() => void> {
  if (isDemo()) return () => undefined;
  if (!isTauriRuntime) return () => undefined;
  const unlisten: UnlistenFn = await listen<HostStatus>("axion:host-status", (event) => handler(event.payload));
  return unlisten;
}

/// Opens the native file picker for composer context files. Returns workspace file paths;
/// AXION only mentions them in the request text (the Core probe reports `attachments: false`).
export async function pickFiles(): Promise<string[]> {
  if (isDemo()) return mockPickFiles();
  if (!isTauriRuntime) return [];
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selection = await open({ directory: false, multiple: true, title: "Add files to the request" });
    if (typeof selection === "string") return [selection];
    return Array.isArray(selection) ? selection : [];
  } catch (error) {
    throw normalizeBridgeError(error);
  }
}

/// Opens the native folder picker. Returns null when cancelled or outside the desktop runtime.
export async function pickDirectory(): Promise<string | null> {
  if (!isTauriRuntime || isDemo()) return null;
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selection = await open({ directory: true, multiple: false, title: "Open a workspace folder" });
    return typeof selection === "string" ? selection : null;
  } catch (error) {
    throw normalizeBridgeError(error);
  }
}

const ALLOWED_EXTERNAL = ["https://github.com/MRAVLM/AXION", "https://mravlm.github.io/AXION"];

export async function openExternal(url: string): Promise<void> {
  if (!ALLOWED_EXTERNAL.some((prefix) => url === prefix || url.startsWith(prefix + "/"))) {
    throw new BridgeError("AXION_BLOCKED_URL", "AXION only opens its own documentation and repository links.");
  }
  if (!isTauriRuntime || isDemo()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}
