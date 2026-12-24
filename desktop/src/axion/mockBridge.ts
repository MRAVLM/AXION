// DEV-ONLY demo data for UI development and screenshots (`npm run dev` then open `?demo=1`).
// Production builds never call this module: the flag is false in a Tauri webview, and the
// Tauri build has no browser-tab entry point. It is never used as a real agent backend.

import type {
  AgentTurnResult,
  BrowserStatus,
  ChatDiagnosticsResult,
  DoctorResult,
  GitFileDiff,
  GitStatusInfo,
  HostEvent,
  HostStatus,
  KeylessConfig,
  TurnEnvelope,
  UiRequest,
  WorkspaceInfo,
} from "./types";

// Demo mode is for local UI work (`?demo=1` in dev) and for the public GitHub Pages preview
// (built with VITE_AXION_DEMO=1). A Tauri webview never enters demo mode.
export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  if (import.meta.env.DEV) return new URLSearchParams(window.location.search).get("demo") === "1";
  return import.meta.env.VITE_AXION_DEMO === "1";
}

/// Fake file paths for the demo composer. The real app opens the native file dialog and only
/// mentions selected paths in the request; KeylessAgent Core attaches workspace context itself.
export function mockPickFiles(): string[] {
  return ["src/lib/theme.ts", "src/app/settings.ts"].map((file) => `${DEMO_WORKSPACE}\\${file.replace(/\//g, "\\")}`);
}

const listeners: Record<string, Array<(payload: unknown) => void>> = { event: [], ui: [] };
export const DEMO_WORKSPACE = "C:\\Projects\\AXION-Demo";
const demoWorkspace = DEMO_WORKSPACE;
let demoRunning = false;
let demoCancelled = false;
let browserConnected = false;
let browserPortOpen = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function emit(event: HostEvent): void {
  for (const listener of listeners.event) listener(event);
}

function baseEvent(type: HostEvent["type"], payload: unknown): void {
  emit({ type, payload } as HostEvent);
}

const demoConfig: KeylessConfig = {
  schemaVersion: 2,
  mode: "Ask",
  browser: {
    chromeDebugPort: 9222,
    userDataDir: "",
    autoLaunchChrome: true,
    chromePath: "",
    reuseExistingTab: true,
    maxTurnsPerChat: 20,
    allowPlaywrightLaunch: false,
    closeChromeOnExit: false,
    enableDeepThink: true,
    enableSearch: true,
    selectorsFile: "selectors.json",
    replySource: "Auto",
    replyTimeoutSeconds: 180,
    minDelayMs: 400,
    maxDelayMs: 1500,
    maxMessagesPerMinute: 6,
    windowMode: "TinyCorner",
  },
  limits: {
    maxCommandsPerResponse: 5,
    maxResponseChars: 60000,
    maxFileContentChars: 40000,
    maxCommandOutputChars: 8000,
    maxFormatRetries: 3,
    maxIterationsPerTurn: 25,
  },
  snapshot: {
    firstMessageMode: "Snapshot",
    defaultMode: "Changed",
    maxContextFiles: 20,
    maxTotalAttachmentChars: 400000,
    maxDumpedFileChars: 50000,
    attachOnFeedback: false,
    refreshAfterEachBatch: false,
    filter: { sensitiveFilePatterns: [".env", "*.pem", "*.key", "secrets.json"], maskSensitiveLines: true },
  },
  git: { autoInit: true, branchPrefix: "agent/", protectedBranchPatterns: ["main", "master", "release*"] },
  commands: { allowlist: ["dotnet", "git", "npm", "node", "python"], autoApprove: ["ReadOnly", "Build"], batchFailureMode: "StopOnMutationFailure", timeoutSeconds: 180 },
  agent: { pace: "Balanced" },
  openai: { apiKey: "", model: "", baseUrl: "" },
  anthropic: { apiKey: "", model: "", baseUrl: "" },
};

const demoHostProbe = {
  name: "AXION Runtime Host",
  hostVersion: "1.0.0",
  protocolVersion: "1",
  engine: "KeylessAgent Core",
  engineVersion: "1.2.0",
  dotnetVersion: "10.0.0",
  os: "Windows 11 (demo preview)",
  architecture: "X64",
  processId: 0,
  is64Bit: true,
  capabilities: {
    realAgentLoop: true,
    fakeChat: false,
    attachments: false,
    streamingReply: false,
    approvalCallbacks: true,
    choices: true,
    dryRun: true,
    pace: true,
    undoBackup: true,
    backups: true,
    gitFileDiff: true,
    browserLaunch: true,
    browserDiagnostics: true,
    remote: true,
    sessionHistoryFromEngine: false,
  },
};

