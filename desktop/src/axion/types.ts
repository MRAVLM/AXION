// Stable AXION frontend models. These mirror only fields the .NET host actually returns.
// If the engine cannot produce a value, it is optional here and is shown as unavailable.

export type AgentStatus =
  | "idle"
  | "starting"
  | "thinking"
  | "executing"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "stopped";

export type AccentId = "titanium" | "violet" | "ocean" | "champagne" | "emerald" | "crimson" | "arctic";
export type ThemeMode = "ambient" | "fixed";
export type BackgroundId = "midnight" | "nebula" | "aurora" | "abyss" | "forest" | "ember" | "custom";
export type PageId = "agent" | "activity" | "projects" | "changes" | "history" | "browser" | "remote" | "doctor" | "settings" | "about";
export type Pace = "Step" | "Balanced" | "Batch";
export type ApprovalMode = "Ask" | "AutoSafe" | "Auto";
export type ActivityStatus = "completed" | "running" | "pending" | "failed" | "requires_approval";
export type CheckStatus = "passed" | "warning" | "failed" | "not_checked";

export interface AxionSettings {
  version: 1;
  language: "auto" | import("./i18n").Lang;
  themeMode: ThemeMode;
  accent: AccentId;
  glass: boolean;
  background: BackgroundId;
  customBackground: string;
  reduceMotion: boolean;
  performanceMode: boolean;
  density: "compact" | "comfortable";
  fontSize: number;
  startup: "last" | "projects";
  defaultPace: Pace;
  agentProvider: "deepseek" | "openai" | "anthropic";
  dryRunDefault: boolean;
  verbose: boolean;
  inspectorWidth: number;
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  defaultWorkspace: string | null;
  browserChromePath: string;
  browserAutoLaunch: boolean;
  browserReuseTab: boolean;
}

export const DEFAULT_SETTINGS: AxionSettings = {
  version: 1,
  language: "auto",
  themeMode: "ambient",
  accent: "titanium",
  glass: true,
  background: "midnight",
  customBackground: "#0A0C16",
  reduceMotion: false,
  performanceMode: false,
  density: "comfortable",
  fontSize: 14,
  startup: "last",
  defaultPace: "Balanced",
  agentProvider: "deepseek",
  dryRunDefault: false,
  verbose: false,
  inspectorWidth: 300,
  sidebarCollapsed: false,
  inspectorCollapsed: false,
  defaultWorkspace: null,
  browserChromePath: "",
  browserAutoLaunch: true,
  browserReuseTab: true,
};

export interface HostCapabilities {
  realAgentLoop: boolean;
  fakeChat: boolean;
  attachments: boolean;
  streamingReply: boolean;
  approvalCallbacks: boolean;
  choices: boolean;
  dryRun: boolean;
  pace: boolean;
  undoBackup: boolean;
  backups: boolean;
  gitFileDiff: boolean;
  browserLaunch: boolean;
  browserDiagnostics: boolean;
  remote?: boolean;
  sessionHistoryFromEngine: boolean;
}

export interface HostProbe {
  name: string;
  hostVersion: string;
  protocolVersion: string;
  engine: string;
  engineVersion: string;
  dotnetVersion: string;
  os: string;
  architecture: string;
  processId: number;
  is64Bit?: boolean;
  capabilities: HostCapabilities;
}

export interface HostStatus {
  running: boolean;
  phase: "connected" | "stopped" | "unavailable" | string;
  hostPath: string | null;
  runtime: string;
  error: string | null;
  probe: HostProbe | null;
  stderrTail: string[];
  protocolVersion: string;
}

export interface BrowserConfig {
  chromeDebugPort: number;
  userDataDir: string;
  autoLaunchChrome: boolean;
  chromePath: string;
  reuseExistingTab: boolean;
  maxTurnsPerChat: number;
  allowPlaywrightLaunch: boolean;
  closeChromeOnExit: boolean;
  enableDeepThink: boolean;
  enableSearch: boolean;
  selectorsFile: string;
  replySource: string;
  replyTimeoutSeconds: number;
  minDelayMs: number;
  maxDelayMs: number;
  maxMessagesPerMinute: number;
  windowMode: string;
  [key: string]: unknown;
}

