import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  FileCode2,
  FileDiff,
  FolderGit2,
  GitCompareArrows,
  Info,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { call, normalizeBridgeError } from "../bridge";
import { DiffViewer } from "../components/DiffViewer";
import { Badge, Button, EmptyState, Notice, SectionHeader, Spinner, cx } from "../components/ui";
import { formatDateTime, relativeTime } from "../text";
import type { FileChangeStatus, GitFileDiff, GitStatusInfo, PendingChange, WorkspaceInfo } from "../types";

interface ChangesPageProps {
  workspace: WorkspaceInfo | null;
  git: GitStatusInfo | null;
  previews: PendingChange[];
  selectedFile: string | null;
  onSelectFile: (path: string) => void;
  onRefresh: () => Promise<void>;
  onUndoLatest: () => void;
  onBrowse: () => void;
  onOpenProjects: () => void;
  onOpenAgent: () => void;
  busy: boolean;
}

const STATUS_LABEL: Record<FileChangeStatus, string> = { added: "Added", modified: "Modified", deleted: "Deleted" };
const STATUS_TONE: Record<FileChangeStatus, "success" | "info" | "error"> = { added: "success", modified: "info", deleted: "error" };

function codeLetter(change: { status: FileChangeStatus; code?: string }): string {
  if (change.code) {
    const trimmed = change.code.trim();
    if (trimmed.startsWith("??")) return "A";
    if (trimmed.includes("D")) return "D";
    if (trimmed.includes("A")) return "A";
    if (trimmed.includes("R")) return "R";
    if (trimmed) return "M";
  }
  return change.status === "added" ? "A" : change.status === "deleted" ? "D" : "M";
}