const hostStatus = (): HostStatus => ({
  running: true,
  phase: "connected",
  hostPath: "demo-preview",
  runtime: "Demo preview (no real agent)",
  error: null,
  probe: demoHostProbe,
  stderrTail: [],
  protocolVersion: "1",
});

const workspaceInfo = (path: string): WorkspaceInfo => ({
  path,
  name: path.split(/[\\/]/).filter(Boolean).pop() ?? "Workspace",
  config: demoConfig,
  capabilities: { gitInstalled: true, isRepository: true, currentBranch: "agent/20261220-0900-demo", isAgentBranch: true, noGitMode: false },
  capabilitiesError: null,
  git: { isRepository: true, repositoryRoot: path, currentBranch: "agent/20261220-0900-demo", isDirty: true },
  gitError: null,
  tools: [
    { tool: "git", state: "available", version: "git version 2.56.0", command: "git" },
    { tool: "dotnet", state: "available", version: "10.0.100", command: "dotnet" },
    { tool: "node", state: "available", version: "v24.20.0", command: "node" },
    { tool: "npm", state: "available", version: "11.19.0", command: "npm" },
    { tool: "python", state: "missing", version: "", command: "python" },
  ],
  session: { exists: true, turn: 2, branch: "agent/20261220-0900-demo", lastActivityUtc: new Date().toISOString(), createdAtUtc: new Date().toISOString(), agentChangedPaths: ["src/lib/theme.ts", "src/app/settings.ts"] },
  backups: { count: 2, latest: "20261220-090500", directory: `${path}\\.agent\\backups` },
  configExists: true,
  inspectedAt: new Date().toISOString(),
});

const OLD_THEME = `export const ACCENTS = {\n  idle: "#AEB7C4",\n  thinking: "#61A9E8",\n};\n\nexport function accentFor(status: string) {\n  return ACCENTS[status] ?? ACCENTS.idle;\n}\n`;
const NEW_THEME = `export const ACCENTS = {\n  idle: "#AEB7C4",\n  thinking: "#A78BFA",\n  executing: "#61A9E8",\n  waiting: "#E8B96C",\n  success: "#62C99B",\n  error: "#D87580",\n};\n\nexport function accentFor(status: string) {\n  return ACCENTS[status] ?? ACCENTS.idle;\n}\n`;
const OLD_SETTINGS = `export interface Settings {\n  theme: "dark";\n  density: "comfortable";\n}\n`;
const NEW_SETTINGS = `export interface Settings {\n  theme: "dark";\n  density: "comfortable" | "compact";\n  reduceMotion: boolean;\n  ambient: boolean;\n}\n`;

function demoGit(): GitStatusInfo {
  return {
    isRepository: true,
    branch: "agent/20261220-0900-demo",
    isDirty: true,
    repositoryRoot: demoWorkspace,
    changes: [
      { path: "src/lib/theme.ts", status: "modified", code: " M" },
      { path: "src/app/settings.ts", status: "modified", code: " M" },
      { path: "docs/ambient-theme.md", status: "added", code: "??" },
    ],
    error: null,
    checkedAt: new Date().toISOString(),
  };
}

function demoBrowserStatus(): BrowserStatus {
  return {
    connected: browserConnected,
    verified: true,
    debugPortOpen: browserPortOpen,
    ownedByAgent: browserPortOpen,
    processCount: browserPortOpen ? 5 : 0,
    profileAvailable: true,
    profileDir: "C:\\Users\\demo\\AppData\\Local\\KeylessAgent\\chrome-profile",
    debugPort: 9222,
    configuredChromePath: "",
    detectedChromePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    autoLaunchChrome: true,
    reuseExistingTab: true,
    maxTurnsPerChat: 20,
    replySource: "Auto",
    deepSeekSession: "not_verified",
    deepSeekSessionNote: "AXION never reads browser cookies, tokens or storage. A DeepSeek login is confirmed only when the agent opens a chat.",
    lastCheckedAt: new Date().toISOString(),
    error: null,
  };
}