export interface KeylessConfig {
  schemaVersion?: number | null;
  mode: ApprovalMode;
  browser: BrowserConfig;
  limits: {
    maxCommandsPerResponse: number;
    maxResponseChars: number;
    maxFileContentChars: number;
    maxCommandOutputChars: number;
    maxFormatRetries: number;
    maxIterationsPerTurn: number;
  };
  snapshot: {
    firstMessageMode: string;
    defaultMode: string;
    maxContextFiles: number;
    maxTotalAttachmentChars: number;
    maxDumpedFileChars: number;
    attachOnFeedback: boolean;
    refreshAfterEachBatch: boolean;
    filter: { sensitiveFilePatterns: string[]; maskSensitiveLines: boolean; [key: string]: unknown };
  };
  git: {
    autoInit: boolean;
    branchPrefix: string;
    protectedBranchPatterns: string[];
  };
  commands: {
    allowlist: string[];
    autoApprove: string[];
    batchFailureMode: string;
    timeoutSeconds: number;
  };
  agent: { pace: Pace };
  openai?: { apiKey?: string; model?: string; baseUrl?: string };
  anthropic?: { apiKey?: string; model?: string; baseUrl?: string };
}

export interface WorkspaceCapabilities {
  gitInstalled: boolean;
  isRepository: boolean;
  currentBranch: string;
  isAgentBranch: boolean;
  noGitMode: boolean;
}

export interface ToolInfo {
  tool: string;
  state: string;
  version: string;
  command: string;
  checkedAtUtc?: string;
}

export interface WorkspaceSessionInfo {
  exists: boolean;
  turn: number;
  branch: string;
  lastActivityUtc: string;
  createdAtUtc: string;
  agentChangedPaths: string[];
}

export interface WorkspaceInfo {
  path: string;
  name: string;
  config: KeylessConfig;
  capabilities: WorkspaceCapabilities | null;
  capabilitiesError: string | null;
  git: { isRepository: boolean; repositoryRoot: string | null; currentBranch: string; isDirty: boolean };
  gitError: string | null;
  tools: ToolInfo[];
  session: WorkspaceSessionInfo;
  backups: { count: number; latest: string | null; directory: string };
  configExists: boolean;
  inspectedAt: string;
}

export interface Project {
  id: string;
  path: string;
  name: string;
  createdAt: string;
  lastOpenedAt: string;
}

export type FileChangeStatus = "added" | "modified" | "deleted";

export interface FileChange {
  path: string;
  status: FileChangeStatus;
  code?: string;
}

export interface GitStatusInfo {
  isRepository: boolean;
  branch: string;
  isDirty: boolean;
  repositoryRoot: string | null;
  changes: FileChange[];
  error: string | null;
  checkedAt: string;
}

export interface GitFileDiff {
  path: string;
  status: FileChangeStatus;
  code: string;
  oldText: string;
  newText: string;
  oldTruncated: boolean;
  newTruncated: boolean;
  binary: boolean;
  sizeBytes: number;
  generatedAt: string;
}

export interface AgentMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
}

export interface AgentActivity {
  id: string;
  sessionId: string;
  type: string;
  status: ActivityStatus;
  description: string;
  detail?: string;
  createdAt: string;
  expandable?: string;
  commandKind?: string;
  target?: string;
  output?: string;
  exitCode?: number | null;
  durationSeconds?: number | null;
}

export interface PendingChange {
  path: string;
  kind: "create" | "update" | "edit" | "delete" | "move" | string;
  oldContent: string | null;
  newContent: string | null;
  createdAt?: string;
}

export interface ChangedPath {
  path: string;
  kind: string;
}

export interface AgentTurnResult {
  branch: string;
  turn: number;
  commits: string[];
  summary: string | null;
  completedByDone: boolean;
  stoppedReason: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  dryRun: boolean;
  changeSet: ChangedPath[];
  timings: string | null;
  autoApprovedCommands: number;
  confirmedCommands: number;
  diffStat: string;
}

export interface TurnError {
  code: string;
  message: string;
}

export interface TurnEnvelope {
  status: "completed" | "failed" | "stopped";
  result: AgentTurnResult | null;
  error: TurnError | null;
  startedAt: string;
  finishedAt: string;
}

export class BridgeError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
  }
}

export interface SessionRecord {
  id: string;
  workspacePath: string;
  workspaceName: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  status: AgentStatus;
  pace: Pace;
  dryRun: boolean;
  messages: AgentMessage[];
  activities: AgentActivity[];
  previews: PendingChange[];
  result: AgentTurnResult | null;
  error: TurnError | null;
}

