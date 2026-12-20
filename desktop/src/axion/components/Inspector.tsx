import { useCallback, useRef, useState } from "react";
import {
  ChevronRight,
  FileCode2,
  FolderOpen,
  GitBranch,
  GitCompareArrows,
  History as HistoryIcon,
  PanelRightClose,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { relativeTime } from "../text";
import type { AgentStatus, GitStatusInfo, HostStatus, PendingChange, SessionRecord, WorkspaceInfo } from "../types";
import { AgentStatusBadge } from "./StatusBadge";
import { Badge, Button, IconButton, cx } from "./ui";

interface InspectorProps {
  collapsed: boolean;
  width: number;
  onWidthCommit: (width: number) => void;
  onCollapse: () => void;
  workspace: WorkspaceInfo | null;
  git: GitStatusInfo | null;
  host: HostStatus | null;
  agentStatus: AgentStatus;
  activeSession: SessionRecord | null;
  onReviewChanges: () => void;
  onOpenFile: (path: string) => void;
  onPreviewSelect: (preview: PendingChange) => void;
  onUndoLatest: () => void;
  onRefresh: () => void;
  onOpenBrowser: () => void;
  busy: boolean;
}

const KIND_ICON: Record<string, string> = { create: "A", update: "M", edit: "M", delete: "D", move: "R" };

export function Inspector({
  collapsed,
  width,
  onWidthCommit,
  onCollapse,
  workspace,
  git,
  host,
  agentStatus,
  activeSession,
  onReviewChanges,
  onOpenFile,
  onPreviewSelect,
  onUndoLatest,
  onRefresh,
  onOpenBrowser,
  busy,
}: InspectorProps) {
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragState = useRef<{ startX: number; startWidth: number; current: number } | null>(null);
  const displayWidth = dragWidth ?? width;

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragState.current = { startX: event.clientX, startWidth: width, current: width };
      setDragWidth(width);
    },
    [width],
  );
  const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const state = dragState.current;
    if (!state) return;
    const next = Math.min(520, Math.max(240, Math.round(state.startWidth + (state.startX - event.clientX))));
    state.current = next;
    setDragWidth(next);
  }, []);
  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!dragState.current) return;
      const final = dragState.current.current;
      dragState.current = null;
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may already be released.
      }
      setDragWidth(null);
      onWidthCommit(final);
    },
    [onWidthCommit],
  );

  if (collapsed) return null;

  const toolsMissing = workspace?.tools.filter((tool) => tool.state !== "available") ?? [];
  const backups = workspace?.backups;
  const branch = git?.branch || workspace?.capabilities?.currentBranch || "—";
  const changed = git?.changes ?? [];
  const isRunning = agentStatus === "starting" || agentStatus === "thinking" || agentStatus === "executing" || agentStatus === "waiting_approval";

  return (
    <aside
      className={cx("inspector", dragWidth !== null && "resizing")}
      style={{ width: displayWidth }}
      aria-label="Inspector"
    >
      <div
        className="inspector-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize inspector"
        aria-valuemin={240}
        aria-valuemax={520}
        aria-valuenow={displayWidth}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            onWidthCommit(Math.min(520, displayWidth + 16));
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            onWidthCommit(Math.max(240, displayWidth - 16));
          }
        }}
      />
      <div className="inspector-head">
        <span className="inspector-title">Inspector</span>
        <IconButton icon={PanelRightClose} label="Collapse inspector" onClick={onCollapse} />
      </div>

      <div className="inspector-scroll">
        <section className="inspector-section">
          <h3>Agent state</h3>
          <div className="inspector-state">
            <AgentStatusBadge status={agentStatus} />
            {isRunning && <span className="inspector-pulse" aria-hidden />}
          </div>
          <dl className="kv">
            <div><dt>Session</dt><dd title={activeSession?.title}>{activeSession ? activeSession.title : "No active session"}</dd></div>
            <div><dt>Pace</dt><dd>{activeSession?.pace ?? "—"}</dd></div>
            <div><dt>Dry run</dt><dd>{activeSession ? (activeSession.dryRun ? "Yes" : "No") : "—"}</dd></div>
            <div><dt>Updated</dt><dd>{relativeTime(activeSession?.updatedAt)}</dd></div>
          </dl>
          {activeSession && activeSession.messages.length > 0 && (
            <div className="inspector-stats">
              <span><strong>{activeSession.messages.filter((m) => m.role === "assistant").length}</strong> replies</span>
              <span><strong>{activeSession.activities.length}</strong> activities</span>
            </div>
          )}
        </section>

        <section className="inspector-section">
          <h3>Context</h3>
          {workspace ? (
            <>
              <div className="context-path" title={workspace.path}><FolderOpen size={13} aria-hidden /><span>{workspace.path}</span></div>
              <dl className="kv">
                <div><dt>Branch</dt><dd className="mono"><GitBranch size={12} aria-hidden />{branch}</dd></div>
                <div><dt>Git</dt><dd>{git?.isRepository ? (git.isDirty ? <Badge tone="warning">Modified</Badge> : <Badge tone="success">Clean</Badge>) : <Badge tone="neutral">No repository</Badge>}</dd></div>
                <div><dt>Config</dt><dd>{workspace.configExists ? "keyless.json" : "Defaults"}</dd></div>
                <div><dt>Mode</dt><dd>{workspace.config.mode}</dd></div>
                <div><dt>Turn</dt><dd>{workspace.session.exists ? workspace.session.turn : "—"}</dd></div>
              </dl>
              <div className="inspector-actions">
                <Button size="sm" variant="secondary" icon={GitCompareArrows} onClick={onReviewChanges}>Review changes</Button>
                <Button size="sm" variant="ghost" icon={RefreshCw} onClick={onRefresh} disabled={busy} aria-label="Refresh workspace">Refresh</Button>
              </div>
            </>
          ) : (
            <p className="inspector-muted">Open a workspace to see its branch, Git status and files.</p>
          )}
        </section>

        {workspace && (
          <section className="inspector-section">
            <div className="inspector-section-head">
              <h3>Changed files <span className="count-pill">{changed.length}</span></h3>
              {changed.length > 0 && (
                <button type="button" className="link-btn" onClick={onReviewChanges}>Open<ChevronRight size={12} aria-hidden /></button>
              )}
            </div>
            {changed.length === 0 ? (
              <p className="inspector-muted">{git?.error ? git.error : "No uncommitted changes."}</p>
            ) : (
              <ul className="file-list">
                {changed.map((file) => (
                  <li key={file.path}>
                    <button type="button" className="file-row" onClick={() => onOpenFile(file.path)} title={file.path}>
                      <span className={cx("file-code", `file-${file.status}`)}>{file.code?.trim().charAt(0) || file.status.charAt(0).toUpperCase()}</span>
                      <span className="file-path">{file.path}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {activeSession && activeSession.previews.length > 0 && (
          <section className="inspector-section">
            <h3>Session previews <span className="count-pill">{activeSession.previews.length}</span></h3>
            <ul className="file-list">
              {activeSession.previews.map((preview, index) => (
                <li key={`${preview.path}-${index}`}>
                  <button type="button" className="file-row" onClick={() => onPreviewSelect(preview)} title={preview.path}>
                    <span className="file-code preview">{KIND_ICON[preview.kind] ?? "•"}</span>
                    <span className="file-path">{preview.path}</span>
                    <FileCode2 size={13} aria-hidden className="file-row-end" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="inspector-muted">Previews are shown before Core applies them. Opening one never approves it.</p>
          </section>
        )}

        {workspace && (
          <section className="inspector-section">
            <h3><ShieldCheck size={13} aria-hidden /> Checkpoints</h3>
            {/* Core stores pre-apply file backups; this is not a full repository snapshot timeline. */}
            <dl className="kv">
              <div><dt>Backups</dt><dd>{backups?.count ?? 0}</dd></div>
              <div><dt>Latest</dt><dd className="mono" title={backups?.latest ?? undefined}>{backups?.latest ?? "None"}</dd></div>
            </dl>
            {backups && backups.count > 0 ? (
              <>
                <p className="inspector-muted mono small" title={backups.directory}>{backups.directory}</p>
                <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onUndoLatest} disabled={busy}>
                  Restore latest backup
                </Button>
              </>
            ) : (
              <p className="inspector-muted">No AXION backup exists for this workspace yet.</p>
            )}
          </section>
        )}

        <section className="inspector-section">
          <h3><Wrench size={13} aria-hidden /> Runtime</h3>
          <dl className="kv">
            <div><dt>Host</dt><dd>{host?.running ? <Badge tone="success">Connected</Badge> : <Badge tone="error">Offline</Badge>}</dd></div>
            <div><dt>Engine</dt><dd>{host?.probe?.engine ?? "—"}</dd></div>
            <div><dt>Protocol</dt><dd className="mono">v{host?.protocolVersion ?? "1"}</dd></div>
            <div><dt>Browser</dt><dd><button type="button" className="link-btn" onClick={onOpenBrowser}>Open Browser<ChevronRight size={12} aria-hidden /></button></dd></div>
          </dl>
          {toolsMissing.length > 0 && (
            <div className="inspector-tools-warning">
              <HistoryIcon size={13} aria-hidden />
              <span>Missing or stub tools: {toolsMissing.map((tool) => tool.tool).join(", ")}</span>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
