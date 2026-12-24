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
  Paperclip,
  PencilLine,
  Plus,
  ShieldAlert,
  Square,
  WifiOff,
  X,
} from "lucide-react";
import { isDemo, pickFiles } from "../bridge";
import { useI18n } from "../i18n";
import { AgentStatusBadge } from "../components/StatusBadge";
import { MarkdownMessage } from "../components/MarkdownMessage";
import { DiffViewer } from "../components/DiffViewer";
import { Modal } from "../components/Modal";
import { AxionMark, AxionOrb } from "../components/Brand";
import { Badge, Button, Notice, Segmented, Tooltip, cx } from "../components/ui";
import { messageDirection, titleFromRequest } from "../text";
import type {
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

function statusKey(status: AgentStatus): string {
  switch (status) {
    case "starting": return "agent.starting";
    case "thinking": return "agent.thinking";
    case "executing": return "agent.executing";
    case "waiting_approval": return "agent.waitingApproval";
    case "completed": return "agent.completed";
    case "failed": return "agent.failed";
    case "stopped": return "agent.stopped";
    default: return "agent.idle";
  }
}

function relativePath(workspacePath: string, filePath: string): string {
  const normalize = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "");
  const root = normalize(workspacePath);
  const file = normalize(filePath);
  if (file.toLowerCase().startsWith(root.toLowerCase() + "/")) return file.slice(root.length + 1);
  return file.split("/").pop() ?? file;
}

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
  const { t } = useI18n();
  const dir = messageDirection(message.content, language);
  if (message.role === "user") {
    return (
      <article className="msg-row user" data-role="user">
        <div className="msg-shell">
          <div className="msg-user-bubble" dir={dir}>
            <span>{message.content}</span>
          </div>
          <div className="msg-actions">
            <button type="button" className="msg-action" onClick={() => onCopy(message.content)} title={t("agent.copy")}>
              <Copy size={12} aria-hidden /><span>{t("agent.copy")}</span>
            </button>
            {canEdit && (
              <button type="button" className="msg-action" onClick={() => onEdit(message.content)} title={t("agent.editResend")}>
                <PencilLine size={12} aria-hidden /><span>{t("agent.editResend")}</span>
              </button>
            )}
          </div>
        </div>
      </article>
    );
  }
  return (
    <article className="msg-row assistant" data-role="assistant">
      <div className="msg-avatar" aria-hidden><AxionMark height={18} /></div>
      <div className="msg-shell">
        <div className="msg-assistant-card" dir={dir === "rtl" ? "rtl" : "ltr"}>
          <MarkdownMessage text={message.content} />
        </div>
        <div className="msg-actions">
          <button type="button" className="msg-action" onClick={() => onCopy(message.content)} title={t("agent.copy")}>
            <Copy size={12} aria-hidden /><span>{t("agent.copy")}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

function TurnResultCard({ session, onOpenChanges }: { session: SessionRecord; onOpenChanges: (path?: string) => void }) {
  const { t } = useI18n();
  const result = session.result;
  if (!result) return null;
  return (
    <section className={`turn-card tone-${session.status}`} aria-label="Execution result">
      <header className="turn-card-head">
        <div className="turn-card-title">
          <span className="turn-dot" aria-hidden />
          <strong>{session.status === "stopped" ? t("agent.stopped") : t("agent.turnDone")}</strong>
          {result.dryRun && <Badge tone="info"><FlaskConical size={10} aria-hidden />{t("agent.dryRun")}</Badge>}
        </div>
        <span className="turn-card-meta">{result.branch || `#${result.turn}`}</span>
      </header>
      {result.summary && <p className="turn-summary" dir="auto">{result.summary}</p>}
      {result.errorMessage && <Notice tone="error" icon={ShieldAlert}><strong>{result.errorCode ?? "Engine error"}</strong> — {result.errorMessage}</Notice>}
      {result.changeSet.length > 0 && (
        <div className="turn-changes">
          {result.changeSet.map((change) => (
            <button key={`${change.kind}-${change.path}`} type="button" className="turn-change" onClick={() => onOpenChanges(change.path)} title={t("agent.reviewChanges")}>
              <Badge tone={change.kind === "delete" ? "error" : change.kind === "create" ? "success" : "info"}>{change.kind}</Badge>
              <span className="mono">{change.path}</span>
              <FileDiff size={12} aria-hidden />
            </button>
          ))}
        </div>
      )}
      <footer className="turn-card-foot">
        <Button size="sm" variant="secondary" icon={GitCompareArrows} onClick={() => onOpenChanges(result.changeSet[0]?.path)}>{t("agent.reviewChanges")}</Button>
      </footer>
    </section>
  );
}

interface AgentPageProps {
  workspace: WorkspaceInfo | null;
  host: HostStatus | null;
  hostLoading: boolean;
  settings: AxionSettings;
  active: SessionRecord | null;
  waitingMessage: string | null;
  agentStatus: AgentStatus;
  preview: PendingChange | null;
  onClosePreview: () => void;
  onSend: (workspace: WorkspaceInfo, request: string, options: { dryRun: boolean; pace: Pace; verbose: boolean; provider?: AxionSettings["agentProvider"] }) => Promise<boolean>;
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
  const { t, lang } = useI18n();
  const PROVIDER_LABEL = { deepseek: t("settings.providerDeepSeek"), openai: t("settings.providerOpenAI"), anthropic: t("settings.providerAnthropic") } as const;
  const [draft, setDraft] = useState("");
  const [pace, setPace] = useState<Pace>(settings.defaultPace);
  const [dryRun, setDryRun] = useState(settings.dryRunDefault);
  const [verbose, setVerbose] = useState(settings.verbose);
  const [attached, setAttached] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  useEffect(() => setPace(settings.defaultPace), [settings.defaultPace]);
  useEffect(() => setDryRun(settings.dryRunDefault), [settings.dryRunDefault]);
  useEffect(() => setVerbose(settings.verbose), [settings.verbose]);
  useEffect(() => { setAttached([]); }, [workspace?.path]);

  const running = agentStatus === "starting" || agentStatus === "thinking" || agentStatus === "executing" || agentStatus === "waiting_approval";
  const hostReady = Boolean(host?.running);
  const canSend = Boolean(workspace) && hostReady && !running && draft.trim().length > 0;
  const draftDir = messageDirection(draft, settings.language);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 180)}px`;
  }, [draft]);

  const messageCount = active?.messages.length ?? 0;
  const activityCount = active?.activities.length ?? 0;
  useEffect(() => {
    if (!stickRef.current) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messageCount, activityCount, active?.status, waitingMessage]);

  const suggestions = [t("agent.suggestion1"), t("agent.suggestion2"), t("agent.suggestion3")];

  const submit = useCallback(() => {
    if (!workspace || !canSend) return;
    const text = draft.trim();
    if (!text) return;
    const context = attached.length > 0
      ? `\n\n${t("agent.contextFiles")}: ${attached.map((file) => `\`${file}\``).join(", ")}`
      : "";
    setDraft("");
    setAttached([]);
    stickRef.current = true;
    void onSend(workspace, text + context, { dryRun, pace, verbose, provider: settings.agentProvider });
  }, [attached, canSend, draft, dryRun, onSend, pace, settings.agentProvider, t, verbose, workspace]);

  const copyText = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        onToast({ tone: "success", title: t("agent.copied") });
      } catch {
        onToast({ tone: "warning", title: "Clipboard unavailable" });
      }
    },
    [onToast, t],
  );

  const editMessage = useCallback((text: string) => {
    setDraft(text);
    textareaRef.current?.focus();
  }, []);

  const addFiles = useCallback(async () => {
    if (!workspace) return;
    try {
      const picked = await pickFiles();
      if (picked.length === 0) return;
      const next = picked.map((file) => relativePath(workspace.path, file));
      setAttached((current) => Array.from(new Set([...current, ...next])).slice(0, 12));
      if (!isDemo()) onToast({ tone: "info", title: t("agent.addFiles"), message: t("agent.filesHint") });
    } catch {
      onToast({ tone: "warning", title: t("agent.noFilesPicked") });
    }
  }, [onToast, t, workspace]);

  const latestResultShown = Boolean(active?.result || active?.error);
  const pendingCount = active?.previews.length ?? 0;
  const allActivities = active?.activities ?? [];
  const recentActivities = allActivities.slice(-6);
  const recentActivityIds = new Set(recentActivities.map((activity) => activity.id));
  const terminalActivities = allActivities
    .filter((activity) => activity.type === "CommandCompleted" && activity.commandKind === "RunCommand")
    .slice(-3)
    .filter((activity) => !recentActivityIds.has(activity.id));
  const terminalActivityIds = new Set(terminalActivities.map((activity) => activity.id));
  const inlineActivities = terminalActivities.length > 0
    ? allActivities.filter((activity) => recentActivityIds.has(activity.id) || terminalActivityIds.has(activity.id))
    : recentActivities;

  return (
    <div className={cx("page agent-page", running && "is-running")}>
      <header className="page-header agent-header">
        <div className="agent-header-main">
          <div className="agent-header-title">
            <h1 title={active?.title}>{active && active.messages.length > 0 ? active.title : workspace ? workspace.name : "AXION"}</h1>
            <div className="agent-header-sub">
              <AgentStatusBadge status={agentStatus} />
              {workspace?.capabilities?.currentBranch && (
                <span className="header-context" title={workspace.path}>
                  <GitBranch size={12} aria-hidden /><span className="mono">{workspace.capabilities.currentBranch}</span>
                </span>
              )}
              <span className="header-context" title={t("settings.provider")}>
                <span>{PROVIDER_LABEL[settings.agentProvider]}</span>
              </span>
            </div>
          </div>
          <div className="agent-header-actions">
            <Button size="sm" variant="ghost" icon={GitCompareArrows} onClick={() => onOpenChanges()} title={t("agent.changes")}>{t("agent.changes")}</Button>
            <Button size="sm" variant="secondary" icon={Plus} onClick={onNewSession} disabled={running} title={t("agent.newSession")}>{t("agent.newSession")}</Button>
            {running && (
              <Button size="sm" variant="danger" icon={CircleStop} onClick={() => void onStop()} title={t("agent.stop")}>{t("agent.stop")}</Button>
            )}
          </div>
        </div>
      </header>

      {!hostReady && !hostLoading && (
        <div className="agent-banner">
          <Notice tone="error" icon={WifiOff}>
            <strong>{t("shell.runtimeOff")}.</strong>{" "}
            {host?.error ?? ""}{" "}
            <button type="button" className="link-btn" onClick={onOpenDoctor}>{t("nav.doctor")}</button>
          </Notice>
        </div>
      )}
      {hostReady && host?.probe && host.probe.capabilities.fakeChat && (
        <div className="agent-banner">
          <Notice tone="error" icon={ShieldAlert}><strong>Unsupported runtime:</strong> fake chat engine detected.</Notice>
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
            <div className="agent-empty-card glass">
              <AxionOrb size={96} />
              <h2>{t("agent.openWsTitle")}</h2>
              <p>{t("agent.openWsDesc")}</p>
              <div className="btn-row center">
                <Button variant="primary" icon={FolderOpen} onClick={onBrowse}>{t("projects.openFolder")}</Button>
                <Button variant="secondary" icon={FolderGit2} onClick={onOpenProjects}>{t("nav.projects")}</Button>
              </div>
            </div>
          </div>
        ) : !active || active.messages.length === 0 ? (
          <div className="agent-hero">
            <div className="agent-hero-card glass">
              <AxionOrb size={112} />
              <h2>{t("agent.heroTitle")}</h2>
              <p>{t("agent.heroSub", { name: workspace.name, branch: workspace.capabilities?.currentBranch || "—" })}</p>
              <div className="suggestion-list">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="suggestion"
                    onClick={() => { setDraft(suggestion); textareaRef.current?.focus(); }}
                  >
                    <span>{suggestion}</span>
                    <ArrowUp size={13} aria-hidden />
                  </button>
                ))}
              </div>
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
                onCopy={(text) => void copyText(text)}
              />
            ))}

            {active.activities.length > 0 && (
              <details className="inline-activity" open={running || undefined}>
                <summary>
                  <span>{t("agent.activity")}</span>
                  <span className="count-pill">{active.activities.length}</span>
                </summary>
                <ol className="mini-activity-list">
                  {inlineActivities.map((activity) => (
                    <li key={activity.id} className={`mini-activity state-${activity.status}`}>
                      <span className="mini-dot" aria-hidden />
                      <div className="mini-body">
                        <span className="mini-desc">{activity.description}</span>
                        {activity.type === "CommandCompleted" && activity.commandKind === "RunCommand" && activity.output && activity.output.trim().length > 0 && (
                          <pre className="mini-terminal">{activity.output.trim().slice(0, 600)}</pre>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </details>
            )}

            {running && (
              <div className="thinking-row" role="status" aria-live="polite">
                <span className="thinking-pulse" aria-hidden><AxionMark height={20} /></span>
                <div className="thinking-copy">
                  <strong>{t(statusKey(agentStatus))}</strong>
                  <span>
                    {agentStatus === "waiting_approval"
                      ? t("agent.waitApprovalNote")
                      : waitingMessage || (agentStatus === "executing" ? t("agent.executing") : agentStatus === "starting" ? t("agent.connecting") : t("agent.workingNote"))}
                  </span>
                </div>
                <span className="typing-dots" aria-hidden><i /><i /><i /></span>
              </div>
            )}

            {pendingCount > 0 && (
              <div className="preview-banner">
                <FileDiff size={14} aria-hidden />
                <span>{pendingCount} preview{pendingCount === 1 ? "" : "s"}</span>
              </div>
            )}

            {latestResultShown && (
              <>
                {active.error && active.status === "failed" && (
                  <div className="turn-error" role="alert">
                    <Notice tone="error" icon={ShieldAlert}>
                      <strong>{t("agent.failed")}{active.error.code ? ` · ${active.error.code}` : ""}</strong>
                      <p>{active.error.message}</p>
                    </Notice>
                  </div>
                )}
                {active.status === "stopped" && !active.result && (
                  <Notice tone="info" icon={Square}><strong>{t("agent.stopped")}.</strong> {active.error?.message ?? ""}</Notice>
                )}
                <TurnResultCard session={active} onOpenChanges={onOpenChanges} />
              </>
            )}
          </div>
        )}
      </div>

      <div className="composer-area">
        <div className={cx("composer glass", running && "running", !hostReady && "offline")}>
          {attached.length > 0 && (
            <div className="composer-files">
              {attached.map((file) => (
                <span key={file} className="file-chip" title={file}>
                  <Paperclip size={11} aria-hidden />
                  <span className="mono">{file}</span>
                  <button type="button" onClick={() => setAttached((current) => current.filter((entry) => entry !== file))} aria-label={`Remove ${file}`}>
                    <X size={11} aria-hidden />
                  </button>
                </span>
              ))}
            </div>
          )}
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
            placeholder={!workspace ? t("agent.placeholderNoWs") : running ? t("agent.placeholderRunning") : t("agent.placeholder")}
            aria-label="Message to AXION"
          />
          <div className="composer-bar">
            <div className="composer-controls">
              <button
                type="button"
                className="composer-tool"
                onClick={() => void addFiles()}
                disabled={!workspace || running}
                title={t("agent.addFiles")}
                aria-label={t("agent.addFiles")}
              >
                <Paperclip size={15} aria-hidden />
              </button>
              <div className="pace-control" title={t("agent.pace")}>
                <Segmented<Pace>
                  ariaLabel={t("agent.pace")}
                  value={pace}
                  onChange={setPace}
                  options={[
                    { value: "Step", label: t("settings.paceStep") },
                    { value: "Balanced", label: t("settings.paceBalanced") },
                    { value: "Batch", label: t("settings.paceBatch") },
                  ]}
                />
              </div>
              <Tooltip label={t("agent.dryRun")}>
                <button
                  type="button"
                  className={cx("chip-toggle", dryRun && "on")}
                  aria-pressed={dryRun}
                  disabled={running || !workspace}
                  onClick={() => setDryRun((value) => !value)}
                >
                  <FlaskConical size={12} aria-hidden /><span>{t("agent.dryRun")}</span>
                </button>
              </Tooltip>
              <button
                type="button"
                className={cx("chip-toggle subtle", verbose && "on")}
                aria-pressed={verbose}
                disabled={running || !workspace}
                onClick={() => setVerbose((value) => !value)}
                title={t("agent.verbose")}
              >
                {t("agent.verbose")}
              </button>
            </div>
            <div className="composer-submit">
              {running ? (
                <Button variant="danger" icon={CircleStop} onClick={() => void onStop()} title={t("agent.stop")}>{t("agent.stop")}</Button>
              ) : (
                <Button variant="primary" icon={ArrowUp} onClick={submit} disabled={!canSend} title={t("agent.send")}>{t("agent.send")}</Button>
              )}
            </div>
          </div>
        </div>
        <div className="composer-hint">
          <span>{lang === "fa" ? "Enter ارسال · Shift+Enter خط جدید" : "Enter to send · Shift+Enter new line"}</span>
          {isDemo() && <Badge tone="warning">{t("shell.demoNote")}</Badge>}
        </div>
      </div>

      <Modal
        open={preview !== null}
        title={preview ? preview.path : "Preview"}
        subtitle={preview?.kind}
        onClose={onClosePreview}
        size="lg"
        footer={<Button variant="secondary" onClick={onClosePreview}>{t("agent.close")}</Button>}
      >
        {preview && (
          preview.oldContent === null && preview.newContent === null ? (
            <Notice tone="info">{titleFromRequest(preview.path)}</Notice>
          ) : (
            <DiffViewer fileName={preview.path} oldText={preview.oldContent ?? ""} newText={preview.newContent ?? ""} />
          )
        )}
      </Modal>
    </div>
  );
}
