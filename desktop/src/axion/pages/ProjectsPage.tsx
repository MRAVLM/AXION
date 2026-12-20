import { useDeferredValue, useState } from "react";
import { Clock3, FolderGit2, FolderOpen, GitBranch, RefreshCw, Search, Trash2, X } from "lucide-react";
import { relativeTime } from "../text";
import type { GitStatusInfo, Project, Toast, WorkspaceInfo } from "../types";
import { Badge, Button, EmptyState, IconButton, SectionHeader, Spinner, cx } from "../components/ui";

interface ProjectsPageProps {
  projects: Project[];
  current: WorkspaceInfo | null;
  git: GitStatusInfo | null;
  openingPath: string | null;
  loading: boolean;
  onOpen: (path: string) => Promise<boolean>;
  onBrowse: () => Promise<boolean>;
  onSelect: (id: string) => Promise<boolean>;
  onRemove: (id: string) => void;
  onRefresh: () => Promise<void>;
  onOpenChanges: () => void;
  pushToast: (toast: Omit<Toast, "id">) => void;
}

function dirname(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const index = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  return index > 0 ? trimmed.slice(0, index) : trimmed;
}

export function ProjectsPage({ projects, current, git, openingPath, loading, onOpen, onBrowse, onSelect, onRemove, onRefresh, onOpenChanges, pushToast }: ProjectsPageProps) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [pathDraft, setPathDraft] = useState("");
  const [manualOpen, setManualOpen] = useState(false);

  const filtered = projects.filter((project) => {
    const needle = deferredQuery.trim().toLowerCase();
    if (!needle) return true;
    return project.name.toLowerCase().includes(needle) || project.path.toLowerCase().includes(needle);
  });

  const openManual = async () => {
    const path = pathDraft.trim();
    if (!path) return;
    const ok = await onOpen(path);
    if (ok) {
      setPathDraft("");
      setManualOpen(false);
    }
  };

  return (
    <div className="page projects-page">
      <SectionHeader
        title="Projects"
        description="Workspaces you have opened in AXION. Opening a project never copies or modifies its files."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => { if (current) void onRefresh(); else pushToast({ tone: "info", title: "No workspace open", message: "Open a project first to refresh its status." }); }} disabled={!current}>
              Refresh current
            </Button>
            <Button variant="primary" icon={FolderOpen} onClick={() => void onBrowse()}>Open folder</Button>
          </>
        }
      />

      <div className="projects-toolbar">
        <div className="search-box">
          <Search size={15} aria-hidden />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search projects by name or path…" aria-label="Search projects" spellCheck={false} />
          {query && <IconButton icon={X} label="Clear search" onClick={() => setQuery("")} />}
        </div>
        <button type="button" className="link-btn" onClick={() => setManualOpen((value) => !value)}>
          {manualOpen ? "Hide path entry" : "Enter a path instead"}
        </button>
      </div>

      {manualOpen && (
        <div className="manual-path glass">
          <label htmlFor="axion-manual-path">Workspace folder path</label>
          <div className="manual-path-row">
            <input
              id="axion-manual-path"
              className="input mono"
              value={pathDraft}
              onChange={(event) => setPathDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") void openManual(); }}
              placeholder="C:\\Projects\\my-app"
              spellCheck={false}
            />
            <Button variant="primary" onClick={() => void openManual()} disabled={!pathDraft.trim() || Boolean(openingPath)}>Open workspace</Button>
          </div>
          <p className="field-hint">The path is validated and inspected by the .NET host. AXION asks Core for Git status and agent capabilities before opening it.</p>
        </div>
      )}

      {current && (
        <section className="current-workspace glass">
          <div className="current-workspace-icon"><FolderGit2 size={22} aria-hidden /></div>
          <div className="current-workspace-copy">
            <div className="current-workspace-title">
              <strong>{current.name}</strong>
              <Badge tone="accent">Open now</Badge>
              {git?.isDirty ? <Badge tone="warning">{git.changes.length} changed</Badge> : git?.isRepository ? <Badge tone="success">Clean</Badge> : <Badge tone="neutral">No Git</Badge>}
            </div>
            <span className="mono path-line" title={current.path}>{current.path}</span>
            <div className="current-workspace-meta">
              {current.capabilities?.currentBranch && <span><GitBranch size={12} aria-hidden />{current.capabilities.currentBranch}</span>}
              <span>Approval mode: {current.config.mode}</span>
              <span>Turn {current.session.exists ? current.session.turn : "—"}</span>
              <span>Backups: {current.backups.count}</span>
            </div>
          </div>
          <div className="current-workspace-actions">
            <Button size="sm" variant="secondary" icon={GitBranch} onClick={onOpenChanges}>Changes</Button>
            <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => void onRefresh()} disabled={loading}>Refresh</Button>
          </div>
        </section>
      )}

      <div className="projects-list-head">
        <h3>Recent projects <span className="count-pill">{projects.length}</span></h3>
        {loading && <span className="loading-inline"><Spinner label="Inspecting workspace" /> Inspecting workspace…</span>}
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={FolderGit2}
          title="No recent projects"
          message="Open a project folder to add it here. AXION stores only its name, path and last-opened time on this computer."
          action={<Button variant="primary" icon={FolderOpen} onClick={() => void onBrowse()}>Open folder</Button>}
        />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Search} title="No matching projects" message={`Nothing matches “${query}”. Try a different name or clear the search.`} action={<Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button>} />
      ) : (
        <ul className="project-list">
          {filtered.map((project) => {
            const isCurrent = current?.path.toLowerCase() === project.path.toLowerCase();
            const isOpening = openingPath?.toLowerCase() === project.path.toLowerCase();
            return (
              <li key={project.id} className={cx("project-row glass-subtle", isCurrent && "current")}>
                <div className="project-icon"><FolderGit2 size={19} aria-hidden /></div>
                <div className="project-copy">
                  <div className="project-title">
                    <strong>{project.name}</strong>
                    {isCurrent && <Badge tone="accent">Open</Badge>}
                  </div>
                  <span className="project-path mono" title={project.path}>{project.path}</span>
                  <div className="project-meta">
                    <span><Clock3 size={12} aria-hidden />Opened {relativeTime(project.lastOpenedAt)}</span>
                    <span className="project-parent" title={dirname(project.path)}>{dirname(project.path)}</span>
                    {isCurrent && git && (
                      <span><GitBranch size={12} aria-hidden />{git.branch || "—"}{git.isDirty ? ` · ${git.changes.length} changed` : " · clean"}</span>
                    )}
                  </div>
                </div>
                <div className="project-actions">
                  <Button
                    variant={isCurrent ? "secondary" : "primary"}
                    size="sm"
                    icon={isOpening ? undefined : FolderOpen}
                    disabled={Boolean(openingPath)}
                    onClick={() => void onSelect(project.id)}
                  >
                    {isOpening ? "Opening…" : isCurrent ? "Reopen" : "Open"}
                  </Button>
                  <IconButton icon={Trash2} label="Remove from recent projects" tone="danger" onClick={() => onRemove(project.id)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="page-footnote">Removing a project only removes it from this list. The folder on disk is never deleted by AXION.</p>
    </div>
  );
}