function demoDoctor(): DoctorResult {
  return {
    checks: [
      { id: "os", label: "Operating system", status: "passed", detail: "Windows 11 (demo preview)" },
      { id: "dotnet", label: ".NET runtime", status: "passed", detail: ".NET 10.0.0 (X64)" },
      { id: "engine", label: "KeylessAgent Core", status: "passed", detail: "Loaded 1.2.0; turns run through IAgentLoop." },
      { id: "ipc", label: "Desktop IPC", status: "passed", detail: "Runtime host protocol 1 is responding on stdio." },
      { id: "git", label: "Git", status: "passed", detail: "git version 2.56.0" },
      { id: "tools", label: "Required tools", status: "warning", detail: "Missing or stub-only: python" },
      { id: "workspace", label: "Workspace permissions", status: "passed", detail: "The workspace is readable and writable. The write probe was removed." },
      { id: "browser", label: "Chrome / dedicated profile", status: browserConnected ? "passed" : "warning", detail: browserConnected ? "Dedicated Chrome is running on port 9222 (5 processes)." : "The dedicated Chrome is not running. Launch it from the Browser page." },
      { id: "profile", label: "Browser profile folder", status: "passed", detail: "C:\\Users\\demo\\AppData\\Local\\KeylessAgent\\chrome-profile" },
      { id: "storage", label: "Application storage", status: "passed", detail: "C:\\Users\\demo\\AppData\\Local\\AXION" },
    ],
    tools: workspaceInfo(demoWorkspace).tools,
    passed: browserConnected ? 9 : 8,
    warnings: browserConnected ? 1 : 2,
    failed: 0,
    checkedAt: new Date().toISOString(),
    host: demoHostProbe,
  };
}

function demoChatDiagnostics(): ChatDiagnosticsResult {
  return {
    report: {
      pageUrl: "https://chat.deepseek.com/",
      loggedIn: browserConnected,
      deepThinkPressed: browserConnected ? "true" : null,
      searchPressed: browserConnected ? "true" : null,
      inputAcceptsText: browserConnected,
      checks: [
        { key: "InputBox", status: browserConnected ? "Matched" : "NotFound", fallbackIndex: browserConnected ? 0 : -1, matchCount: browserConnected ? 1 : 0, detail: "Composer input" },
        { key: "SendButton", status: browserConnected ? "Matched" : "NotFound", fallbackIndex: browserConnected ? 0 : -1, matchCount: browserConnected ? 1 : 0, detail: "Send control" },
        { key: "StopButton", status: "NotApplicableNow", fallbackIndex: -1, matchCount: 0, detail: "Only present while generating" },
        { key: "MessageCopy", status: browserConnected ? "Matched" : "NotFound", fallbackIndex: browserConnected ? 0 : -1, matchCount: browserConnected ? 2 : 0, detail: "Copy control" },
      ],
      allRequiredMatched: browserConnected,
      capturedFiles: [],
    },
    checkedAt: new Date().toISOString(),
    note: "Read-only selector check. It never sends a message or changes the chat.",
  };
}

