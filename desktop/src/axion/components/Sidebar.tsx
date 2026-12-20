import {
  Activity,
  ChevronsLeft,
  ChevronsRight,
  Command,
  FolderGit2,
  GitCompareArrows,
  Globe,
  History,
  Info,
  MessagesSquare,
  Settings2,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import type { AgentStatus, PageId, WorkspaceInfo } from "../types";
import { AxionLogo } from "./Brand";
import { AgentStatusBadge } from "./StatusBadge";
import { Kbd, cx } from "./ui";

interface NavItem {
  id: PageId;
  label: string;
  icon: LucideIcon;
  group: "work" | "system";
}

export const NAV_ITEMS: NavItem[] = [
  { id: "agent", label: "Agent", icon: MessagesSquare, group: "work" },
  { id: "projects", label: "Projects", icon: FolderGit2, group: "work" },
  { id: "changes", label: "Changes", icon: GitCompareArrows, group: "work" },
  { id: "activity", label: "Activity", icon: Activity, group: "work" },
  { id: "history", label: "History", icon: History, group: "work" },
  { id: "browser", label: "Browser", icon: Globe, group: "system" },
  { id: "doctor", label: "Doctor", icon: Stethoscope, group: "system" },
  { id: "settings", label: "Settings", icon: Settings2, group: "system" },
  { id: "about", label: "About", icon: Info, group: "system" },
];

interface SidebarProps {
  page: PageId;
  onNavigate: (page: PageId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  workspace: WorkspaceInfo | null;
  agentStatus: AgentStatus;
  hostConnected: boolean;
  changedCount: number;
  historyCount: number;
  onOpenPalette: () => void;
}

export function Sidebar({ page, onNavigate, collapsed, onToggleCollapse, workspace, agentStatus, hostConnected, changedCount, historyCount, onOpenPalette }: SidebarProps) {
  const renderGroup = (group: "work" | "system", label: string) => (
    <div className="nav-group">
      {!collapsed && <div className="nav-group-label">{label}</div>}
      <nav aria-label={label}>
        {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          const badge = item.id === "changes" ? changedCount : item.id === "history" ? historyCount : 0;
          return (
            <button
              key={item.id}
              type="button"
              className={cx("nav-item", active && "active")}
              aria-current={active ? "page" : undefined}
              aria-label={item.label}
              title={collapsed ? item.label : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <span className="nav-indicator" aria-hidden />
              <span className="nav-icon"><Icon size={17} strokeWidth={1.85} aria-hidden /></span>
              {!collapsed && <span className="nav-label">{item.label}</span>}
              {!collapsed && item.id === "agent" && agentStatus !== "idle" && <AgentStatusBadge status={agentStatus} compact />}
              {!collapsed && badge > 0 && <span className="nav-count">{badge > 99 ? "99+" : badge}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );

  return (
    <aside className={cx("sidebar", collapsed && "collapsed")} aria-label="Primary navigation">
      <div className="sidebar-head">
        <div className="sidebar-brand">
          {collapsed ? (
            <AxionLogo height={30} className="brand-logo-compact" />
          ) : (
            <span className="sidebar-brand-copy">
              <AxionLogo height={62} />
              <small>ENGINEERED FOR INTELLIGENCE</small>
            </span>
          )}
        </div>
        <button type="button" className="sidebar-collapse" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={onToggleCollapse}>
          {collapsed ? <ChevronsRight size={15} aria-hidden /> : <ChevronsLeft size={15} aria-hidden />}
        </button>
      </div>

      {!collapsed && (
        <div className="sidebar-workspace" title={workspace?.path ?? "No workspace open"}>
          <div className="sidebar-workspace-top">
            <span className={cx("workspace-dot", workspace && "on")} aria-hidden />
            <strong>{workspace ? workspace.name : "No workspace"}</strong>
          </div>
          <span className="sidebar-workspace-sub">
            {workspace ? workspace.capabilities?.currentBranch || (workspace.capabilities?.noGitMode ? "No Git mode" : "Not a Git repository") : "Open a project to begin"}
          </span>
        </div>
      )}

      <div className="sidebar-nav">
        {renderGroup("work", "Workspace")}
        {renderGroup("system", "System")}
      </div>

      <div className="sidebar-foot">
        <button type="button" className="palette-trigger" onClick={onOpenPalette} title="Open Command Center (Ctrl+K)" aria-label="Open Command Center">
          <Command size={15} aria-hidden />
          {!collapsed && (
            <>
              <span className="palette-trigger-label">Command Center</span>
              <span className="palette-trigger-kbd"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
            </>
          )}
        </button>
        {!collapsed && (
          <div className="sidebar-host">
            <span className={cx("host-dot", hostConnected ? "on" : "off")} aria-hidden />
            <span>{hostConnected ? "Runtime connected" : "Runtime offline"}</span>
          </div>
        )}
      </div>
    </aside>
  );
}
