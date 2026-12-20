import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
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
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { call, isDemo, normalizeBridgeError } from "./bridge";
import { DEMO_WORKSPACE } from "./mockBridge";
import { I18nProvider, resolveLang, translate } from "./i18n";
import { useSettings } from "./useSettings";
import { useHost } from "./useHost";
import { useWorkspace, type WorkspaceController } from "./useWorkspace";
import { isRunningStatus, useSessions, type SessionsController } from "./useSessions";
import { accentForSettings, applyAccentToRoot, STATUS_LABEL } from "./theme";
import { truncate } from "./text";
import type { AgentStatus, PageId, PendingChange, SessionRecord, Toast, UndoResult } from "./types";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { Inspector } from "./components/Inspector";
import { StatusBar } from "./components/StatusBar";
import { CommandPalette, type CommandItem } from "./components/CommandPalette";
import { ApprovalModal } from "./components/ApprovalModal";
import { ToastHost } from "./components/ToastHost";
import { ConfirmDialog } from "./components/Modal";
import { Spinner, cx } from "./components/ui";
import { AgentPage } from "./pages/AgentPage";

const ProjectsPage = lazy(() => import("./pages/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const ChangesPage = lazy(() => import("./pages/ChangesPage").then((m) => ({ default: m.ChangesPage })));
const HistoryPage = lazy(() => import("./pages/HistoryPage").then((m) => ({ default: m.HistoryPage })));
const BrowserPage = lazy(() => import("./pages/BrowserPage").then((m) => ({ default: m.BrowserPage })));
const DoctorPage = lazy(() => import("./pages/DoctorPage").then((m) => ({ default: m.DoctorPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const AboutPage = lazy(() => import("./pages/AboutPage").then((m) => ({ default: m.AboutPage })));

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

function PageFallback() {
  return (
    <div className="page-loading">
      <Spinner label="Loading" />
    </div>
  );
}

export function AxionApp() {
  const { settings, update: updateSettings, reset: resetSettings } = useSettings();
  const host = useHost();
  const compact = useCompactViewport();
  const lang = resolveLang(settings.language, typeof navigator !== "undefined" ? navigator.language : "en");
  const tr = useCallback((key: string, vars?: Record<string, string>) => translate(lang, key, vars), [lang]);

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
  const langRef = useRef(lang);
  langRef.current = lang;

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
        pushToast({ tone: "success", title: tr("agent.turnDone"), message: session.result?.summary ? truncate(session.result.summary, 120) : "KeylessAgent Core" });
      } else if (session.status === "stopped") {
        pushToast({ tone: "info", title: tr("agent.stopped") });
      }
      setPreview(null);
      void workspaceRef.current?.refreshCurrent(true);
      void workspaceRef.current?.refreshGit();
    },
    [pushToast, tr],
  );

  const sessions = useSessions({ pushToast, onFinalized });
  sessionsRef.current = sessions;
  stateRef.current = { page, paletteOpen, focusMode, zenMode, uiRequestCount: sessions.uiRequests.length, settings };

  const running = sessions.active ? isRunningStatus(sessions.active.status) : false;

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
  const guardRunning = useCallback(() => {
    if (!sessionsRef.current?.active || !isRunningStatus(sessionsRef.current.active.status)) return false;
    pushToast({ tone: "warning", title: tr("agent.stop"), message: tr("sessions.runningBlocked") });
    return true;
  }, [pushToast, tr]);

  const browseWorkspace = useCallback(() => {
    if (guardRunning()) return;
    void workspaceRef.current?.browseWorkspace();
  }, [guardRunning]);

  const selectProject = useCallback((id: string) => {
    if (guardRunning()) return;
    void workspaceRef.current?.selectProject(id);
  }, [guardRunning]);

  const newSession = useCallback(() => {
    sessionsRef.current?.newSession();
    setPage("agent");
  }, []);

  const selectSession = useCallback(
    (id: string) => {
      if (guardRunning()) return;
      const target = sessionsRef.current?.history.find((session) => session.id === id) ?? (sessionsRef.current?.active?.id === id ? sessionsRef.current.active : null);
      if (!target) return;
      const currentPath = workspaceRef.current?.current?.path.toLowerCase();
      const open = async () => {
        if (currentPath !== target.workspacePath.toLowerCase()) {
          const ok = await workspaceRef.current?.openWorkspace(target.workspacePath, { remember: true, silent: true });
          if (!ok) return;
        }
        sessionsRef.current?.openSession(id);
        setPage("agent");
      };
      void open();
    },
    [guardRunning],
  );

  const renameSession = useCallback((id: string, title: string) => {
    sessionsRef.current?.renameSession(id, title);
    pushToast({ tone: "success", title: tr("sessions.renamed"), message: truncate(title, 48) });
  }, [pushToast, tr]);

  const deleteSession = useCallback((id: string) => {
    if (sessionsRef.current?.active?.id === id && guardRunning()) return;
    sessionsRef.current?.deleteSession(id);
    setSelectedHistoryId((current) => (current === id ? null : current));
    pushToast({ tone: "info", title: tr("sessions.deleted") });
  }, [guardRunning, pushToast, tr]);

  const requestUndo = useCallback(() => {
    const current = workspaceRef.current?.current;
    if (!current) return;
    const fa = langRef.current === "fa";
    setConfirm({
      title: fa ? "آخرین پشتیبان بازگردانی شود؟" : "Restore the latest backup?",
      message: fa
        ? `AXION از KeylessAgent Core می‌خواهد فایل‌های آخرین نوبت را در ${current.name} بازگردانی کند. ویرایش‌های بعدی روی آن فایل‌ها از بین می‌روند.`
        : `AXION will ask KeylessAgent Core to restore files changed in the latest agent turn in ${current.name}. Later edits to those files are overwritten.`,
      detail: `${fa ? "پروژه" : "Workspace"}: ${current.path}\n${fa ? "آخرین پشتیبان" : "Latest backup"}: ${current.backups.latest ?? "—"}\n${fa ? "تعداد" : "Backups"}: ${current.backups.count}`,
      confirmLabel: fa ? "بازگردانی" : "Restore backup",
      tone: "danger",
      action: async () => {
        try {
          const result = await call<UndoResult>("changes.undo_latest", { path: current.path, confirm: true });
          pushToast({ tone: "success", title: fa ? "بازگردانی شد" : "Backup restored", message: `${result.count} · ${result.restored.join(", ")}` });
        } catch (caught) {
          pushToast({ tone: "error", title: tr("agent.failed"), message: normalizeBridgeError(caught).message });
        } finally {
          await workspaceRef.current?.refreshCurrent(true);
        }
      },
    });
  }, [pushToast, tr]);

  const requestReset = useCallback(() => {
    const fa = langRef.current === "fa";
    setConfirm({
      title: fa ? "تنظیمات رابط بازنشانی شود؟" : "Reset UI preferences?",
      message: fa ? "زبان، تم، پس‌زمینه، انیمیشن، تراکم، اندازه فونت و چیدمان به حالت پیش‌فرض برمی‌گردند." : "Language, theme, background, motion, density, font size, startup and layout go back to defaults.",
      detail: fa ? "فایل‌های پروژه، تاریخچه، پروژه‌ها و پشتیبان‌ها تغییر نمی‌کنند." : "Workspace files, projects, history and backups are not touched.",
      confirmLabel: fa ? "بازنشانی" : "Reset preferences",
      tone: "danger",
      action: () => {
        resetSettings();
        pushToast({ tone: "success", title: fa ? "تنظیمات بازنشانی شد" : "UI preferences reset" });
      },
    });
  }, [pushToast, resetSettings]);

  const requestDeleteHistory = useCallback(
    (id: string) => {
      const fa = langRef.current === "fa";
      const target = sessionsRef.current?.history.find((session) => session.id === id);
      setConfirm({
        title: fa ? "این نشست حذف شود؟" : "Delete this recorded session?",
        message: fa ? "گفتگو و فعالیت‌های ثبت‌شده این نشست از تاریخچه محلی پاک می‌شود." : "The conversation, activity and receipt data for this session are removed from AXION's local history.",
        detail: `${fa ? "نشست" : "Session"}: ${target?.title ?? id}`,
        confirmLabel: fa ? "حذف نشست" : "Delete session",
        tone: "danger",
        action: () => {
          sessionsRef.current?.deleteHistory(id);
          setSelectedHistoryId((current): string | null => (current === id ? null : current));
          pushToast({ tone: "info", title: tr("sessions.deleted") });
        },
      });
    },
    [pushToast, tr],
  );

  const requestClearHistory = useCallback(() => {
    const fa = langRef.current === "fa";
    const count = sessionsRef.current?.history.length ?? 0;
    setConfirm({
      title: fa ? "همه تاریخچه پاک شود؟" : "Clear all recorded history?",
      message: fa ? `همه ${count} نشست ثبت‌شده از حافظه محلی پاک می‌شوند.` : `All ${count} recorded sessions are removed from AXION's local storage.`,
      detail: fa ? "فایل‌های پروژه، شاخه‌ها، کامیت‌ها و پشتیبان‌ها دست‌نخورده می‌مانند." : "Workspace files, branches, commits and backups are not touched.",
      confirmLabel: fa ? "پاک کردن تاریخچه" : "Clear history",
      tone: "danger",
      action: () => {
        sessionsRef.current?.clearHistory();
        setSelectedHistoryId(null);
        pushToast({ tone: "info", title: fa ? "تاریخچه پاک شد" : "History cleared" });
      },
    });
  }, [pushToast]);

  const runConfirm = useCallback(async () => {
    if (!confirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirm.action();
    } catch (caught) {
      pushToast({ tone: "error", title: tr("agent.failed"), message: normalizeBridgeError(caught).message });
    } finally {
      setConfirmBusy(false);
      setConfirm(null);
    }
  }, [confirm, confirmBusy, pushToast, tr]);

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

  // Document language, direction and title.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "fa" ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => {
    document.title = workspace.current ? `AXION — ${workspace.current.name}` : "AXION";
  }, [workspace.current]);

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

  useEffect(() => {
    if (!preview) return;
    const stillPresent = sessions.active?.previews.some((item) => item.path === preview.path) ?? false;
    if (!stillPresent) setPreview(null);
  }, [preview, sessions.active?.previews]);

  // Global shortcuts: Ctrl+K, Ctrl+Shift+F (Focus), Ctrl+Shift+Z (Zen), Esc exits Zen.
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
    const fa = lang === "fa";
    const nav: Array<[PageId, string, LucideIcon]> = [
      ["agent", tr("nav.agent"), MessagesSquare],
      ["projects", tr("nav.projects"), FolderGit2],
      ["changes", tr("nav.changes"), GitCompareArrows],
      ["history", tr("nav.history"), HistoryIcon],
      ["browser", tr("nav.browser"), Globe],
      ["doctor", tr("nav.doctor"), Stethoscope],
      ["settings", tr("nav.settings"), Settings2],
      ["about", tr("nav.about"), Info],
    ];
    for (const [id, label, icon] of nav) {
      items.push({ id: `nav-${id}`, group: fa ? "رفتن" : "Navigate", title: fa ? `رفتن به ${label}` : `Go to ${label}`, icon, keywords: `page ${id} ${label}`, run: () => setPage(id) });
    }
    items.push(
      { id: "act-new", group: fa ? "کارها" : "Actions", title: tr("sessions.new"), subtitle: fa ? "گفتگوی تازه در همین پروژه" : "Start a fresh conversation", icon: Plus, run: () => { sessionsRef.current?.newSession(); setPage("agent"); } },
      { id: "act-changes", group: fa ? "کارها" : "Actions", title: tr("agent.reviewChanges"), subtitle: fa ? "نمایش تفاوت‌های Git" : "Open the read-only Git diff viewer", icon: GitCompareArrows, run: () => openChanges() },
      { id: "act-refresh", group: fa ? "کارها" : "Actions", title: fa ? "به‌روزرسانی پروژه" : "Refresh workspace", icon: RefreshCw, run: () => { if (workspaceRef.current?.current) void workspaceRef.current.refreshCurrent(false); else pushToast({ tone: "info", title: tr("projects.noWorkspace") }); } },
    );
    if (agentRunning) {
      items.push({ id: "act-stop", group: fa ? "کارها" : "Actions", title: tr("agent.stop"), icon: CircleStop, run: () => void sessionsRef.current?.stopTurn() });
    }
    if ((workspace.current?.backups.count ?? 0) > 0) {
      items.push({ id: "act-undo", group: fa ? "کارها" : "Actions", title: tr("settings.restoreBackup"), icon: RotateCcw, keywords: "undo restore checkpoint", run: requestUndo });
    }
    items.push(
      { id: "act-focus", group: fa ? "کارها" : "Actions", title: stateRef.current.focusMode ? (fa ? "خروج از تمرکز" : "Exit Focus Mode") : (fa ? "حالت تمرکز" : "Enter Focus Mode"), icon: Focus, shortcut: "Ctrl+Shift+F", run: toggleFocus },
      { id: "act-zen", group: fa ? "کارها" : "Actions", title: stateRef.current.zenMode ? (fa ? "خروج از زن" : "Exit Zen Mode") : (fa ? "حالت زن" : "Enter Zen Mode"), icon: Scan, shortcut: "Ctrl+Shift+Z", run: toggleZen },
      { id: "act-perf", group: fa ? "کارها" : "Actions", title: tr("settings.performance"), icon: Gauge, run: () => updateSettings({ performanceMode: !stateRef.current.settings.performanceMode }) },
      { id: "act-motion", group: fa ? "کارها" : "Actions", title: tr("settings.reduceMotion"), icon: Sparkles, run: () => updateSettings({ reduceMotion: !stateRef.current.settings.reduceMotion }) },
    );
    for (const project of workspace.projects.slice(0, 8)) {
      items.push({ id: `project-${project.id}`, group: tr("nav.projects"), title: `${tr("projects.open")} ${project.name}`, subtitle: project.path, icon: FolderOpen, keywords: "switch project workspace", run: () => { if (!guardRunning()) void workspaceRef.current?.openWorkspace(project.path, { remember: true }); } });
    }
    const seen = new Set<string>();
    const recentSessions: SessionRecord[] = [];
    if (sessions.active) { recentSessions.push(sessions.active); seen.add(sessions.active.id); }
    for (const session of sessions.history) {
      if (seen.has(session.id)) continue;
      recentSessions.push(session);
      seen.add(session.id);
    }
    for (const session of recentSessions.slice(0, 10)) {
      items.push({
        id: `session-${session.id}`,
        group: tr("sessions.title"),
        title: truncate(session.title, 60),
        subtitle: `${session.workspaceName} · ${fa ? tr(`agent.${session.status === "waiting_approval" ? "waitingApproval" : session.status}`) : STATUS_LABEL[session.status]}`,
        icon: HistoryIcon,
        keywords: "session switch open",
        run: () => selectSession(session.id),
      });
    }
    return items;
  }, [agentRunning, guardRunning, lang, openChanges, pushToast, requestUndo, selectSession, sessions.active, sessions.history, toggleFocus, toggleZen, tr, updateSettings, workspace.current?.backups.count, workspace.projects]);

  const effectivePage: PageId = page === "activity" ? "agent" : page;
  const sidebarVisible = !zenMode && !focusMode && !settings.sidebarCollapsed;
  const sidebarRendered = !zenMode && !focusMode;
  const inspectorVisible = !zenMode && !focusMode && !compact && !settings.inspectorCollapsed;
  const changedCount = workspace.git?.changes.length ?? (workspace.current?.git.isDirty ? 1 : 0);
  const historyCount = sessions.history.length;
  const hostConnected = Boolean(host.status?.running);
  const uiRequest = sessions.uiRequests[0] ?? null;

  const sidebarSessions = useMemo(() => {
    const result: SessionRecord[] = [];
    const seen = new Set<string>();
    if (sessions.active) { result.push(sessions.active); seen.add(sessions.active.id); }
    const currentPath = workspace.current?.path.toLowerCase();
    for (const session of sessions.history) {
      if (seen.has(session.id)) continue;
      if (currentPath && session.workspacePath.toLowerCase() !== currentPath) continue;
      result.push(session);
      seen.add(session.id);
    }
    return result;
  }, [sessions.active, sessions.history, workspace.current?.path]);

  const agentNode = (
    <AgentPage
      workspace={workspace.current}
      host={host.status}
      hostLoading={host.loading}
      settings={settings}
      active={sessions.active}
      waitingMessage={sessions.waitingMessage}
      agentStatus={agentStatus}
      preview={preview}
      onClosePreview={() => setPreview(null)}
      onSend={sessions.sendTurn}
      onStop={sessions.stopTurn}
      onNewSession={newSession}
      onOpenProjects={openProjects}
      onBrowse={browseWorkspace}
      onOpenChanges={openChanges}
      onOpenDoctor={openDoctor}
      onToast={pushToast}
    />
  );

  let pageNode: React.ReactNode;
  switch (effectivePage) {
    case "agent":
      pageNode = agentNode;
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
    case "history":
      pageNode = (
        <HistoryPage
          history={sessions.history}
          selectedId={selectedHistoryId}
          onSelect={setSelectedHistoryId}
          onDelete={requestDeleteHistory}
          onClear={requestClearHistory}
          onOpenWorkspace={async (path) => {
            if (guardRunning()) return false;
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
    <I18nProvider lang={lang}>
      <div className={cx("axion-app", zenMode && "zen-mode", focusMode && "focus-mode", isDemo() && "demo-mode")} data-page={effectivePage}>
        <TitleBar
          workspace={workspace.current}
          pageLabel={tr(`nav.${effectivePage}`)}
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
              page={effectivePage}
              onNavigate={(next) => { setPage(next); if (next !== "changes") setSelectedFile(null); }}
              collapsed={settings.sidebarCollapsed}
              onToggleCollapse={toggleSidebar}
              workspace={workspace.current}
              projects={workspace.projects}
              onSelectProject={selectProject}
              onBrowse={browseWorkspace}
              onOpenProjects={openProjects}
              agentStatus={agentStatus}
              hostConnected={hostConnected}
              changedCount={changedCount}
              historyCount={historyCount}
              onOpenPalette={() => setPaletteOpen(true)}
              sessions={sidebarSessions}
              activeSessionId={sessions.active?.id ?? null}
              running={running}
              onSelectSession={selectSession}
              onNewSession={newSession}
              onRenameSession={renameSession}
              onDeleteSession={deleteSession}
            />
          )}
          <main className="main-area" id="axion-main" tabIndex={-1}>
            {effectivePage === "agent" ? pageNode : <Suspense fallback={<PageFallback />}>{pageNode}</Suspense>}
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
          confirmLabel={confirm?.confirmLabel ?? (lang === "fa" ? "تأیید" : "Confirm")}
          tone={confirm?.tone}
          busy={confirmBusy}
          onCancel={() => { if (!confirmBusy) setConfirm(null); }}
          onConfirm={() => void runConfirm()}
        />

        <ToastHost toasts={toasts} onDismiss={dismissToast} />
      </div>
    </I18nProvider>
  );
}