export async function mockCall<T>(method: string, params: Record<string, unknown>): Promise<T> {
  const path = typeof params.path === "string" ? params.path : demoWorkspace;
  switch (method) {
    case "host.ping":
      return hostStatus() as unknown as T;
    case "workspace.inspect":
      return workspaceInfo(path) as unknown as T;
    case "git.status":
      return demoGit() as unknown as T;
    case "git.file": {
      const file = String(params.file ?? "");
      const oldText = file.includes("settings") ? OLD_SETTINGS : OLD_THEME;
      const newText = file.includes("settings") ? NEW_SETTINGS : file.includes("ambient-theme") ? "# Ambient Theme Engine\n\nAXION adapts its accent to the real agent state.\n" : NEW_THEME;
      const diff: GitFileDiff = { path: file, status: file.includes("ambient-theme") ? "added" : "modified", code: file.includes("ambient-theme") ? "??" : " M", oldText, newText, oldTruncated: false, newTruncated: false, binary: false, sizeBytes: newText.length, generatedAt: new Date().toISOString() };
      return diff as unknown as T;
    }
    case "changes.undo_latest":
      return { restored: ["src/lib/theme.ts", "src/app/settings.ts"], count: 2, restoredAt: new Date().toISOString() } as unknown as T;
    case "config.get":
      return demoConfig as unknown as T;
    case "config.set_approval_mode":
      demoConfig.mode = params.mode as KeylessConfig["mode"];
      return demoConfig as unknown as T;
    case "config.set_browser":
      if (typeof params.chromePath === "string") demoConfig.browser.chromePath = params.chromePath;
      if (typeof params.autoLaunchChrome === "boolean") demoConfig.browser.autoLaunchChrome = params.autoLaunchChrome;
      if (typeof params.reuseExistingTab === "boolean") demoConfig.browser.reuseExistingTab = params.reuseExistingTab;
      return demoConfig as unknown as T;
    case "config.set_openai":
      if (!demoConfig.openai) demoConfig.openai = {};
      if (typeof params.apiKey === "string") {
        demoConfig.openai.apiKey = params.apiKey.trim().length > 0 ? "***" : "";
      }
      if (typeof params.model === "string") demoConfig.openai.model = params.model;
      if (typeof params.baseUrl === "string") demoConfig.openai.baseUrl = params.baseUrl;
      return demoConfig as unknown as T;
    case "config.validate_openai":
      if (typeof params.apiKey === "string" && params.apiKey.trim().length > 0)
        return { ok: true, message: "Demo: key accepted." } as unknown as T;
      if (demoConfig.openai?.apiKey)
        return { ok: true, message: "Demo: stored key accepted." } as unknown as T;
      throw new Error("An OpenAI API key is required.");
    case "config.set_anthropic":
      if (!demoConfig.anthropic) demoConfig.anthropic = {};
      if (typeof params.apiKey === "string") demoConfig.anthropic.apiKey = params.apiKey.trim().length > 0 ? "***" : "";
      if (typeof params.model === "string") demoConfig.anthropic.model = params.model;
      if (typeof params.baseUrl === "string") demoConfig.anthropic.baseUrl = params.baseUrl;
      return demoConfig as unknown as T;
    case "config.validate_anthropic":
      if (typeof params.apiKey === "string" && params.apiKey.trim().length > 0)
        return { ok: true, message: "Demo: key accepted." } as unknown as T;
      if (demoConfig.anthropic?.apiKey)
        return { ok: true, message: "Demo: stored key accepted." } as unknown as T;
      throw new Error("An Anthropic API key is required.");
    case "browser.status":
      return demoBrowserStatus() as unknown as T;
    case "browser.launch":
      browserConnected = true;
      browserPortOpen = true;
      return { kind: "AutoLaunchedChrome", userDataDir: "C:\\Users\\demo\\AppData\\Local\\KeylessAgent\\chrome-profile", launchedProcess: true, launchedProcessId: 0, pageUrl: "https://chat.deepseek.com/", connected: true, profileAvailable: true, note: "Demo preview: the real app launches Chrome through KeylessAgent Core.", checkedAt: new Date().toISOString() } as unknown as T;
    case "browser.show":
    case "browser.hide":
      return { action: method.split(".")[1], ok: true, message: "Demo preview." } as unknown as T;
    case "browser.close":
      browserConnected = false;
      browserPortOpen = false;
      return { action: "close", ok: true, message: "Demo preview." } as unknown as T;
    case "diagnostics.system":
      return demoDoctor() as unknown as T;
    case "diagnostics.chat":
      return demoChatDiagnostics() as unknown as T;
    case "remote.status":
      return {
        enabled: true,
        port: 17890,
        url: "http://127.0.0.1:17890/",
        lanUrls: ["http://192.168.1.20:17890/"],
        token: "demo-token-not-real",
        workspace: path,
        clients: 0,
      } as unknown as T;
    case "turn.cancel":
      demoCancelled = true;
      return { cancelled: true, sessionId: params.sessionId } as unknown as T;
    case "turn.run":
      return (await runDemoTurn(params)) as unknown as T;
    default:
      throw new Error(`Demo preview does not implement ${method}`);
  }
}

