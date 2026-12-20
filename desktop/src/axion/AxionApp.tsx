import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  CircleStop,
  FolderGit2,
  FolderOpen,
  Focus,
  Gauge,
  GitCompareArrows,
  Globe,
  History as HistoryIcon,
  Info,
  MessagesSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Scan,
  Settings2,
  Sparkles,
  Stethoscope,
  Wrench,
} from "lucide-react";
import { call, isDemo, normalizeBridgeError } from "./bridge";
import type { LucideIcon } from "lucide-react";
import { ActivityList } from "./components/ActivityList";
import { DEMO_WORKSPACE } from "./mockBridge";
import { useSettings } from "./useSettings";
import { useHost } from "./useHost";
import { useWorkspace, type WorkspaceController } from "./useWorkspace";
import { isRunningStatus, useSessions, type SessionsController } from "./useSessions";
import { accentForSettings, applyAccentToRoot, STATUS_LABEL } from "./theme";
import { truncate } from "./text";
import type { AgentStatus, PageId, PendingChange, SessionRecord, Toast, UndoResult, WorkspaceInfo } from "./types";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { Inspector } from "./components/Inspector";
import { StatusBar } from "./components/StatusBar";
import { CommandPalette, type CommandItem } from "./components/CommandPalette";
import { ApprovalModal } from "./components/ApprovalModal";
import { ToastHost } from "./components/ToastHost";
import { ConfirmDialog } from "./components/Modal";
import { cx } from "./components/ui";
import { AgentPage } from "./pages/AgentPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { ChangesPage } from "./pages/ChangesPage";
import { HistoryPage } from "./pages/HistoryPage";
import { BrowserPage } from "./pages/BrowserPage";
import { DoctorPage } from "./pages/DoctorPage";
import { SettingsPage } from "./pages/SettingsPage";
import { AboutPage } from "./pages/AboutPage";

const PAGE_LABELS: Record<PageId, string> = {
  agent: "Agent",
  activity: "Activity",
  projects: "Projects",
  changes: "Changes",
  history: "History",
  browser: "Browser",
  doctor: "Doctor",
  settings: "Settings",
  about: "About",
};

interface ConfirmState {
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  tone?: "danger" | "accent";
  action: () => Promise<void> | void;
}

