import { GitBranch, Wifi, WifiOff } from "lucide-react";
import { ACCENTS } from "../theme";
import type { AccentId, AgentStatus, GitStatusInfo, HostStatus, WorkspaceInfo } from "../types";
import { AgentStatusBadge } from "./StatusBadge";
import { Kbd } from "./ui";

interface StatusBarProps {
  host: HostStatus | null;
  workspace: WorkspaceInfo | null;
  git: GitStatusInfo | null;
  agentStatus: AgentStatus;
  accent: AccentId;
  onOpenPalette: () => void;
  onOpenDoctor: () => void;
}

export function StatusBar({ host, workspace, git, agentStatus, accent, onOpenPalette, onOpenDoctor }: StatusBarProps) {
  const connected = Boolean(host?.running);
  return (
    <footer className="statusbar" aria-label="Status bar">
      <div className="statusbar-left">
        <button type="button" className={`status-item status-host${connected ? " on" : " off"}`} onClick={onOpenDoctor} title={host?.error ?? (connected ? "Runtime host is connected" : "Runtime host is offline")}>
          {connected ? <Wifi size={12} aria-hidden /> : <WifiOff size={12} aria-hidden />}
          <span>{connected ? "Connected" : "Offline"}</span>
        </button>
        <span className="status-divider" aria-hidden />
        <span className="status-item" title={workspace?.path}>
          <span className="status-label">Workspace</span>
          <strong>{workspace ? workspace.name : "None"}</strong>
        </span>
        <span className="status-divider" aria-hidden />
        <span className="status-item" title={git?.isRepository ? "Current Git branch" : "No Git repository"}>
          <GitBranch size={12} aria-hidden />
          <strong>{git?.branch || workspace?.capabilities?.currentBranch || "—"}</strong>
          {git?.isDirty && <span className="status-dirty" title="Uncommitted changes">● {git.changes.length} changed</span>}
        </span>
      </div>
      <div className="statusbar-right">
        <span className="status-accent" title={`Ambient accent: ${ACCENTS[accent].label}`}>
          <span className="status-accent-dot" aria-hidden />
          {ACCENTS[accent].label}
        </span>
        <span className="status-divider" aria-hidden />
        <AgentStatusBadge status={agentStatus} />
        <span className="status-divider" aria-hidden />
        <button type="button" className="status-item status-palette" onClick={onOpenPalette} title="Open Command Center">
          <Kbd>Ctrl</Kbd><Kbd>K</Kbd>
        </button>
      </div>
    </footer>
  );
}