async function runDemoTurn(params: Record<string, unknown>): Promise<TurnEnvelope> {
  if (demoRunning) throw { code: "AXION_BUSY", message: "A turn is already running." };
  demoRunning = true;
  demoCancelled = false;
  const sessionId = String(params.sessionId ?? "demo");
  const request = String(params.request ?? "");
  const startedAt = new Date().toISOString();
  baseEvent("turn.started", { sessionId, turnId: `demo-${Date.now()}`, workspace: demoWorkspace, request, dryRun: Boolean(params.dryRun), pace: params.pace ?? "Balanced", provider: params.provider ?? "deepseek", startedAt });
  try {
    await sleep(180);
    baseEvent("activity.progress", { sessionId, activity: { id: `a-${Date.now()}-1`, type: "SessionStarting", label: "Preparing session", detail: "Loading keyless.json and checking git preconditions (demo preview)", status: "running", createdAt: new Date().toISOString() } });
    await sleep(420);
    baseEvent("activity.progress", { sessionId, activity: { id: `a-${Date.now()}-2`, type: "ConnectingToBrowser", label: "Connecting to browser", detail: "Attaching to the dedicated Chrome profile (demo preview)", status: "running", createdAt: new Date().toISOString() } });
    await sleep(480);
    baseEvent("activity.progress", { sessionId, activity: { id: `a-${Date.now()}-3`, type: "WaitingForReply", label: "Waiting for model reply", detail: "A real AXION build talks to the logged-in DeepSeek web chat through KeylessAgent Core.", status: "running", createdAt: new Date().toISOString() } });
    await sleep(620);
    if (demoCancelled) {
      baseEvent("turn.stopped", { sessionId, result: null, error: { code: "KA_CANCELLED", message: "Stopped by user." }, finishedAt: new Date().toISOString() });
      return { status: "stopped", result: null, error: { code: "KA_CANCELLED", message: "Stopped by user." }, startedAt, finishedAt: new Date().toISOString() };
    }
    baseEvent("message.assistant", { sessionId, message: { id: `m-${Date.now()}`, role: "assistant", content: "I will update the ambient theme mapping and add the new settings fields.\n\n```ts\nexport function resolveAccent(mode: ThemeMode, fixed: AccentId, status: AgentStatus) {\n  return mode === \"ambient\" ? STATUS_ACCENT[status] : fixed;\n}\n```\n\nThis is a **demo preview** response. The installed desktop app runs real turns through KeylessAgent Core and your logged-in DeepSeek session.", createdAt: new Date().toISOString() } });
    await sleep(420);
    baseEvent("activity.progress", { sessionId, activity: { id: `a-${Date.now()}-4`, type: "ExecutingCommand", label: "Executing command", detail: "#1 UpdateFile src/lib/theme.ts (demo preview)", status: "running", createdAt: new Date().toISOString() } });
    await sleep(460);
    baseEvent("activity.progress", { sessionId, activity: { id: `a-${Date.now()}-5`, type: "RefreshingSnapshot", label: "Refreshing workspace snapshot", detail: "Regenerating workspace context (demo preview)", status: "running", createdAt: new Date().toISOString() } });
    await sleep(380);
    baseEvent("activity.progress", { sessionId, activity: { id: `a-${Date.now()}-6`, type: "TurnFinished", label: "Turn finished", detail: "Turn 3 finished on branch agent/20261220-0900-demo (demo preview)", status: "completed", createdAt: new Date().toISOString() } });
    const result: AgentTurnResult = {
      branch: "agent/20261220-0900-demo",
      turn: 3,
      commits: [],
      summary: "Updated the ambient theme mapping and added the new settings fields (demo preview).",
      completedByDone: true,
      stoppedReason: null,
      errorMessage: null,
      errorCode: null,
      dryRun: Boolean(params.dryRun),
      changeSet: [{ path: "src/lib/theme.ts", kind: "modified" }, { path: "src/app/settings.ts", kind: "modified" }],
      timings: null,
      autoApprovedCommands: 0,
      confirmedCommands: 0,
      diffStat: " src/lib/theme.ts | 8 +++++---\n src/app/settings.ts | 5 +++--\n 2 files changed, 9 insertions(+), 4 deletions(-)",
    };
    const finishedAt = new Date().toISOString();
    baseEvent("turn.completed", { sessionId, result, finishedAt });
    return { status: "completed", result, error: null, startedAt, finishedAt };
  } finally {
    demoRunning = false;
  }
}

export function mockRespondUi(_id: string, _result: unknown): void {
  // No host callback is pending in the demo preview.
}

export function mockListen<T>(channel: "event" | "ui", handler: (payload: T) => void): () => void {
  const wrapped = (payload: unknown) => handler(payload as T);
  listeners[channel].push(wrapped);
  return () => {
    const index = listeners[channel].indexOf(wrapped);
    if (index >= 0) listeners[channel].splice(index, 1);
  };
}

/// Used only by tests to inspect demo callbacks.
export function demoUiRequests(): UiRequest[] {
  return [];
}