export interface BrowserStatus {
  connected: boolean;
  verified: boolean;
  debugPortOpen: boolean;
  ownedByAgent: boolean;
  processCount: number;
  profileAvailable: boolean;
  profileDir: string;
  debugPort: number;
  configuredChromePath: string;
  detectedChromePath: string | null;
  autoLaunchChrome: boolean;
  reuseExistingTab: boolean;
  maxTurnsPerChat: number;
  replySource: string;
  deepSeekSession: "not_verified";
  deepSeekSessionNote: string;
  lastCheckedAt: string;
  error: string | null;
}

export interface BrowserLaunchResult {
  kind: string;
  userDataDir: string;
  launchedProcess: boolean;
  launchedProcessId: number;
  pageUrl: string | null;
  connected: boolean;
  profileAvailable: boolean;
  note: string;
  checkedAt: string;
}

export interface RemoteStatus {
  enabled: boolean;
  port: number;
  url: string;
  lanUrls: string[];
  token: string;
  workspace: string;
  clients: number;
}

export interface SelectorCheck {
  key: string;
  status: "Matched" | "NotFound" | "NotApplicableNow";
  fallbackIndex: number;
  matchCount: number;
  detail: string;
}

export interface ChatDiagnosticsReport {
  pageUrl: string;
  loggedIn: boolean;
  deepThinkPressed: string | null;
  searchPressed: string | null;
  inputAcceptsText: boolean;
  checks: SelectorCheck[];
  allRequiredMatched: boolean;
  capturedFiles: string[];
}

export interface ChatDiagnosticsResult {
  report: ChatDiagnosticsReport;
  checkedAt: string;
  note: string;
}

export interface DoctorCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface DoctorResult {
  checks: DoctorCheck[];
  tools: ToolInfo[];
  passed: number;
  warnings: number;
  failed: number;
  checkedAt: string;
  host: HostProbe;
}

export interface UndoResult {
  restored: string[];
  count: number;
  restoredAt: string;
}

export interface UiConfirmParams {
  sessionId: string;
  origin?: string;
  title: string;
  details: string;
  operationType: string;
}

export interface UiAskParams {
  sessionId: string;
  origin?: string;
  question: string;
}

export interface ChoiceOption {
  id: string;
  label: string;
  description?: string | null;
}

export interface UiChoiceParams {
  sessionId: string;
  origin?: string;
  title: string;
  defaultId: string;
  options: ChoiceOption[];
}

export interface UiRequest {
  id: string;
  method: "ui.confirm" | "ui.ask" | "ui.choice";
  params: UiConfirmParams | UiAskParams | UiChoiceParams;
  receivedAt: number;
}

export type HostEvent =
  | { type: "host.ready"; payload: HostProbe }
  | { type: "turn.started"; payload: { sessionId: string; turnId: string; workspace: string; request: string; dryRun: boolean; pace: Pace; startedAt: string } }
  | { type: "message.assistant"; payload: { sessionId: string; message: Omit<AgentMessage, "sessionId" | "role"> & { role?: "assistant"; sessionId?: string } } }
  | { type: "activity.progress"; payload: { sessionId: string; activity: { id: string; type: string; label?: string; description?: string; detail?: string; status: string; createdAt: string; commandKind?: string; target?: string; output?: string; exitCode?: number | null; durationSeconds?: number | null; errorMessage?: string } } }
  | { type: "file.preview"; payload: { sessionId: string; change: Omit<PendingChange, "createdAt"> } }
  | { type: "wait"; payload: { sessionId: string; waiting: boolean; message: string } }
  | { type: "turn.completed"; payload: { sessionId: string; result: AgentTurnResult; finishedAt: string } }
  | { type: "turn.failed"; payload: { sessionId: string; result: AgentTurnResult | null; error: TurnError; finishedAt: string } }
  | { type: "turn.stopped"; payload: { sessionId: string; result: AgentTurnResult | null; error: TurnError; finishedAt: string } }
  | { type: "ui.cancelled"; payload: { id?: string; method?: string; message?: string } }
  | { type: "ui.resolved"; payload: { id: string; method?: string } };

export interface Toast {
  id: string;
  tone: "info" | "success" | "warning" | "error";
  title: string;
  message?: string;
}
