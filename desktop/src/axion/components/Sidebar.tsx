import { useState } from "react";
import {
  ChevronsLeft,
  ChevronsRight,
  Command,
  FolderGit2,
  FolderOpen,
  GitCompareArrows,
  Globe,
  History,
  Info,
  MessagesSquare,
  PencilLine,
  Plus,
  Settings2,
  Smartphone,
  Stethoscope,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "../i18n";
import { relativeTime, truncate } from "../text";
import type { AgentStatus, PageId, Project, SessionRecord, WorkspaceInfo } from "../types";
import { AxionLogo, AxionMark } from "./Brand";
import { AgentStatusBadge } from "./StatusBadge";
import { Kbd, cx } from "./ui";

interface NavItem {
  id: PageId;
  labelKey: string;
  icon: LucideIcon;
  group: "work" | "system";
}

export const NAV_ITEMS: NavItem[] = [
  { id: "agent", labelKey: "nav.agent", icon: MessagesSquare, group: "work" },
  { id: "projects", labelKey: "nav.projects", icon: FolderGit2, group: "work" },
  { id: "changes", labelKey: "nav.changes", icon: GitCompareArrows, group: "work" },
  { id: "history", labelKey: "nav.history", icon: History, group: "work" },
  { id: "browser", labelKey: "nav.browser", icon: Globe, group: "system" },
  { id: "remote", labelKey: "nav.remote", icon: Smartphone, group: "system" },
  { id: "doctor", labelKey: "nav.doctor", icon: Stethoscope, group: "system" },
  { id: "settings", labelKey: "nav.settings", icon: Settings2, group: "system" },
  { id: "about", labelKey: "nav.about", icon: Info, group: "system" },
];

interface SidebarProps {
  page: PageId;
  onNavigate: (page: PageId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  workspace: WorkspaceInfo | null;
  projects: Project[];
  onSelectProject: (id: string) => void;
  onBrowse: () => void;
  onOpenProjects: () => void;
  agentStatus: AgentStatus;
  hostConnected: boolean;
  changedCount: number;
  historyCount: number;
  onOpenPalette: () => void;
  sessions: SessionRecord[];
  activeSessionId: string | null;
  running: boolean;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onRenameSession: (id: string, title: string) => void;
  onDeleteSession: (id: string) => void;
}

export function Sidebar({
  page,
  onNavigate,
  collapsed,
  onToggleCollapse,
  workspace,
  projects,
  onSelectProject,
  onBrowse,
  onOpenProjects,
  agentStatus,
  hostConnected,
  changedCount,
  historyCount,
  onOpenPalette,
  sessions,
  activeSessionId,
  running,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onDeleteSession,
}: SidebarProps) {
  const { t } = useI18n();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const commitRename = (id: string, currentTitle: string) => {
    const title = renameDraft.trim();
    if (title && title !== currentTitle) onRenameSession(id, title);
    setRenamingId(null);
    setRenameDraft("");
  };

  const renderGroup = (group: "work" | "system", labelKey: string) => (
    <div className="nav-group">
      {!collapsed && <div className="nav-group-label">{t(labelKey)}</div>}
      <nav aria-label={t(labelKey)}>
        {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          const badge = item.id === "changes" ? changedCount : item.id === "history" ? historyCount : 0;
          const label = t(item.labelKey);
          return (
            <button
              key={item.id}
              type="button"
              className={cx("nav-item", active && "active")}
              aria-current={active ? "page" : undefined}
              aria-label={label}
              title={collapsed ? label : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <span className="nav-indicator" aria-hidden />
              <span className="nav-icon"><Icon size={17} strokeWidth={1.85} aria-hidden /></span>
              {!collapsed && <span className="nav-label">{label}</span>}
              {!collapsed && item.id === "agent" && agentStatus !== "idle" && <AgentStatusBadge status={agentStatus} compact />}
              {!collapsed && badge > 0 && <span className="nav-count">{badge > 99 ? "99+" : badge}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );

  const currentProjectId = workspace ? projects.find((project) => project.path.toLowerCase() === workspace.path.toLowerCase())?.id ?? "" : "";

  return (
    <aside className={cx("sidebar", collapsed && "collapsed")} aria-label="Primary navigation">
      <div className="sidebar-head">
        <div className="sidebar-brand">
          {collapsed ? (
            <AxionMark height={28} className="brand-logo-compact" />
          ) : (
            <span className="sidebar-brand-copy">
              <AxionLogo height={68} />
            </span>
          )}
        </div>
        <button type="button" className="sidebar-collapse" aria-label={collapsed ? t("shell.expand") : t("shell.collapse")} title={collapsed ? t("shell.expand") : t("shell.collapse")} onClick={onToggleCollapse}>
          {collapsed ? <ChevronsRight size={15} aria-hidden /> : <ChevronsLeft size={15} aria-hidden />}
        </button>
      </div>

      {!collapsed && (
        <div className="sidebar-workspace">
          <div className="sidebar-workspace-top">
            <span className={cx("workspace-dot", workspace && "on")} aria-hidden />
            <select
              className="project-select"
              value={currentProjectId}
              aria-label={t("projects.switch")}
              onChange={(event) => { if (event.target.value) onSelectProject(event.target.value); }}
            >
              {!workspace && <option value="">{t("projects.noWorkspace")}</option>}
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
            <button type="button" className="mini-icon-btn" onClick={onBrowse} title={t("projects.openFolder")} aria-label={t("projects.openFolder")}>
              <FolderOpen size={13} aria-hidden />
            </button>
            <button type="button" className="mini-icon-btn" onClick={onOpenProjects} title={t("projects.manage")} aria-label={t("projects.manage")}>
              <FolderGit2 size={13} aria-hidden />
            </button>
          </div>
          <span className="sidebar-workspace-sub">
            {workspace ? workspace.capabilities?.currentBranch || (workspace.capabilities?.noGitMode ? "No Git" : "Git —") : t("projects.openFolder")}
          </span>
        </div>
      )}

      {!collapsed && (
        <div className="session-panel">
          <div className="session-panel-head">
            <span>{t("sessions.title")}</span>
            <button type="button" className="session-new-btn" onClick={onNewSession} disabled={running} title={running ? t("sessions.runningBlocked") : t("sessions.new")}>
              <Plus size={13} aria-hidden /><span>{t("sessions.new")}</span>
            </button>
          </div>
          {sessions.length === 0 ? (
            <p className="session-empty">{t("sessions.empty")}</p>
          ) : (
            <ul className="session-list">
              {sessions.slice(0, 12).map((session) => {
                const active = session.id === activeSessionId;
                const renaming = renamingId === session.id;
                return (
                  <li key={session.id} className={cx("session-row", active && "active")}>
                    {renaming ? (
                      <div className="session-rename">
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(event) => setRenameDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") { event.preventDefault(); commitRename(session.id, session.title); }
                            if (event.key === "Escape") { setRenamingId(null); setRenameDraft(""); }
                          }}
                          onBlur={() => commitRename(session.id, session.title)}
                          aria-label={t("sessions.rename")}
                        />
                      </div>
                    ) : (
                      <button type="button" className="session-open" onClick={() => onSelectSession(session.id)} disabled={running && !active} title={t("sessions.open")}>
                        <span className={cx("session-dot", `state-${session.status}`)} aria-hidden />
                        <span className="session-copy">
                          <strong>{truncate(session.title || t("sessions.untitled"), 30)}</strong>
                          <small>{relativeTime(session.updatedAt)}</small>
                        </span>
                      </button>
                    )}
                    {!renaming && (
                      <span className="session-actions">
                        <button
                          type="button"
                          className="mini-icon-btn"
                          title={t("sessions.rename")}
                          aria-label={t("sessions.rename")}
                          onClick={() => { setRenamingId(session.id); setRenameDraft(session.title); }}
                        >
                          <PencilLine size={12} aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="mini-icon-btn danger"
                          title={t("sessions.delete")}
                          aria-label={t("sessions.delete")}
                          disabled={running && active}
                          onClick={() => onDeleteSession(session.id)}
                        >
                          <Trash2 size={12} aria-hidden />
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {collapsed && (
        <div className="sidebar-collapsed-actions">
          <button type="button" className="nav-item" onClick={onNewSession} disabled={running} title={t("sessions.new")} aria-label={t("sessions.new")}>
            <span className="nav-icon"><Plus size={17} aria-hidden /></span>
          </button>
          <button type="button" className="nav-item" onClick={onOpenProjects} title={t("nav.projects")} aria-label={t("nav.projects")}>
            <span className="nav-icon"><FolderGit2 size={17} aria-hidden /></span>
          </button>
        </div>
      )}

      <div className="sidebar-nav">
        {renderGroup("work", "group.workspace")}
        {renderGroup("system", "group.system")}
      </div>

      <div className="sidebar-foot">
        <button type="button" className="palette-trigger" onClick={onOpenPalette} title={t("shell.commandCenter")} aria-label={t("shell.commandCenter")}>
          <Command size={15} aria-hidden />
          {!collapsed && (
            <>
              <span className="palette-trigger-label">{t("shell.commandCenter")}</span>
              <span className="palette-trigger-kbd"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
            </>
          )}
        </button>
        {!collapsed && (
          <div className="sidebar-host">
            <span className={cx("host-dot", hostConnected ? "on" : "off")} aria-hidden />
            <span>{hostConnected ? t("shell.runtimeOn") : t("shell.runtimeOff")}</span>
          </div>
        )}
      </div>
    </aside>
  );
}