export function ChangesPage({ workspace, git, previews, selectedFile, onSelectFile, onRefresh, onUndoLatest, onBrowse, onOpenProjects, onOpenAgent, busy }: ChangesPageProps) {
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [diff, setDiff] = useState<GitFileDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const cache = useRef<Map<string, GitFileDiff>>(new Map());
  const seq = useRef(0);

  const preview = useMemo(() => (previewPath ? previews.find((item) => item.path === previewPath) ?? null : null), [previewPath, previews]);
  const gitFiles = git?.changes ?? [];
  const activePath = preview ? preview.path : selectedFile ?? gitFiles[0]?.path ?? null;

  useEffect(() => {
    // A new workspace invalidates every cached diff and the current selection.
    cache.current.clear();
    setPreviewPath(null);
    setDiff(null);
    setDiffError(null);
  }, [workspace?.path]);

  useEffect(() => {
    if (selectedFile) setPreviewPath(null);
  }, [selectedFile]);

  useEffect(() => {
    // Git status was re-read (turn finished, refresh, undo): cached file pairs may be stale.
    cache.current.clear();
  }, [git?.checkedAt]);

  useEffect(() => {
    if (!workspace || !activePath || preview) {
      setDiff(null);
      setDiffError(null);
      return;
    }
    const cached = cache.current.get(activePath);
    if (cached) {
      setDiff(cached);
      setDiffError(null);
      return;
    }
    const requestId = ++seq.current;
    setDiffLoading(true);
    setDiffError(null);
    void (async () => {
      try {
        const file = await call<GitFileDiff>("git.file", { path: workspace.path, file: activePath });
        if (requestId !== seq.current) return;
        cache.current.set(activePath, file);
        setDiff(file);
      } catch (caught) {
        if (requestId !== seq.current) return;
        setDiff(null);
        setDiffError(normalizeBridgeError(caught).message);
      } finally {
        if (requestId === seq.current) setDiffLoading(false);
      }
    })();
  }, [workspace, activePath, preview, reloadTick]);

  const refreshAll = async () => {
    cache.current.clear();
    await onRefresh();
    setReloadTick((value) => value + 1);
  };

  const selectGitFile = (path: string) => {
    setPreviewPath(null);
    onSelectFile(path);
  };

  if (!workspace) {
    return (
      <div className="page changes-page">
        <SectionHeader title="Changes" description="Review Git changes in the open workspace." />
        <EmptyState
          icon={GitCompareArrows}
          title="No workspace open"
          message="Open a project to inspect its branch, changed files and diffs. Nothing is changed until KeylessAgent Core applies an approved operation."
          action={
            <div className="btn-row center">
              <Button variant="primary" icon={FolderGit2} onClick={onBrowse}>Open folder</Button>
              <Button variant="secondary" onClick={onOpenProjects}>Projects</Button>
            </div>
          }
        />
      </div>
    );
  }

  const hasAny = gitFiles.length > 0 || previews.length > 0;
  const selectedGitChange = gitFiles.find((file) => file.path === activePath);
  const previewTruncated = preview ? undefined : diff?.oldTruncated || diff?.newTruncated ? "The host truncated one side of this diff to keep IPC messages bounded. The file on disk is unchanged." : undefined;

  return (
    <div className="page changes-page">
      <SectionHeader
        title="Changes"
        description={`Review work in ${workspace.name} before or after Core applies it. Diffs are read-only and never approve changes.`}
        actions={
          <>
            {workspace.backups.count > 0 && (
              <Button variant="secondary" icon={RotateCcw} onClick={onUndoLatest} disabled={busy} title="Restore the files changed by the latest agent turn from Core's backup">
                Restore latest backup
              </Button>
            )}
            <Button variant="secondary" icon={RefreshCw} onClick={() => void refreshAll()}>Refresh</Button>
            <Button variant="ghost" icon={FileDiff} onClick={onOpenAgent}>Back to Agent</Button>
          </>
        }
      />

      <div className="changes-meta-strip">
        <span><GitCompareArrows size={13} aria-hidden />Branch <strong className="mono">{git?.branch || workspace.capabilities?.currentBranch || "—"}</strong></span>
        {git?.isRepository ? (
          <span className={cx("git-state", git.isDirty && "dirty")}>{git.isDirty ? `${gitFiles.length} uncommitted change${gitFiles.length === 1 ? "" : "s"}` : "Working tree clean"}</span>
        ) : (
          <Badge tone="neutral">No Git repository</Badge>
        )}
        <span>Checked {relativeTime(git?.checkedAt)}</span>
        {workspace.backups.count > 0 && (
          <span className="backup-meta" title={workspace.backups.directory}>
            Latest backup <strong className="mono">{workspace.backups.latest}</strong> · {workspace.backups.count} available
          </span>
        )}
      </div>

      {git?.error && (
        <div className="changes-notice"><Notice tone="warning" icon={AlertTriangle}><strong>Git status warning:</strong> {git.error}</Notice></div>
      )}

      {!hasAny ? (
        <EmptyState
          icon={GitCompareArrows}
          title={git?.isRepository ? "No changes to review" : "This folder is not a Git repository"}
          message={
            git?.error
              ? git.error
              : git?.isRepository
                ? "There are no uncommitted changes. When KeylessAgent Core edits files during a turn, they appear here for review."
                : "KeylessAgent can work in a non-Git folder when auto-init is allowed. Diffs appear here when the folder has version control or after Core initializes it."
          }
          action={<Button variant="secondary" icon={RefreshCw} onClick={() => void refreshAll()}>Check again</Button>}
        />
      ) : (
        <div className="changes-layout">
          <aside className="changes-files glass-subtle" aria-label="Changed files">
            {previews.length > 0 && (
              <div className="change-group">
                <div className="change-group-title"><span>Pending previews</span><span className="count-pill">{previews.length}</span></div>
                <ul>
                  {previews.map((item, index) => (
                    <li key={`${item.path}-${index}`}>
                      <button
                        type="button"
                        className={cx("change-file", previewPath === item.path && "active")}
                        onClick={() => setPreviewPath(item.path)}
                        title={`${item.path} — preview from Core (${item.kind})`}
                      >
                        <span className="file-code preview">{item.kind === "delete" ? "D" : item.kind === "create" ? "A" : "M"}</span>
                        <span className="change-file-copy">
                          <strong>{item.path}</strong>
                          <small>{item.kind} · preview, not applied by UI</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="change-group">
              <div className="change-group-title"><span>Working tree</span><span className="count-pill">{gitFiles.length}</span></div>
              {gitFiles.length === 0 ? (
                <p className="changes-empty-list">No uncommitted files.</p>
              ) : (
                <ul>
                  {gitFiles.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        className={cx("change-file", !preview && activePath === file.path && "active")}
                        onClick={() => selectGitFile(file.path)}
                        title={file.path}
                      >
                        <span className={cx("file-code", `file-${file.status}`)}>{codeLetter(file)}</span>
                        <span className="change-file-copy">
                          <strong>{file.path}</strong>
                          <small>{STATUS_LABEL[file.status] ?? file.status}{file.code ? ` · ${file.code.trim() || "staged"}` : ""}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="changes-legend">
              <span><i className="legend-dot added" />Added</span>
              <span><i className="legend-dot modified" />Modified</span>
              <span><i className="legend-dot deleted" />Deleted</span>
            </div>
          </aside>

          <section className="changes-diff-pane" aria-label="Diff viewer">
            {preview ? (
              <>
                <header className="diff-file-head">
                  <div className="diff-file-title">
                    <FileCode2 size={16} aria-hidden />
                    <strong className="mono">{preview.path}</strong>
                    <Badge tone="warning">Core preview</Badge>
                    <Badge tone="info">{preview.kind}</Badge>
                  </div>
                  <span className="diff-file-meta">Reported by Core during the active session · not applied by this page</span>
                </header>
                <Notice tone="info" icon={Info}>
                  This preview comes from the <code>file.preview</code> event. Opening it never approves the change. Core asks for approval through its own dialog, and only Core applies files.
                </Notice>
                {preview.oldContent === null && preview.newContent === null ? (
                  <div className="diff-placeholder">
                    <AlertTriangle size={20} aria-hidden />
                    <strong>No preview content was sent</strong>
                    <span>Core reported a {preview.kind} of this path without text. The result appears in Git after Core applies it.</span>
                  </div>
                ) : (
                  <DiffViewer key={preview.path} fileName={preview.path} oldText={preview.oldContent ?? ""} newText={preview.newContent ?? ""} />
                )}
              </>
            ) : activePath === null ? (
              <div className="diff-placeholder">
                <FileCode2 size={22} aria-hidden />
                <strong>Select a file to view its diff</strong>
                <span>Read-only view of uncommitted changes from Git.</span>
              </div>
            ) : diffLoading ? (
              <div className="diff-placeholder"><Spinner label="Loading diff" /><strong>Loading diff…</strong><span>Reading the file pair from the .NET host.</span></div>
            ) : diffError ? (
              <div className="diff-error">
                <Notice tone="error" icon={AlertTriangle}>
                  <strong>Could not load the diff for {activePath}</strong>
                  <p>{diffError}</p>
                </Notice>
                <div className="btn-row">
                  <Button variant="secondary" icon={RefreshCw} onClick={() => void refreshAll()}>Refresh workspace</Button>
                </div>
              </div>
            ) : diff ? (
              <>
                <header className="diff-file-head">
                  <div className="diff-file-title">
                    <FileCode2 size={16} aria-hidden />
                    <strong className="mono">{diff.path}</strong>
                    <Badge tone={STATUS_TONE[diff.status] ?? "neutral"}>{STATUS_LABEL[diff.status] ?? diff.status}</Badge>
                    {diff.binary && <Badge tone="warning">Binary</Badge>}
                    {diff.oldTruncated || diff.newTruncated ? <Badge tone="warning">Truncated</Badge> : null}
                  </div>
                  <span className="diff-file-meta">
                    {selectedGitChange?.code ? `git status ${selectedGitChange.code.trim() || "staged"} · ` : ""}
                    {diff.sizeBytes.toLocaleString()} bytes · generated {formatDateTime(diff.generatedAt)}
                  </span>
                </header>
                {diff.binary ? (
                  <div className="diff-placeholder">
                    <AlertTriangle size={20} aria-hidden />
                    <strong>Binary file</strong>
                    <span>AXION shows a text diff only. Use Git in a terminal to review this binary change.</span>
                  </div>
                ) : (
                  <DiffViewer
                    key={diff.path + String(reloadTick)}
                    fileName={diff.path}
                    oldText={diff.oldText}
                    newText={diff.newText}
                    truncatedNote={previewTruncated}
                  />
                )}
                <p className="changes-disclaimer">Diff reflects the working tree as reported by Git through KeylessAgent Core. This screen never modifies, stages, commits, approves or rejects anything.</p>
              </>
            ) : (
              <div className="diff-placeholder">
                <FileCode2 size={22} aria-hidden />
                <strong>Select a file to view its diff</strong>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
