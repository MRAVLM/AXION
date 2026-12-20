import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  CircleStop,
  Copy,
  FileDiff,
  FlaskConical,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitCompareArrows,
  PencilLine,
  Plus,
  ShieldAlert,
  Square,
  WifiOff,
} from "lucide-react";
import { isDemo } from "../bridge";
import { AgentStatusBadge } from "../components/StatusBadge";
import { MarkdownMessage } from "../components/MarkdownMessage";
import { DiffViewer } from "../components/DiffViewer";
import { Modal } from "../components/Modal";
import { AxionMark } from "../components/Brand";
import { Badge, Button, EmptyState, Notice, Segmented, cx } from "../components/ui";
import { messageDirection } from "../text";
import { STATUS_LABEL } from "../theme";
import type {
  AccentId,
  AgentMessage,
  AgentStatus,
  AxionSettings,
  HostStatus,
  Pace,
  PendingChange,
  SessionRecord,
  Toast,
  WorkspaceInfo,
} from "../types";

const SUGGESTIONS = [
  "Explain the structure of this workspace and where I should start.",
  "Review the current Git changes for bugs and regressions.",
  "Find the cause of the latest failing test and propose a minimal fix.",
];

function MessageItem({
  message,
  language,
  canEdit,
  onEdit,
  onCopy,
}: {
  message: AgentMessage;
  language: AxionSettings["language"];
  canEdit: boolean;
  onEdit: (text: string) => void;
  onCopy: (text: string) => void;
}) {
  const dir = messageDirection(message.content, language);
  if (message.role === "user") {
    return (
      <article className="msg-row user" data-role="user">
        <div className="msg-shell">
          <div className="msg-meta">
            <span className="msg-author">You</span>
            <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
          </div>
          <div className="msg-user-bubble" dir={dir}>
            <span>{message.content}</span>
          </div>
          <div className="msg-actions">
            <button type="button" className="msg-action" onClick={() => onCopy(message.content)} title="Copy message">
              <Copy size={13} aria-hidden /><span>Copy</span>
            </button>
            {canEdit && (
              <button type="button" className="msg-action" onClick={() => onEdit(message.content)} title="Put this request back in the composer to edit and resend">
                <PencilLine size={13} aria-hidden /><span>Edit &amp; resend</span>
              </button>
            )}
          </div>
        </div>
      </article>
    );
  }
  return (
    <article className="msg-row assistant" data-role="assistant">
      <div className="msg-avatar" aria-hidden><AxionMark height={22} /></div>
      <div className="msg-shell">
        <div className="msg-meta">
          <span className="msg-author">AXION</span>
          <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
        </div>
        <div className="msg-assistant-card" dir={dir === "rtl" ? "rtl" : "ltr"}>
          <MarkdownMessage text={message.content} />
        </div>
        <div className="msg-actions">
          <button type="button" className="msg-action" onClick={() => onCopy(message.content)} title="Copy response">
            <Copy size={13} aria-hidden /><span>Copy</span>
          </button>
        </div>
      </div>
    </article>
  );
}

