import { useDeferredValue, useMemo, useState } from "react";
import {
  ChevronRight,
  Clock3,
  Copy,
  Download,
  FolderGit2,
  History as HistoryIcon,
  PlayCircle,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { ActivityList } from "../components/ActivityList";
import { MarkdownMessage } from "../components/MarkdownMessage";
import { Badge, Button, EmptyState, IconButton, SectionHeader, cx } from "../components/ui";
import { buildReceipt, formatDateTime, relativeTime, sanitizeExportText, truncate } from "../text";
import { STATUS_LABEL } from "../theme";
import type { AgentStatus, SessionRecord, Toast } from "../types";

interface HistoryPageProps {
  history: SessionRecord[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onOpenWorkspace: (path: string) => Promise<boolean>;
  pushToast: (toast: Omit<Toast, "id">) => void;
  running: boolean;
}

const OUTCOME_TONE: Record<AgentStatus, "neutral" | "info" | "success" | "error" | "warning" | "violet"> = {
  idle: "neutral",
  starting: "violet",
  thinking: "violet",
  executing: "info",
  waiting_approval: "warning",
  completed: "success",
  failed: "error",
  stopped: "neutral",
};

function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function HistoryPage({ history, selectedId, onSelect, onDelete, onClear, onOpenWorkspace, pushToast, running }: HistoryPageProps) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [outcome, setOutcome] = useState<"all" | "completed" | "failed" | "stopped">("all");
  const [workspaceFilter, setWorkspaceFilter] = useState("all");
  const [replaying, setReplaying] = useState(false);

  const workspaces = useMemo(() => Array.from(new Set(history.map((session) => session.workspaceName))).sort(), [history]);
  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return history.filter((session) => {
      if (outcome !== "all" && session.status !== outcome) return false;
      if (workspaceFilter !== "all" && session.workspaceName !== workspaceFilter) return false;
      if (!needle) return true;
      const haystack = [session.title, session.workspaceName, session.workspacePath, session.result?.summary ?? "", ...session.messages.map((message) => message.content)].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [deferredQuery, history, outcome, workspaceFilter]);

  const selected = history.find((session) => session.id === selectedId) ?? null;

  const copyReceipt = async (session: SessionRecord) => {
    const receipt = sanitizeExportText(buildReceipt(session));
    try {
      await navigator.clipboard.writeText(receipt);
      pushToast({ tone: "success", title: "Execution receipt copied", message: "Markdown report copied to the clipboard." });
    } catch {
      pushToast({ tone: "warning", title: "Clipboard unavailable", message: "The receipt could not be copied. Use Download instead." });
    }
  };

  const downloadReceipt = (session: SessionRecord) => {
    const receipt = sanitizeExportText(buildReceipt(session));
    downloadText(`axion-receipt-${session.id.slice(0, 12)}.md`, receipt);
    pushToast({ tone: "success", title: "Execution receipt saved", message: "Markdown report downloaded." });
  };

  const replay = (session: SessionRecord) => {
    if (running) {
      pushToast({ tone: "warning", title: "A turn is running", message: "Stop the current turn before reopening a recorded session for replay." });
      return;
    }
    if (selectedId === session.id) {
      setReplaying((value) => !value);
      return;
    }
    onSelect(session.id);
    setReplaying(true);
  };

  return (
    <div className="page history-page">
      <SectionHeader
        title="History"
        description="Sessions recorded on this computer. AXION stores titles, messages and activity locally; it never stores browser credentials."
        actions={
          history.length > 0 ? (
            <Button variant="danger" icon={Trash2} onClick={onClear} disabled={replaying}>Clear history</Button>
          ) : undefined
        }
      />

      {history.length === 0 ? (
        <EmptyState
          icon={HistoryIcon}
          title="No sessions recorded yet"
          message="After you send a request in the Agent Workspace, the recorded conversation, real engine activity and result appear here as a replayable history and Markdown execution receipt."
        />
      ) : (
        <div className="history-layout">
          <aside className="history-list-pane glass-subtle" aria-label="Recorded sessions">
            <div className="history-filters">
              <div className="search-box">
                <Search size={15} aria-hidden />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search sessions, requests, replies…" aria-label="Search sessions" spellCheck={false} />
                {query && <IconButton icon={X} label="Clear search" onClick={() => setQuery("")} />}
              </div>
              <div className="history-filter-row">
                <select className="input select" value={outcome} onChange={(event) => setOutcome(event.target.value as typeof outcome)} aria-label="Filter by outcome">
                  <option value="all">All outcomes</option>
                  <option value="completed">Completed</option>
                  <option value="failed">Failed</option>
                  <option value="stopped">Stopped</option>
                </select>
                <select className="input select" value={workspaceFilter} onChange={(event) => setWorkspaceFilter(event.target.value)} aria-label="Filter by workspace">
                  <option value="all">All workspaces</option>
                  {workspaces.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </div>
            </div>
            <div className="history-count">{filtered.length} of {history.length} session{history.length === 1 ? "" : "s"}</div>
            {filtered.length === 0 ? (
              <div className="history-empty-filter">
                <strong>No sessions match these filters</strong>
                <span>Change the search, outcome or workspace filter.</span>
              </div>
            ) : (
              <ul className="history-list">
                {filtered.map((session) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      className={cx("history-row", selectedId === session.id && "active")}
                      onClick={() => { onSelect(session.id); setReplaying(false); }}
                    >
                      <div className="history-row-top">
                        <strong>{truncate(session.title, 64)}</strong>
                        <Badge tone={OUTCOME_TONE[session.status]}>{STATUS_LABEL[session.status]}</Badge>
                      </div>
                      <span className="history-row-summary">{session.result?.summary ? truncate(session.result.summary, 110) : truncate(session.messages[session.messages.length - 1]?.content.replace(/\s+/g, " ") ?? session.title, 110)}</span>
                      <div className="history-row-meta">
                        <span><FolderGit2 size={12} aria-hidden />{session.workspaceName}</span>
                        <span><Clock3 size={12} aria-hidden />{relativeTime(session.updatedAt)}</span>
                        {session.result && <span>{session.result.changeSet.length} file{session.result.changeSet.length === 1 ? "" : "s"} changed</span>}
                        {session.result?.branch && <span className="mono">{truncate(session.result.branch, 26)}</span>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <section className="history-detail glass-subtle" aria-label="Session details">
            {!selected ? (
              <div className="diff-placeholder">
                <HistoryIcon size={24} aria-hidden />
                <strong>Select a session to inspect it</strong>
                <span>Recorded messages, real engine activity, result metadata and the Markdown execution receipt are available for every saved session.</span>
              </div>
            ) : replaying ? (
              <div className="replay-view">
                <header className="replay-head">
                  <div>
                    <Badge tone="accent"><PlayCircle size={12} aria-hidden />Recorded session replay</Badge>
                    <h2>{selected.title}</h2>
                    <p>Recorded content only. Replay does not re-run the agent or emit new events.</p>
                  </div>
                  <Button variant="secondary" size="sm" icon={X} onClick={() => setReplaying(false)}>Close replay</Button>
                </header>
                <div className="replay-scroll">
                  {selected.messages.map((message) => (
                    <article key={message.id} className={cx("replay-msg", message.role)}>
                      <div className="replay-msg-head">
                        <strong>{message.role === "user" ? "You" : message.role === "assistant" ? "AXION" : "System"}</strong>
                        <span>{formatDateTime(message.createdAt)}</span>
                      </div>
                      {message.role === "assistant" ? (
                        <div className="msg-assistant-card"><MarkdownMessage text={message.content} /></div>
                      ) : (
                        <p className="replay-text" dir="auto">{message.content}</p>
                      )}
                    </article>
                  ))}
                  {selected.error && (
                    <div className="replay-error" role="alert"><ShieldAlert size={15} aria-hidden /><span><strong>{selected.error.code}</strong> — {selected.error.message}</span></div>
                  )}
                  {selected.result && (
                    <div className="replay-result">
                      <h3>Result</h3>
                      {selected.result.summary && <p dir="auto">{selected.result.summary}</p>}
                      <div className="replay-result-meta">
                        <span>Turn {selected.result.turn}</span>
                        {selected.result.branch && <span className="mono">{selected.result.branch}</span>}
                        <span>{selected.result.changeSet.length} files changed</span>
                        {selected.result.dryRun && <Badge tone="info">Dry run</Badge>}
                      </div>
                      {selected.result.diffStat && <pre>{selected.result.diffStat}</pre>}
                    </div>
                  )}
                  {selected.activities.length > 0 && (
                    <div className="replay-activity">
                      <h3>Recorded activity <span className="count-pill">{selected.activities.length}</span></h3>
                      <ActivityList activities={selected.activities} />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="history-detail-body">
                <header className="history-detail-head">
                  <div className="history-detail-title">
                    <h2>{selected.title}</h2>
                    <div className="history-detail-badges">
                      <Badge tone={OUTCOME_TONE[selected.status]}>{STATUS_LABEL[selected.status]}</Badge>
                      {selected.result?.dryRun && <Badge tone="info">Dry run</Badge>}
                      {selected.workspaceName && <Badge tone="neutral">{selected.workspaceName}</Badge>}
                    </div>
                  </div>
                  <div className="history-detail-actions">
                    <Button size="sm" variant="primary" icon={PlayCircle} onClick={() => replay(selected)} disabled={selected.messages.length === 0 && selected.activities.length === 0} title="Review the recorded messages and activity without re-running the agent">
                      {replaying ? "Close replay" : "Open replay"}
                    </Button>
                    <Button size="sm" variant="secondary" icon={Copy} onClick={() => void copyReceipt(selected)}>Copy receipt</Button>
                    <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadReceipt(selected)}>Download .md</Button>
                    <IconButton icon={Trash2} label="Delete this recorded session" tone="danger" onClick={() => onDelete(selected.id)} />
                  </div>
                </header>

                <p className="history-detail-summary" dir="auto">
                  {selected.result?.summary || truncate(selected.messages.find((message) => message.role === "assistant")?.content.replace(/[#*`>]/g, "").replace(/\s+/g, " ") ?? "No summary was recorded for this session.", 280)}
                </p>

                <dl className="detail-grid">
                  <div><dt>Session ID</dt><dd className="mono" title={selected.id}>{selected.id}</dd></div>
                  <div><dt>Workspace</dt><dd title={selected.workspacePath}>{selected.workspaceName} <span className="mono muted">· {selected.workspacePath}</span></dd></div>
                  <div><dt>Started</dt><dd>{formatDateTime(selected.createdAt)}</dd></div>
                  <div><dt>Last updated</dt><dd>{formatDateTime(selected.updatedAt)}</dd></div>
                  <div><dt>Branch</dt><dd className="mono">{selected.result?.branch || "Not reported"}</dd></div>
                  <div><dt>Engine turn</dt><dd>{selected.result ? selected.result.turn : "Not reported"}</dd></div>
                  <div><dt>Messages</dt><dd>{selected.messages.length}</dd></div>
                  <div><dt>Activities</dt><dd>{selected.activities.length}</dd></div>
                  <div><dt>Changed files</dt><dd>{selected.result ? selected.result.changeSet.length : "Not reported"}</dd></div>
                  <div><dt>Pace / Dry run</dt><dd>{selected.pace} · {selected.dryRun ? "Dry run" : "Live"}</dd></div>
                  <div><dt>Auto-approved / confirmed commands</dt><dd>{selected.result ? `${selected.result.autoApprovedCommands} / ${selected.result.confirmedCommands}` : "Not reported"}</dd></div>
                  <div><dt>Commits</dt><dd>{selected.result ? selected.result.commits.length : "Not reported"}</dd></div>
                </dl>

                {selected.error && (
                  <div className="history-error" role="alert">
                    <ShieldAlert size={15} aria-hidden />
                    <div><strong>{selected.error.code}</strong><p>{selected.error.message}</p></div>
                  </div>
                )}

                {selected.result && selected.result.changeSet.length > 0 && (
                  <section className="history-section">
                    <h3>Changed files <span className="count-pill">{selected.result.changeSet.length}</span></h3>
                    <ul className="history-changes">
                      {selected.result.changeSet.map((change) => (
                        <li key={`${change.kind}-${change.path}`}><Badge tone={change.kind === "delete" ? "error" : change.kind === "create" ? "success" : "info"}>{change.kind}</Badge><span className="mono">{change.path}</span></li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="history-section">
                  <h3>Conversation preview</h3>
                  {selected.messages.length === 0 ? (
                    <p className="inspector-muted">No messages were recorded for this session.</p>
                  ) : (
                    <ul className="history-message-preview">
                      {selected.messages.slice(-3).map((message) => (
                        <li key={message.id}>
                          <span className={cx("role-tag", message.role)}>{message.role === "user" ? "You" : message.role === "assistant" ? "AXION" : "System"}</span>
                          <p dir="auto">{truncate(message.content.replace(/```[\s\S]*?```/g, "[code block]").replace(/\s+/g, " "), 220)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Button size="sm" variant="secondary" icon={PlayCircle} onClick={() => replay(selected)} disabled={selected.messages.length === 0 && selected.activities.length === 0}>Open replay</Button>
                </section>

                <section className="history-section">
                  <h3>Continue in workspace</h3>
                  <p className="inspector-muted">
                    KeylessAgent does not reload a previous conversation from disk. Opening the workspace resumes on its agent branch when Core's session state exists; this page keeps the recorded replay and receipt.
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={FolderGit2}
                    onClick={() => void onOpenWorkspace(selected.workspacePath)}
                    disabled={running}
                    title={running ? "Stop the running turn before switching workspace" : `Open ${selected.workspacePath}`}
                  >
                    Open workspace
                  </Button>
                </section>

                <p className="history-receipt-note">
                  <ChevronRight size={12} aria-hidden /> Execution receipts include only recorded session data. Private keys and bearer-style tokens are redacted before export.
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