function useCompactViewport(): boolean {
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && window.innerWidth < 1120);
  useEffect(() => {
    const onResize = () => setCompact(window.innerWidth < 1120);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return compact;
}

export function AxionApp() {
  const { settings, update: updateSettings, reset: resetSettings } = useSettings();
  const host = useHost();
  const compact = useCompactViewport();

  const [page, setPage] = useState<PageId>("agent");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PendingChange | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const toastCounter = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<Toast, "id">) => {
    const id = `t-${++toastCounter.current}`;
    setToasts((previous) => [...previous.slice(-3), { ...toast, id }]);
  }, []);

  const workspaceRef = useRef<WorkspaceController | null>(null);
  const sessionsRef = useRef<SessionsController | null>(null);
  const stateRef = useRef({ page, paletteOpen, focusMode, zenMode, uiRequestCount: 0, settings });

  const onWorkspaceOpened = useCallback(
    (path: string) => {
      updateSettings({ defaultWorkspace: path });
      setSelectedFile(null);
      setPreview(null);
      const currentSession = sessionsRef.current?.active;
      if (currentSession && currentSession.workspacePath.toLowerCase() !== path.toLowerCase() && !isRunningStatus(currentSession.status)) {
        sessionsRef.current?.newSession();
      }
    },
    [updateSettings],
  );

  const workspace = useWorkspace({ onOpened: onWorkspaceOpened, pushToast });
  workspaceRef.current = workspace;

  const onFinalized = useCallback(
    (session: SessionRecord) => {
      if (session.status === "completed") {
        pushToast({ tone: "success", title: "Turn completed", message: session.result?.summary ? truncate(session.result.summary, 120) : "KeylessAgent Core finished the request." });
      } else if (session.status === "stopped") {
        pushToast({ tone: "info", title: "Turn stopped", message: "KeylessAgent Core cancelled the turn." });
      }
      setPreview(null);
      void workspaceRef.current?.refreshCurrent(true);
      void workspaceRef.current?.refreshGit();
    },
    [pushToast],
  );

  const sessions = useSessions({ pushToast, onFinalized });
  sessionsRef.current = sessions;
  stateRef.current = { page, paletteOpen, focusMode, zenMode, uiRequestCount: sessions.uiRequests.length, settings };

  const toggleFocus = useCallback(() => {
    const next = !stateRef.current.focusMode;
    setFocusMode(next);
    if (next) {
      setZenMode(false);
      setPage("agent");
      setPaletteOpen(false);
    }
  }, []);

  const toggleZen = useCallback(() => {
    const next = !stateRef.current.zenMode;
    setZenMode(next);
    if (next) {
      setFocusMode(false);
      setPage("agent");
      setPaletteOpen(false);
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    updateSettings({ sidebarCollapsed: !stateRef.current.settings.sidebarCollapsed });
  }, [updateSettings]);

  const toggleInspector = useCallback(() => {
    updateSettings({ inspectorCollapsed: !stateRef.current.settings.inspectorCollapsed });
  }, [updateSettings]);

  const openChanges = useCallback((path?: string) => {
    setSelectedFile(path ?? null);
    setPage("changes");
  }, []);

  const openFileInChanges = useCallback((path: string) => {
    setSelectedFile(path);
    setPage("changes");
  }, []);

  const openProjects = useCallback(() => setPage("projects"), []);
  const openDoctor = useCallback(() => setPage("doctor"), []);
  const openSettings = useCallback(() => setPage("settings"), []);
  const openAbout = useCallback(() => setPage("about"), []);
  const openBrowser = useCallback(() => setPage("browser"), []);
  const browseWorkspace = useCallback(() => {
    void workspaceRef.current?.browseWorkspace();
  }, []);

  const requestUndo = useCallback(() => {
    const current = workspaceRef.current?.current;
    if (!current) return;
    setConfirm({
      title: "Restore the latest backup?",
      message: `AXION will ask KeylessAgent Core to restore files changed in the latest agent turn in ${current.name}. Later edits to those files by you or another tool are overwritten.`,
      detail: `Workspace: ${current.path}\nLatest backup: ${current.backups.latest ?? "none"}\nBackups available: ${current.backups.count}\n\nCore enforces its own protected-branch and workspace checks before restoring.`,
      confirmLabel: "Restore backup",
      tone: "danger",
      action: async () => {
        try {
          const result = await call<UndoResult>("changes.undo_latest", { path: current.path, confirm: true });
          pushToast({ tone: "success", title: "Backup restored", message: `${result.count} file${result.count === 1 ? "" : "s"} restored: ${result.restored.join(", ")}` });
        } catch (caught) {
          pushToast({ tone: "error", title: "Restore failed", message: normalizeBridgeError(caught).message });
        } finally {
          await workspaceRef.current?.refreshCurrent(true);
        }
      },
    });
  }, [pushToast]);

  const requestReset = useCallback(() => {
    setConfirm({
      title: "Reset UI preferences?",
      message: "Language, theme, motion, density, font size, startup, composer defaults and layout preferences go back to their defaults.",
      detail: "Not changed: workspace keyless.json, recent projects, recorded session history, backups and any files on disk.",
      confirmLabel: "Reset preferences",
      tone: "danger",
      action: () => {
        resetSettings();
        pushToast({ tone: "success", title: "UI preferences reset", message: "Appearance and layout are back to AXION defaults." });
      },
    });
  }, [pushToast, resetSettings]);

  const requestDeleteHistory = useCallback(
    (id: string) => {
      const target = sessionsRef.current?.history.find((session) => session.id === id);
      setConfirm({
        title: "Delete this recorded session?",
        message: "The conversation, real activity and receipt data for this session are removed from AXION's local history.",
        detail: `Session: ${target?.title ?? id}`,
        confirmLabel: "Delete session",
        tone: "danger",
        action: () => {
          sessionsRef.current?.deleteHistory(id);
          setSelectedHistoryId((current): string | null => (current === id ? null : current));
          pushToast({ tone: "info", title: "Recorded session deleted" });
        },
      });
    },
    [pushToast],
  );

  const requestClearHistory = useCallback(() => {
    const count = sessionsRef.current?.history.length ?? 0;
    setConfirm({
      title: "Clear all recorded history?",
      message: `All ${count} recorded session${count === 1 ? "" : "s"} are removed from AXION's local storage. The active conversation stays open until you start a new session.`,
      detail: "Workspace files, agent branches, commits, backups and keyless.json are not touched.",
      confirmLabel: "Clear history",
      tone: "danger",
      action: () => {
        sessionsRef.current?.clearHistory();
        setSelectedHistoryId(null);
        pushToast({ tone: "info", title: "History cleared" });
      },
    });
  }, [pushToast]);

  const runConfirm = useCallback(async () => {
    if (!confirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirm.action();
    } catch (caught) {
      pushToast({ tone: "error", title: "Action failed", message: normalizeBridgeError(caught).message });
    } finally {
      setConfirmBusy(false);
      setConfirm(null);
    }
  }, [confirm, confirmBusy, pushToast]);

  // Startup: open the last workspace (or the demo workspace in browser preview).
  const startupDone = useRef(false);
  useEffect(() => {
    if (startupDone.current) return;
    if (isDemo()) {
      startupDone.current = true;
      void workspace.openWorkspace(DEMO_WORKSPACE, { remember: true, silent: true });
      return;
    }
    if (host.loading) return;
    startupDone.current = true;
    if (settings.startup === "last" && settings.defaultWorkspace) {
      void workspace.openWorkspace(settings.defaultWorkspace, { remember: false, silent: true });
    } else if (settings.startup === "projects") {
      setPage("projects");
    }
  }, [host.loading, settings.startup, settings.defaultWorkspace, workspace.openWorkspace]);

  // Document-level settings: direction for Persian UI, title, font contract.
  useEffect(() => {
    const root = document.documentElement;
    root.dir = settings.language === "fa" ? "rtl" : "ltr";
  }, [settings.language]);

  useEffect(() => {
    document.title = workspace.current ? `AXION — ${workspace.current.name}` : "AXION";
  }, [workspace.current]);

  const running = sessions.active ? isRunningStatus(sessions.active.status) : false;

  const agentStatus: AgentStatus = useMemo(() => {
    const hostDown = Boolean(host.status && !host.status.running && !host.loading);
    if (sessions.active) {
      if (hostDown && isRunningStatus(sessions.active.status)) return "failed";
      return sessions.active.status;
    }
    if (hostDown) return "failed";
    return "idle";
  }, [host.loading, host.status, sessions.active]);

  const accent = useMemo(() => accentForSettings(settings, agentStatus), [settings, agentStatus]);

  // The Ambient Theme Engine writes CSS variables on the root so accent changes never re-render pages.
  useEffect(() => {
    applyAccentToRoot(accent, agentStatus);
  }, [accent, agentStatus]);

  // Clear a preview modal when its preview is no longer part of the active session.
  useEffect(() => {
    if (!preview) return;
    const stillPresent = sessions.active?.previews.some((item) => item.path === preview.path) ?? false;
    if (!stillPresent) setPreview(null);
  }, [preview, sessions.active?.previews]);

  // Global keyboard shortcuts. Ctrl+K, Ctrl+Shift+F (Focus), Ctrl+Shift+Z (Zen), Esc exits Zen.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable));
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const state = stateRef.current;

      if (mod && !event.shiftKey && !event.altKey && key === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (mod && event.shiftKey && !event.altKey && key === "f" && !typing) {
        event.preventDefault();
        toggleFocus();
        return;
      }
      if (mod && event.shiftKey && !event.altKey && key === "z" && !typing) {
        event.preventDefault();
        toggleZen();
        return;
      }
      if (event.key === "Escape" && state.zenMode && !state.paletteOpen && state.uiRequestCount === 0 && !typing && !document.querySelector(".modal-backdrop")) {
        setZenMode(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFocus, toggleZen]);

  const agentRunning = running;
  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [];
    const nav: Array<[PageId, string, LucideIcon]> = [
      ["agent", "Agent", MessagesSquare],
      ["projects", "Projects", FolderGit2],
      ["changes", "Changes", GitCompareArrows],
      ["activity", "Activity", Activity],
      ["history", "History", HistoryIcon],
      ["browser", "Browser", Globe],
      ["doctor", "Doctor", Stethoscope],
      ["settings", "Settings", Settings2],
      ["about", "About", Info],
    ];
    for (const [id, label, icon] of nav) {
      items.push({ id: `nav-${id}`, group: "Navigate", title: `Go to ${label}`, subtitle: `Open the ${label} page`, icon, keywords: `page ${id}`, run: () => setPage(id) });
    }
    items.push(
      { id: "act-new", group: "Actions", title: "New session", subtitle: "Clear the composer and start a fresh conversation", icon: Plus, run: () => sessionsRef.current?.newSession() },
      { id: "act-changes", group: "Actions", title: "Review changes", subtitle: "Open the read-only Git diff viewer", icon: GitCompareArrows, run: () => openChanges() },
      { id: "act-refresh", group: "Actions", title: "Refresh workspace", subtitle: "Re-inspect Git, tools, backups and config", icon: RefreshCw, run: () => { if (workspaceRef.current?.current) void workspaceRef.current.refreshCurrent(false); else pushToast({ tone: "info", title: "No workspace open" }); } },
    );
    if (agentRunning) {
      items.push({ id: "act-stop", group: "Actions", title: "Stop agent", subtitle: "Ask KeylessAgent Core to cancel the running turn", icon: CircleStop, run: () => void sessionsRef.current?.stopTurn() });
    }
    if ((workspace.current?.backups.count ?? 0) > 0) {
      items.push({ id: "act-undo", group: "Actions", title: "Restore latest backup…", subtitle: "Destructive — asks for confirmation first", icon: RotateCcw, keywords: "undo restore checkpoint", run: requestUndo });
    }
    items.push(
      { id: "act-focus", group: "Actions", title: stateRef.current.focusMode ? "Exit Focus Mode" : "Enter Focus Mode", subtitle: "Hide side panels and keep the Agent Workspace", icon: Focus, shortcut: "Ctrl+Shift+F", run: toggleFocus },
      { id: "act-zen", group: "Actions", title: stateRef.current.zenMode ? "Exit Zen Mode" : "Enter Zen Mode", subtitle: "Conversation, composer and minimal controls only", icon: Scan, shortcut: "Ctrl+Shift+Z", run: toggleZen },
      { id: "act-perf", group: "Actions", title: stateRef.current.settings.performanceMode ? "Disable Performance Mode" : "Enable Performance Mode", subtitle: "Reduce blur, shadows and animation", icon: Gauge, run: () => updateSettings({ performanceMode: !stateRef.current.settings.performanceMode }) },
      { id: "act-motion", group: "Actions", title: stateRef.current.settings.reduceMotion ? "Disable Reduce Motion" : "Enable Reduce Motion", subtitle: "Remove motion while keeping every control usable", icon: Sparkles, run: () => updateSettings({ reduceMotion: !stateRef.current.settings.reduceMotion }) },
    );
    for (const project of workspace.projects.slice(0, 8)) {
      items.push({ id: `project-${project.id}`, group: "Projects", title: `Open ${project.name}`, subtitle: project.path, icon: FolderOpen, keywords: "switch project workspace", run: () => void workspaceRef.current?.openWorkspace(project.path, { remember: true }) });
    }
    for (const session of sessions.history.slice(0, 8)) {
      items.push({ id: `session-${session.id}`, group: "Recorded sessions", title: truncate(session.title, 60), subtitle: `${session.workspaceName} · ${STATUS_LABEL[session.status]} · ${new Date(session.updatedAt).toLocaleDateString()}`, icon: HistoryIcon, keywords: "history replay session", run: () => { setSelectedHistoryId(session.id); setPage("history"); } });
    }
    return items;
  }, [agentRunning, focusMode, openChanges, pushToast, requestUndo, sessions.history, settings.performanceMode, settings.reduceMotion, toggleFocus, toggleZen, updateSettings, workspace.current?.backups.count, workspace.projects, zenMode]);

  const sidebarVisible = !zenMode && !focusMode && !settings.sidebarCollapsed;
  const sidebarRendered = !zenMode && !focusMode;
  const inspectorVisible = !zenMode && !focusMode && !compact && !settings.inspectorCollapsed;
  const changedCount = workspace.git?.changes.length ?? (workspace.current?.git.isDirty ? 1 : 0);
  const historyCount = sessions.history.length;
  const hostConnected = Boolean(host.status?.running);
  const uiRequest = sessions.uiRequests[0] ?? null;

  let pageNode: React.ReactNode;
  switch (page) {
    case "agent":
      pageNode = (
        <AgentPage
          workspace={workspace.current}
          host={host.status}
          hostLoading={host.loading}
          settings={settings}
          accent={accent}
          active={sessions.active}
          waitingMessage={sessions.waitingMessage}
          agentStatus={agentStatus}
          preview={preview}
          onClosePreview={() => setPreview(null)}
          onSend={sessions.sendTurn}
          onStop={sessions.stopTurn}
          onNewSession={sessions.newSession}
          onOpenProjects={openProjects}
          onBrowse={browseWorkspace}
          onOpenChanges={openChanges}
          onOpenDoctor={openDoctor}
          onToast={pushToast}
        />
      );
      break;
    case "projects":
      pageNode = (
        <ProjectsPage
          projects={workspace.projects}
          current={workspace.current}
          git={workspace.git}
          openingPath={workspace.openingPath}
          loading={workspace.loading}
          onOpen={(path) => workspace.openWorkspace(path, { remember: true })}
          onBrowse={workspace.browseWorkspace}
          onSelect={workspace.selectProject}
          onRemove={workspace.removeProject}
          onRefresh={() => workspace.refreshCurrent(false)}
          onOpenChanges={() => openChanges()}
          pushToast={pushToast}
        />
      );
      break;
    case "changes":
      pageNode = (
        <ChangesPage
          workspace={workspace.current}
          git={workspace.git}
          previews={sessions.active?.previews ?? []}
          selectedFile={selectedFile}
          onSelectFile={setSelectedFile}
          onRefresh={() => workspace.refreshCurrent(true)}
          onUndoLatest={requestUndo}
          onBrowse={browseWorkspace}
          onOpenProjects={openProjects}
          onOpenAgent={() => setPage("agent")}
          busy={confirmBusy}
        />
      );
      break;
    case "activity":
      pageNode = (
        <ActivityPage
          workspace={workspace.current}
          active={sessions.active}
          history={sessions.history}
          onOpenAgent={() => setPage("agent")}
          onOpenHistory={() => setPage("history")}
          onOpenProjects={openProjects}
        />
      );
      break;
    case "history":
      pageNode = (
        <HistoryPage
          history={sessions.history}
          selectedId={selectedHistoryId}
          onSelect={setSelectedHistoryId}
          onDelete={requestDeleteHistory}
          onClear={requestClearHistory}
          onOpenWorkspace={async (path) => {
            const ok = await workspace.openWorkspace(path, { remember: true });
            if (ok) setPage("agent");
            return ok;
          }}
          pushToast={pushToast}
          running={running}
        />
      );
      break;
    case "browser":
      pageNode = (
        <BrowserPage
          workspace={workspace.current}
          host={host.status}
          running={running}
          pushToast={pushToast}
          onOpenSettings={openSettings}
          onOpenDoctor={openDoctor}
          onOpenProjects={openProjects}
          onOpenBrowse={browseWorkspace}
        />
      );
      break;
    case "doctor":
      pageNode = (
        <DoctorPage
          workspace={workspace.current}
          host={host.status}
          running={running}
          pushToast={pushToast}
          onRestartHost={host.restart}
          onOpenBrowser={openBrowser}
          onOpenSettings={openSettings}
          onOpenProjects={openProjects}
          onOpenBrowse={browseWorkspace}
        />
      );
      break;
    case "settings":
      pageNode = (
        <SettingsPage
          settings={settings}
          update={updateSettings}
          workspace={workspace.current}
          host={host.status}
          accent={accent}
          agentStatus={agentStatus}
          running={running}
          pushToast={pushToast}
          onWorkspaceRefresh={workspace.refreshCurrent}
          onUndoLatest={requestUndo}
          onRequestReset={requestReset}
          onRestartHost={host.restart}
          onOpenDoctor={openDoctor}
          onOpenBrowser={openBrowser}
          onOpenAbout={openAbout}
        />
      );
      break;
    case "about":
      pageNode = <AboutPage host={host.status} onOpenDoctor={openDoctor} onOpenSettings={openSettings} pushToast={pushToast} />;
      break;
  }

  return (
    <div className={cx("axion-app", zenMode && "zen-mode", focusMode && "focus-mode", isDemo() && "demo-mode")} data-page={page}>
      <TitleBar
        workspace={workspace.current}
        pageLabel={PAGE_LABELS[page]}
        agentStatus={agentStatus}
        sidebarVisible={sidebarVisible}
        inspectorVisible={inspectorVisible}
        canToggleSidebar={!zenMode && !focusMode}
        canToggleInspector={!zenMode && !focusMode && !compact}
        zenMode={zenMode}
        focusMode={focusMode}
        onToggleSidebar={toggleSidebar}
        onToggleInspector={toggleInspector}
        onExitZen={() => setZenMode(false)}
        onExitFocus={() => setFocusMode(false)}
      />
      <div className="app-body">
        {sidebarRendered && (
          <Sidebar
            page={page}
            onNavigate={(next) => { setPage(next); if (next !== "changes") setSelectedFile(null); }}
            collapsed={settings.sidebarCollapsed}
            onToggleCollapse={toggleSidebar}
            workspace={workspace.current}
            agentStatus={agentStatus}
            hostConnected={hostConnected}
            changedCount={changedCount}
            historyCount={historyCount}
            onOpenPalette={() => setPaletteOpen(true)}
          />
        )}
        <main className="main-area" id="axion-main" tabIndex={-1}>
          {pageNode}
        </main>
        {inspectorVisible && (
          <Inspector
            collapsed={!inspectorVisible}
            width={settings.inspectorWidth}
            onWidthCommit={(inspectorWidth) => updateSettings({ inspectorWidth })}
            onCollapse={toggleInspector}
            workspace={workspace.current}
            git={workspace.git}
            host={host.status}
            agentStatus={agentStatus}
            activeSession={sessions.active}
            onReviewChanges={() => openChanges()}
            onOpenFile={openFileInChanges}
            onPreviewSelect={(item) => {
              setPreview(item);
              setPage("agent");
            }}
            onUndoLatest={requestUndo}
            onRefresh={() => void workspace.refreshCurrent(false)}
            onOpenBrowser={openBrowser}
            busy={confirmBusy || running}
          />
        )}
      </div>
      {!zenMode && (
        <StatusBar
          host={host.status}
          workspace={workspace.current}
          git={workspace.git}
          agentStatus={agentStatus}
          accent={accent}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenDoctor={openDoctor}
        />
      )}

      <CommandPalette open={paletteOpen} items={commands} onClose={() => setPaletteOpen(false)} />

      <ApprovalModal request={uiRequest} onResolve={(request, result) => void sessions.respondUiRequest(request, result)} />

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        detail={confirm?.detail}
        confirmLabel={confirm?.confirmLabel ?? "Confirm"}
        tone={confirm?.tone}
        busy={confirmBusy}
        onCancel={() => { if (!confirmBusy) setConfirm(null); }}
        onConfirm={() => void runConfirm()}
      />

      <ToastHost toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

interface ActivityPageProps {
  workspace: WorkspaceInfo | null;
  active: SessionRecord | null;
  history: SessionRecord[];
  onOpenAgent: () => void;
  onOpenHistory: () => void;
  onOpenProjects: () => void;
}

function ActivityPage({ workspace, active, history, onOpenAgent, onOpenHistory, onOpenProjects }: ActivityPageProps) {
  const recent = useMemo(() => history.filter((session) => session.activities.length > 0).slice(0, 8), [history]);
  return (
    <div className="page activity-page">
      <header className="section-header">
        <div>
          <h2>Activity</h2>
          <p>Every row is a real event reported by KeylessAgent Core during a turn. AXION never invents activity, simulates progress or polls a fake timeline.</p>
        </div>
        <div className="section-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenAgent}><MessagesSquare size={14} aria-hidden /><span>Agent</span></button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenHistory}><HistoryIcon size={14} aria-hidden /><span>History</span></button>
        </div>
      </header>

      {!workspace ? (
        <div className="activity-empty-card glass-subtle">
          <div className="empty-icon"><Wrench size={22} strokeWidth={1.6} aria-hidden /></div>
          <h3>No workspace open</h3>
          <p>Open a project and send a request from the Agent Workspace. Real engine activity for the live session appears here as it happens.</p>
          <button type="button" className="btn btn-primary" onClick={onOpenProjects}><FolderGit2 size={15} aria-hidden /><span>Open Projects</span></button>
        </div>
      ) : (
        <div className="activity-layout">
          <section className="activity-live glass-subtle">
            <header className="browser-section-head">
              <div>
                <h3>Live session activity {active && <span className="count-pill">{active.activities.length}</span>}</h3>
                <p>{active ? `${active.title} · ${STATUS_LABEL[active.status]}` : `Workspace ${workspace.name} · no active session`}</p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenAgent}><MessagesSquare size={14} aria-hidden /><span>Back to Agent</span></button>
            </header>
            <ActivityList
              activities={active?.activities ?? []}
              emptyTitle={active ? "No activity recorded yet" : "No active session"}
              emptyMessage={active ? "Real KeylessAgent activity for this session appears here as soon as Core reports it." : "Send a request from the Agent Workspace to start a live session."}
            />
          </section>

          <aside className="activity-recent glass-subtle">
            <header className="browser-section-head">
              <div><h3>Recent recorded activity</h3><p>Sessions saved on this computer</p></div>
            </header>
            {recent.length === 0 ? (
              <p className="inspector-muted">Completed sessions with recorded activity appear here for replay and receipts.</p>
            ) : (
              <ul className="recent-session-list">
                {recent.map((session) => (
                  <li key={session.id}>
                    <strong>{truncate(session.title, 48)}</strong>
                    <span>{session.activities.length} activities · {STATUS_LABEL[session.status]}</span>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenHistory}><HistoryIcon size={14} aria-hidden /><span>Open History</span></button>
          </aside>
        </div>
      )}
    </div>
  );
}