function TurnResultCard({ session, onOpenChanges }: { session: SessionRecord; onOpenChanges: (path?: string) => void }) {
  const result = session.result;
  if (!result) return null;
  const cancelled = session.status === "stopped";
  const stoppedOther = result.stoppedReason && result.errorCode !== "KA_CANCELLED";
  return (
    <section className={`turn-card tone-${session.status}`} aria-label="Execution result">
      <header className="turn-card-head">
        <div className="turn-card-title">
          <span className="turn-dot" aria-hidden />
          <strong>{cancelled ? "Turn stopped" : stoppedOther ? "Turn ended early" : "Turn completed"}</strong>
          {result.dryRun && <Badge tone="info"><FlaskConical size={11} aria-hidden />Dry run</Badge>}
        </div>
        <div className="turn-card-meta">
          <span>Turn {result.turn}</span>
          {result.branch && <span><GitBranch size={12} aria-hidden />{result.branch}</span>}
        </div>
      </header>
      {result.summary && <p className="turn-summary" dir="auto">{result.summary}</p>}
      {stoppedOther && <p className="turn-warning">Stopped before completion: {result.stoppedReason}</p>}
      {result.errorMessage && <Notice tone="error" icon={ShieldAlert}><strong>{result.errorCode ?? "Engine error"}</strong> — {result.errorMessage}</Notice>}
      <div className="turn-grid">
        <div><span>Changed files</span><strong>{result.changeSet.length}</strong></div>
        <div><span>Commits</span><strong>{result.commits.length}</strong></div>
        <div><span>Auto-approved commands</span><strong>{result.autoApprovedCommands}</strong></div>
        <div><span>Confirmed commands</span><strong>{result.confirmedCommands}</strong></div>
        {result.timings && <div className="wide"><span>Timings</span><strong className="mono">{result.timings}</strong></div>}
      </div>
      {result.changeSet.length > 0 && (
        <div className="turn-changes">
          <div className="turn-block-label">Changes reported by Core</div>
          <ul>
            {result.changeSet.map((change) => (
              <li key={`${change.kind}-${change.path}`}>
                <button type="button" className="turn-change" onClick={() => onOpenChanges(change.path)} title="Open in Changes">
                  <Badge tone={change.kind === "delete" ? "error" : change.kind === "create" ? "success" : "info"}>{change.kind}</Badge>
                  <span className="mono">{change.path}</span>
                  <FileDiff size={13} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.diffStat && (
        <details className="turn-diffstat">
          <summary>Diff stat</summary>
          <pre>{result.diffStat}</pre>
        </details>
      )}
      {result.commits.length > 0 && (
        <div className="turn-changes">
          <div className="turn-block-label">Commits</div>
          <ul className="commit-list">
            {result.commits.map((commit) => <li key={commit} className="mono">{commit}</li>)}
          </ul>
        </div>
      )}
      <footer className="turn-card-foot">
        <Button size="sm" variant="secondary" icon={GitCompareArrows} onClick={() => onOpenChanges(result.changeSet[0]?.path)}>Review changes</Button>
      </footer>
    </section>
  );
}

interface AgentPageProps {
  workspace: WorkspaceInfo | null;
  host: HostStatus | null;
  hostLoading: boolean;
  settings: AxionSettings;
  accent: AccentId;
  active: SessionRecord | null;
  waitingMessage: string | null;
  agentStatus: AgentStatus;
  preview: PendingChange | null;
  onClosePreview: () => void;
  onSend: (workspace: WorkspaceInfo, request: string, options: { dryRun: boolean; pace: Pace; verbose: boolean }) => Promise<boolean>;
  onStop: () => Promise<void>;
  onNewSession: () => void;
  onOpenProjects: () => void;
  onBrowse: () => void;
  onOpenChanges: (path?: string) => void;
  onOpenDoctor: () => void;
  onToast: (toast: Omit<Toast, "id">) => void;
}

export function AgentPage({
  workspace,
  host,
  hostLoading,
  settings,
  active,
  waitingMessage,
  agentStatus,
  preview,
  onClosePreview,
  onSend,
  onStop,
  onNewSession,
  onOpenProjects,
  onBrowse,
  onOpenChanges,
  onOpenDoctor,
  onToast,
}: AgentPageProps) {
  const [draft, setDraft] = useState("");
  const [pace, setPace] = useState<Pace>(settings.defaultPace);
  const [dryRun, setDryRun] = useState(settings.dryRunDefault);
  const [verbose, setVerbose] = useState(settings.verbose);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  useEffect(() => setPace(settings.defaultPace), [settings.defaultPace]);
  useEffect(() => setDryRun(settings.dryRunDefault), [settings.dryRunDefault]);
  useEffect(() => setVerbose(settings.verbose), [settings.verbose]);

  const running = agentStatus === "starting" || agentStatus === "thinking" || agentStatus === "executing" || agentStatus === "waiting_approval";
  const hostReady = Boolean(host?.running);
  const canSend = Boolean(workspace) && hostReady && !running && draft.trim().length > 0;
  const draftDir = messageDirection(draft, settings.language);

  // Auto-size the composer up to a comfortable maximum.
  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 220)}px`;
  }, [draft]);

  const messageCount = active?.messages.length ?? 0;
  const activityCount = active?.activities.length ?? 0;
  useEffect(() => {
    if (!stickRef.current) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messageCount, activityCount, active?.status, waitingMessage]);

  const submit = useCallback(() => {
    if (!workspace || !canSend) return;
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    stickRef.current = true;
    void onSend(workspace, text, { dryRun, pace, verbose });
  }, [canSend, draft, dryRun, onSend, pace, verbose, workspace]);

  const copyText = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        onToast({ tone: "success", title: `${label} copied` });
      } catch {
        onToast({ tone: "warning", title: "Clipboard unavailable", message: "The system clipboard could not be written." });
      }
    },
    [onToast],
  );

  const editMessage = useCallback((text: string) => {
    setDraft(text);
    textareaRef.current?.focus();
  }, []);

  const latestResultShown = Boolean(active?.result || active?.error);
  const pendingCount = active?.previews.length ?? 0;

  return (
    <div className={cx("page agent-page", running && "is-running")}>
      <header className="page-header agent-header">
        <div className="agent-header-main">
          <div className="agent-header-title">
            <h1 title={active?.title}>{active ? active.title : workspace ? `Work with ${workspace.name}` : "Agent Workspace"}</h1>
            <div className="agent-header-sub">
              <AgentStatusBadge status={agentStatus} />
              {workspace && (
                <span className="header-context" title={workspace.path}>
                  <FolderOpen size={13} aria-hidden />
                  <span>{workspace.name}</span>
                  {workspace.capabilities?.currentBranch && (
                    <>
                      <span className="dot-sep">·</span>
                      <GitBranch size={12} aria-hidden />
                      <span className="mono">{workspace.capabilities.currentBranch}</span>
                    </>
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="agent-header-actions">
            <Button size="sm" variant="secondary" icon={GitCompareArrows} onClick={() => onOpenChanges()} title="Review workspace changes">
              Changes
            </Button>
            <Button size="sm" variant="ghost" icon={Plus} onClick={onNewSession} disabled={running || !active} title="Start a new session">
              New session
            </Button>
            {running && (
              <Button size="sm" variant="danger" icon={CircleStop} onClick={() => void onStop()} title="Stop the current turn">
                Stop
              </Button>
            )}
          </div>
        </div>
      </header>

      {!hostReady && !hostLoading && (
        <div className="agent-banner">
          <Notice tone="error" icon={WifiOff}>
            <strong>Runtime host is offline.</strong>{" "}
            {host?.error ?? "The KeylessAgent host did not start."}{" "}
            <button type="button" className="link-btn" onClick={onOpenDoctor}>Open Doctor<ArrowUp size={12} aria-hidden className="rotate-45" /></button>
          </Notice>
        </div>
      )}
      {hostReady && host?.probe && host.probe.capabilities.fakeChat && (
        <div className="agent-banner">
          <Notice tone="error" icon={ShieldAlert}><strong>Unsupported runtime:</strong> this host reports a fake chat engine. AXION refuses to present fake replies as real work.</Notice>
        </div>
      )}

      <div
        className="agent-scroll"
        ref={scrollRef}
        onScroll={(event) => {
          const node = event.currentTarget;
          stickRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 90;
        }}
      >
        {!workspace ? (
          <div className="agent-empty-wrap">
            <EmptyState
              icon={FolderGit2}
              title="Open a workspace to begin"
              message="AXION needs a project folder. KeylessAgent Core inspects the workspace, protects its default branches and keeps backups before changing files."
              action={
                <div className="btn-row center">
                  <Button variant="primary" icon={FolderOpen} onClick={onBrowse}>Open folder</Button>
                  <Button variant="secondary" icon={FolderGit2} onClick={onOpenProjects}>Projects</Button>
                </div>
              }
            />
            <div className="hero-note">
              <AxionMark height={18} />
              <span>No workspace is changed until you send a request and approve any operation Core asks about.</span>
            </div>
          </div>
        ) : !active || active.messages.length === 0 ? (
          <div className="agent-hero">
            <div className="hero-mark" aria-hidden>
              <span className="hero-ring r1" />
              <span className="hero-ring r2" />
              <AxionMark height={64} />
            </div>
            <h2>What should AXION build?</h2>
            <p>
              Work in <strong>{workspace.name}</strong> on branch <code>{workspace.capabilities?.currentBranch || "—"}</code>. Requests run through KeylessAgent Core and your authenticated DeepSeek browser session.
            </p>
            <div className="suggestion-list">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="suggestion"
                  onClick={() => {
                    setDraft(suggestion);
                    textareaRef.current?.focus();
                  }}
                >
                  <span>{suggestion}</span>
                  <ArrowUp size={14} aria-hidden />
                </button>
              ))}
            </div>
            <div className="hero-facts">
              <span><ShieldAlert size={13} aria-hidden />Approvals stay with Core</span>
              <span><FileDiff size={13} aria-hidden />Review before commit</span>
              <span><FlaskConical size={13} aria-hidden />Dry run available</span>
            </div>
          </div>
        ) : (
          <div className="conversation">
            {active.messages.map((message, index) => (
              <MessageItem
                key={message.id}
                message={message}
                language={settings.language}
                canEdit={!running && message.role === "user" && index === active.messages.length - 1}
                onEdit={editMessage}
                onCopy={(text) => void copyText(text, "Message")}
              />
            ))}

            {active.activities.length > 0 && (
              <details className="inline-activity" open={running || undefined}>
                <summary>
                  <span>Engine activity</span>
                  <span className="count-pill">{active.activities.length}</span>
                  <span className="inline-activity-hint">Real events from KeylessAgent Core</span>
                </summary>
                <ol className="mini-activity-list">
                  {active.activities.slice(-8).map((activity) => (
                    <li key={activity.id} className={`mini-activity state-${activity.status}`}>
                      <span className="mini-dot" aria-hidden />
                      <span className="mini-desc">{activity.description}</span>
                      <span className="mini-status">{activity.status.replace("_", " ")}</span>
                    </li>
                  ))}
                </ol>
              </details>
            )}

            {running && (
              <div className="thinking-row" role="status" aria-live="polite">
                <span className="thinking-pulse" aria-hidden><AxionMark height={24} /></span>
                <div className="thinking-copy">
                  <strong>{STATUS_LABEL[agentStatus === "waiting_approval" ? "waiting_approval" : agentStatus]}</strong>
                  <span>
                    {agentStatus === "waiting_approval"
                      ? "Your decision is needed in the approval dialog."
                      : waitingMessage || (agentStatus === "executing" ? "Executing the approved changes in the workspace…" : agentStatus === "starting" ? "Preparing the KeylessAgent session…" : "Waiting for the model reply through the browser session…")}
                  </span>
                </div>
                <span className="typing-dots" aria-hidden><i /><i /><i /></span>
              </div>
            )}

            {pendingCount > 0 && (
              <div className="preview-banner">
                <FileDiff size={15} aria-hidden />
                <div>
                  <strong>{pendingCount} change preview{pendingCount === 1 ? "" : "s"} from KeylessAgent Core</strong>
                  <span>Review the diff from the Inspector. Approval is requested separately by Core; opening a preview never approves it.</span>
                </div>
              </div>
            )}

            {latestResultShown && (
              <>
                {active.error && active.status === "failed" && (
                  <div className="turn-error" role="alert">
                    <Notice tone="error" icon={ShieldAlert}>
                      <strong>Turn failed{active.error.code ? ` · ${active.error.code}` : ""}</strong>
                      <p>{active.error.message}</p>
                    </Notice>
                  </div>
                )}
                {active.status === "stopped" && !active.result && (
                  <Notice tone="info" icon={Square}><strong>Stopped.</strong> {active.error?.message ?? "The turn was cancelled before it finished."}</Notice>
                )}
                <TurnResultCard session={active} onOpenChanges={onOpenChanges} />
              </>
            )}
          </div>
        )}
      </div>

      <div className="composer-area">
        <div className={cx("composer glass", running && "running", !hostReady && "offline")}>
          <textarea
            ref={textareaRef}
            className="composer-input"
            dir={draftDir}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
            rows={1}
            disabled={!workspace || running}
            placeholder={
              !workspace
                ? "Open a workspace to start a session…"
                : running
                  ? "AXION is working. Stop the turn to send another request…"
                  : "Describe what to build, fix or explain…"
            }
            aria-label="Message to AXION"
          />
          <div className="composer-bar">
            <div className="composer-controls">
              <div className="pace-control" title="Execution pace passed to KeylessAgent Core for this turn">
                <span className="control-label">Pace</span>
                <Segmented<Pace>
                  ariaLabel="Execution pace"
                  value={pace}
                  onChange={setPace}
                  options={[
                    { value: "Step", label: "Step" },
                    { value: "Balanced", label: "Balanced" },
                    { value: "Batch", label: "Batch" },
                  ]}
                />
              </div>
              <button
                type="button"
                className={cx("chip-toggle", dryRun && "on")}
                aria-pressed={dryRun}
                disabled={running || !workspace}
                onClick={() => setDryRun((value) => !value)}
                title="Ask KeylessAgent Core to preview the plan without applying workspace changes or running commands."
              >
                <FlaskConical size={13} aria-hidden /><span>Dry run</span>
              </button>
              <button
                type="button"
                className={cx("chip-toggle subtle", verbose && "on")}
                aria-pressed={verbose}
                disabled={running || !workspace}
                onClick={() => setVerbose((value) => !value)}
                title="Include diagnostic detail in the runtime output for this turn."
              >
                Verbose
              </button>
            </div>
            <div className="composer-submit">
              {running ? (
                <Button variant="danger" icon={CircleStop} onClick={() => void onStop()} title="Stop the running turn (Core cancels and cleans up)">
                  Stop
                </Button>
              ) : (
                <Button variant="primary" icon={ArrowUp} onClick={submit} disabled={!canSend} title="Send (Enter)">
                  Send
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="composer-hint">
          <span><kbd className="kbd">Enter</kbd> send · <kbd className="kbd">Shift</kbd>+<kbd className="kbd">Enter</kbd> new line</span>
          <span className="composer-hint-right">
            {isDemo() && <Badge tone="warning">Demo preview — replies are not real</Badge>}
            {workspace && !running && <span>Dry run {dryRun ? "on" : "off"} · Verbose {verbose ? "on" : "off"}</span>}
          </span>
        </div>
      </div>

      <Modal
        open={preview !== null}
        title={preview ? `Preview: ${preview.path}` : "Preview"}
        subtitle="Change preview reported by KeylessAgent Core. Opening this viewer does not approve or apply it."
        onClose={onClosePreview}
        size="lg"
        footer={<Button variant="secondary" onClick={onClosePreview}>Close preview</Button>}
      >
        {preview && (
          <>
            <div className="approval-meta">
              <span>Core operation</span>
              <Badge tone="info">{preview.kind}</Badge>
            </div>
            {preview.oldContent === null && preview.newContent === null ? (
              <Notice tone="info">Core sent a preview event without content for this operation. The full change will be visible in Git after Core applies it.</Notice>
            ) : (
              <DiffViewer
                fileName={preview.path}
                oldText={preview.oldContent ?? ""}
                newText={preview.newContent ?? ""}
              />
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
