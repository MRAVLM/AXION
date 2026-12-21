import { Maximize2, Minus, PanelLeft, PanelRight, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isDemo, isTauriRuntime } from "../bridge";
import { useI18n } from "../i18n";
import type { AgentStatus, WorkspaceInfo } from "../types";
import { AgentStatusBadge } from "./StatusBadge";
import { Badge, IconButton, Kbd } from "./ui";

interface TitleBarProps {
  workspace: WorkspaceInfo | null;
  pageLabel: string;
  agentStatus: AgentStatus;
  sidebarVisible: boolean;
  inspectorVisible: boolean;
  canToggleSidebar: boolean;
  canToggleInspector: boolean;
  zenMode: boolean;
  focusMode: boolean;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onExitZen: () => void;
  onExitFocus: () => void;
}

/// Window chrome only. The brand lockup lives once in the sidebar; this bar never repeats
/// a plain-text wordmark.
export function TitleBar({
  workspace,
  pageLabel,
  agentStatus,
  sidebarVisible,
  inspectorVisible,
  canToggleSidebar,
  canToggleInspector,
  zenMode,
  focusMode,
  onToggleSidebar,
  onToggleInspector,
  onExitZen,
  onExitFocus,
}: TitleBarProps) {
  const { t } = useI18n();
  const windowAction = async (action: "minimize" | "toggleMaximize" | "close") => {
    if (!isTauriRuntime) return;
    try {
      const win = getCurrentWindow();
      if (action === "minimize") await win.minimize();
      else if (action === "toggleMaximize") await win.toggleMaximize();
      else await win.close();
    } catch {
      // The window controls are unavailable only if the webview lost its window.
    }
  };

  return (
    <header className={`titlebar${zenMode ? " zen" : ""}`} data-tauri-drag-region onDoubleClick={() => void windowAction("toggleMaximize")}>
      <div className="titlebar-left" data-tauri-drag-region>
        {!zenMode && canToggleSidebar && (
          <IconButton icon={PanelLeft} label={sidebarVisible ? t("shell.collapse") : t("shell.expand")} onClick={onToggleSidebar} active={sidebarVisible} />
        )}
        {isDemo() && <Badge tone="warning" title={t("shell.demoNote")}>{t("shell.demo")}</Badge>}
      </div>

      <div className="titlebar-center" data-tauri-drag-region>
        {zenMode ? (
          <span className="titlebar-context" data-tauri-drag-region>Zen</span>
        ) : (
          <span className="titlebar-context" data-tauri-drag-region title={workspace?.path}>
            {workspace ? (
              <>
                <span className="titlebar-workspace">{workspace.name}</span>
                <span className="titlebar-sep">/</span>
              </>
            ) : null}
            <span>{pageLabel}</span>
            {workspace?.capabilities?.currentBranch && (
              <>
                <span className="titlebar-sep">·</span>
                <span className="titlebar-branch">{workspace.capabilities.currentBranch}</span>
              </>
            )}
          </span>
        )}
      </div>

      <div className="titlebar-right">
        {!zenMode && (
          <span className="titlebar-status" title="Agent state">
            <AgentStatusBadge status={agentStatus} compact />
          </span>
        )}
        {focusMode && !zenMode && (
          <button type="button" className="mode-chip" onClick={onExitFocus}>
            Focus <Kbd>Ctrl+Shift+F</Kbd>
          </button>
        )}
        {zenMode && (
          <button type="button" className="mode-chip accent" onClick={onExitZen}>
            Exit Zen <Kbd>Esc</Kbd>
          </button>
        )}
        {!zenMode && canToggleInspector && (
          <IconButton icon={PanelRight} label={t("shell.inspector")} onClick={onToggleInspector} active={inspectorVisible} />
        )}
        {isTauriRuntime && !isDemo() && (
          <div className="window-controls">
            <button type="button" className="window-btn" aria-label="Minimize window" title="Minimize" onClick={() => void windowAction("minimize")}>
              <Minus size={14} aria-hidden />
            </button>
            <button type="button" className="window-btn" aria-label="Maximize or restore window" title="Maximize" onClick={() => void windowAction("toggleMaximize")}>
              <Maximize2 size={12} aria-hidden />
            </button>
            <button type="button" className="window-btn close" aria-label="Close window" title="Close" onClick={() => void windowAction("close")}>
              <X size={15} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
