import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, normalizeBridgeError, onHostEvent, onUiRequest, respondUi } from "./bridge";
import { titleFromRequest, truncate } from "./text";
import type {
  ActivityStatus,
  AgentActivity,
  AgentMessage,
  AgentStatus,
  AgentTurnResult,
  AxionSettings,
  HostEvent,
  Pace,
  PendingChange,
  SessionRecord,
  Toast,
  TurnEnvelope,
  TurnError,
  UiRequest,
  WorkspaceInfo,
} from "./types";

export const HISTORY_KEY = "axion.history.v1";
const MAX_HISTORY = 60;
const MAX_MESSAGES = 400;
const MAX_ACTIVITIES = 600;

export function isRunningStatus(status: AgentStatus): boolean {
  return status === "starting" || status === "thinking" || status === "executing" || status === "waiting_approval";
}

export function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function loadHistory(storage?: Pick<Storage, "getItem">): SessionRecord[] {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  if (!store) return [];
  try {
    const raw = store.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SessionRecord => typeof item === "object" && item !== null && typeof (item as SessionRecord).id === "string" && Array.isArray((item as SessionRecord).messages))
      .map((session) => ({
        ...session,
        createdAt: session.createdAt || new Date().toISOString(),
        updatedAt: session.updatedAt || session.createdAt || new Date().toISOString(),
        messages: Array.isArray(session.messages) ? session.messages : [],
        activities: Array.isArray(session.activities) ? session.activities : [],
        previews: Array.isArray(session.previews) ? session.previews : [],
        pace: session.pace ?? "Balanced",
        dryRun: Boolean(session.dryRun),
        result: session.result ?? null,
        error: session.error ?? null,
      }))
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

function persistHistory(history: SessionRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    // If quota is exhausted, keep the in-memory history and leave the app usable.
  }
}

function newSessionRecord(workspace: WorkspaceInfo, pace: Pace, dryRun: boolean): SessionRecord {
  const now = new Date().toISOString();
  return {
    id: makeId("s"),
    workspacePath: workspace.path,
    workspaceName: workspace.name,
    title: "New session",
    createdAt: now,
    updatedAt: now,
    status: "idle",
    pace,
    dryRun,
    messages: [],
    activities: [],
    previews: [],
    result: null,
    error: null,
  };
}

function statusAfterProgress(type: string): AgentStatus {
  if (type === "ExecutingCommand" || type === "RefreshingSnapshot" || type === "CommandCompleted") return "executing";
  if (type === "AskingUser") return "waiting_approval";
  return "thinking";
}

function defaultUiResponse(request: UiRequest): unknown {
  if (request.method === "ui.confirm") return false;
  if (request.method === "ui.ask") return "";
  return { selectedId: null, cancelled: true };
}

interface SessionsOptions {
  pushToast: (toast: Omit<Toast, "id">) => void;
  onFinalized?: (session: SessionRecord) => void;
}

export interface SessionsController {
  active: SessionRecord | null;
  history: SessionRecord[];
  uiRequests: UiRequest[];
  waitingMessage: string | null;
  sendTurn: (workspace: WorkspaceInfo, request: string, options: { dryRun: boolean; pace: Pace; verbose: boolean; provider?: AxionSettings["agentProvider"] }) => Promise<boolean>;
  stopTurn: () => Promise<void>;
  respondUiRequest: (request: UiRequest, result: unknown) => Promise<void>;
  newSession: () => void;
  openSession: (id: string) => boolean;
  renameSession: (id: string, title: string) => void;
  deleteSession: (id: string) => void;
  deleteHistory: (id: string) => void;
  clearHistory: () => void;
}

export function useSessions({ pushToast, onFinalized }: SessionsOptions): SessionsController {
  const [active, setActive] = useState<SessionRecord | null>(null);
  const [history, setHistory] = useState<SessionRecord[]>(() => loadHistory());
  const [uiRequests, setUiRequests] = useState<UiRequest[]>([]);
  const [waitingMessage, setWaitingMessage] = useState<string | null>(null);
  const activeRef = useRef<SessionRecord | null>(null);
  const historyRef = useRef(history);
  const uiRequestsRef = useRef(uiRequests);
  const finalizedRef = useRef(onFinalized);
  const toastRef = useRef(pushToast);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(() => {
    uiRequestsRef.current = uiRequests;
  }, [uiRequests]);
  useEffect(() => {
    finalizedRef.current = onFinalized;
  }, [onFinalized]);
  useEffect(() => {
    toastRef.current = pushToast;
  }, [pushToast]);

  const setActiveBoth = useCallback((next: SessionRecord | null) => {
    activeRef.current = next;
    setActive(next);
  }, []);

  const commitHistory = useCallback((session: SessionRecord) => {
    const bounded: SessionRecord = {
      ...session,
      messages: session.messages.slice(-MAX_MESSAGES),
      activities: session.activities.slice(-MAX_ACTIVITIES),
      previews: session.previews.slice(-30),
    };
    const next = [bounded, ...historyRef.current.filter((entry) => entry.id !== bounded.id)].slice(0, MAX_HISTORY);
    historyRef.current = next;
    setHistory(next);
    persistHistory(next);
  }, []);

  const finalizeTurn = useCallback(
    (sessionId: string, status: "completed" | "failed" | "stopped", result: AgentTurnResult | null, error: TurnError | null, finishedAt: string) => {
      const current = activeRef.current;
      if (!current || current.id !== sessionId || !isRunningStatus(current.status)) return;
      const next: SessionRecord = {
        ...current,
        status,
        result: result ?? current.result,
        error,
        updatedAt: finishedAt,
        activities: current.activities.map((activity) => {
          if (activity.status === "running") {
            return { ...activity, status: status === "failed" ? "failed" : ("completed" as ActivityStatus) };
          }
          if (activity.status === "requires_approval") {
            return { ...activity, status: "failed" as ActivityStatus, description: `${activity.description} · cancelled` };
          }
          return activity;
        }),
      };
      setActiveBoth(next);
      commitHistory(next);
      uiRequestsRef.current = [];
      setUiRequests([]);
      setWaitingMessage(null);
      finalizedRef.current?.(next);
    },
    [commitHistory, setActiveBoth],
  );

  const applyEnvelope = useCallback(
    (sessionId: string, envelope: TurnEnvelope) => {
      if (envelope.status === "completed" && envelope.result) {
        finalizeTurn(sessionId, "completed", envelope.result, null, envelope.finishedAt);
      } else if (envelope.status === "stopped") {
        finalizeTurn(sessionId, "stopped", envelope.result, envelope.error ?? { code: "KA_CANCELLED", message: "Stopped by user." }, envelope.finishedAt);
      } else {
        finalizeTurn(sessionId, "failed", envelope.result, envelope.error ?? { code: "KA_INTERNAL", message: "The turn failed." }, envelope.finishedAt);
      }
    },
    [finalizeTurn],
  );

  const updateActive = useCallback(
    (updater: (session: SessionRecord) => SessionRecord) => {
      const current = activeRef.current;
      if (!current) return;
      const next = updater(current);
      activeRef.current = next;
      setActive(next);
    },
    [],
  );

  const handleHostEvent = useCallback(
    (event: HostEvent) => {
      if (event.type === "host.ready") return;
      if (event.type === "ui.cancelled") {
        const payload = event.payload;
        const current = activeRef.current;
        const pending = uiRequestsRef.current;
        const affected = pending.filter((request) => (!payload.id || request.id === payload.id) && (!payload.method || request.method === payload.method));
        if (pending.length > 0) {
          const remaining = pending.filter((request) => !affected.includes(request));
          uiRequestsRef.current = remaining;
          setUiRequests(remaining);
        }
        if (current) {
          const message = payload.message || "The pending request was cancelled.";
          updateActive((session) => ({
            ...session,
            status: session.status === "waiting_approval" ? "thinking" : session.status,
            updatedAt: new Date().toISOString(),
            activities: session.activities.map((activity) =>
              activity.status === "requires_approval"
                ? { ...activity, status: "failed", description: `${activity.description} · ${message}` }
                : activity,
            ),
          }));
        }
        return;
      }
      if (event.type === "ui.resolved") {
        const resolvedId = event.payload.id;
        const pending = uiRequestsRef.current;
        if (pending.some((request) => request.id === resolvedId)) {
          const remaining = pending.filter((request) => request.id !== resolvedId);
          uiRequestsRef.current = remaining;
          setUiRequests(remaining);
        }
        const activityId = resolvedId ? `ui-activity-${resolvedId}` : "";
        const current = activeRef.current;
        if (current && activityId && current.activities.some((activity) => activity.id === activityId && activity.status === "requires_approval")) {
          updateActive((session) => ({
            ...session,
            status: session.status === "waiting_approval" ? "executing" : session.status,
            updatedAt: new Date().toISOString(),
            activities: session.activities.map((activity) =>
              activity.id === activityId ? { ...activity, status: "completed" as ActivityStatus } : activity,
            ),
          }));
        }
        return;
      }

      const sessionId = (event.payload as { sessionId?: string }).sessionId;
      const current = activeRef.current;
      if (!current || !sessionId || current.id !== sessionId) {
        // A UI callback for another/nonexistent session must never block the host.
        if (event.type === "turn.completed" || event.type === "turn.failed" || event.type === "turn.stopped") return;
        return;
      }

      switch (event.type) {
        case "turn.started": {
          updateActive((session) => ({ ...session, status: "starting", updatedAt: event.payload.startedAt }));
          break;
        }
        case "message.assistant": {
          updateActive((session) => {
            const incoming = event.payload.message;
            if (session.messages.some((message) => message.id === incoming.id)) return session;
            const message: AgentMessage = {
              id: incoming.id,
              sessionId: session.id,
              role: "assistant",
              content: incoming.content,
              createdAt: incoming.createdAt,
            };
            return { ...session, status: "thinking", updatedAt: message.createdAt, messages: [...session.messages, message] };
          });
          break;
        }
        case "activity.progress": {
          updateActive((session) => {
            const incoming = event.payload.activity;
            const closed = session.activities.map((activity) =>
              activity.status === "running" ? { ...activity, status: "completed" as ActivityStatus } : activity,
            );
            const incomingStatus: ActivityStatus =
              incoming.status === "failed" || incoming.status === "requires_approval" || incoming.status === "pending" || incoming.status === "running"
                ? incoming.status
                : incoming.status === "completed" || incoming.type === "TurnFinished"
                  ? "completed"
                  : "running";
            const activity: AgentActivity = {
              id: incoming.id,
              sessionId: session.id,
              type: incoming.type,
              status: incomingStatus,
              description: incoming.label || incoming.description || incoming.type,
              detail: incoming.detail,
              createdAt: incoming.createdAt,
              commandKind: incoming.commandKind,
              target: incoming.target,
              output: incoming.output,
              exitCode: incoming.exitCode,
              durationSeconds: incoming.durationSeconds,
            };
            return {
              ...session,
              status: statusAfterProgress(incoming.type),
              updatedAt: incoming.createdAt,
              activities: [...closed, activity],
            };
          });
          break;
        }
        case "file.preview": {
          updateActive((session) => {
            const change = event.payload.change;
            const preview: PendingChange = { ...change, createdAt: new Date().toISOString() };
            const activity: AgentActivity = {
              id: makeId("p"),
              sessionId: session.id,
              type: "FilePreview",
              status: "completed",
              description: `Change preview ready: ${change.path}`,
              detail: `${change.kind} · waiting for Core approval policy`,
              createdAt: preview.createdAt!,
            };
            return { ...session, previews: [...session.previews, preview], activities: [...session.activities, activity], updatedAt: preview.createdAt! };
          });
          break;
        }
        case "wait": {
          setWaitingMessage(event.payload.waiting ? event.payload.message : null);
          break;
        }
        case "turn.completed": {
          finalizeTurn(sessionId, "completed", event.payload.result, null, event.payload.finishedAt);
          break;
        }
        case "turn.failed": {
          finalizeTurn(sessionId, "failed", event.payload.result, event.payload.error, event.payload.finishedAt);
          break;
        }
        case "turn.stopped": {
          finalizeTurn(sessionId, "stopped", event.payload.result, event.payload.error, event.payload.finishedAt);
          break;
        }
        default:
          break;
      }
    },
    [finalizeTurn, updateActive],
  );

  const handleUiRequest = useCallback(
    (request: UiRequest) => {
      const params = request.params as { sessionId?: string; origin?: string };
      const isRemote = params.origin === "remote";
      const current = activeRef.current;
      if (!isRemote && (!current || params.sessionId !== current.id)) {
        // Answer unexpected local callbacks with the safe default so the host can never hang silently.
        // Remote-originated requests belong to a phone turn; show them for desktop approval instead.
        void respondUi(request.id, defaultUiResponse(request)).catch(() => undefined);
        return;
      }

      const now = new Date().toISOString();
      uiRequestsRef.current = [...uiRequestsRef.current, request];
      setUiRequests(uiRequestsRef.current);
      if (!current || params.sessionId !== current.id) return;
      updateActive((session) => {
        let description = "The agent needs your input.";
        let detail = "";
        let type = "Approval";
        if (request.method === "ui.confirm") {
          const p = request.params as { title: string; details: string; operationType: string };
          description = p.title;
          detail = `${p.operationType} · ${p.details}`;
          type = "Approval";
        } else if (request.method === "ui.ask") {
          const p = request.params as { question: string };
          description = "The agent asked a question";
          detail = p.question;
          type = "Question";
        } else if (request.method === "ui.choice") {
          const p = request.params as { title: string; options: Array<{ id: string; label: string }> };
          description = p.title;
          detail = p.options.map((option) => option.label).join(" · ");
          type = "Choice";
        }
        const activity: AgentActivity = {
          id: `ui-activity-${request.id}`,
          sessionId: session.id,
          type,
          status: "requires_approval",
          description,
          detail,
          createdAt: now,
          expandable: detail,
        };
        return {
          ...session,
          status: "waiting_approval",
          updatedAt: now,
          activities: [
            ...session.activities.map((entry) => (entry.status === "running" ? { ...entry, status: "completed" as ActivityStatus } : entry)),
            activity,
          ],
        };
      });
    },
    [updateActive],
  );

  useEffect(() => {
    let disposed = false;
    let offEvent: (() => void) | null = null;
    let offUi: (() => void) | null = null;
    void (async () => {
      try {
        const a = await onHostEvent((event) => {
          if (!disposed) handleHostEvent(event);
        });
        if (disposed) a();
        else offEvent = a;
        const b = await onUiRequest((request) => {
          if (!disposed) handleUiRequest(request);
        });
        if (disposed) b();
        else offUi = b;
      } catch {
        // The host may be unavailable; the send action will report the concrete error.
      }
    })();
    return () => {
      disposed = true;
      offEvent?.();
      offUi?.();
    };
  }, [handleHostEvent, handleUiRequest]);

  const sendTurn = useCallback(
    async (
      workspace: WorkspaceInfo,
      request: string,
      options: { dryRun: boolean; pace: Pace; verbose: boolean; provider?: AxionSettings["agentProvider"] },
    ): Promise<boolean> => {
      const text = request.trim();
      if (!text) return false;
      const existing = activeRef.current;
      if (existing && isRunningStatus(existing.status)) {
        toastRef.current({ tone: "warning", title: "A turn is already running", message: "Stop it before sending another request." });
        return false;
      }
      const sameWorkspace = existing && existing.workspacePath.toLowerCase() === workspace.path.toLowerCase();
      const base = sameWorkspace && existing ? existing : newSessionRecord(workspace, options.pace, options.dryRun);
      const now = new Date().toISOString();
      const userMessage: AgentMessage = { id: makeId("u"), sessionId: base.id, role: "user", content: text, createdAt: now };
      const session: SessionRecord = {
        ...base,
        title: base.messages.length === 0 ? titleFromRequest(text) : base.title,
        status: "starting",
        pace: options.pace,
        dryRun: options.dryRun,
        error: null,
        result: null,
        previews: [],
        updatedAt: now,
        messages: [...base.messages, userMessage],
      };
      setActiveBoth(session);
      setUiRequests([]);
      uiRequestsRef.current = [];
      setWaitingMessage(null);

      try {
        const envelope = await call<TurnEnvelope>("turn.run", {
          sessionId: session.id,
          path: workspace.path,
          request: text,
          dryRun: options.dryRun,
          pace: options.pace,
          verbose: options.verbose,
          provider: options.provider ?? "deepseek",
        });
        applyEnvelope(session.id, envelope);
        return envelope.status === "completed";
      } catch (caught) {
        const bridgeError = normalizeBridgeError(caught);
        const latest = activeRef.current;
        if (latest && latest.id === session.id && isRunningStatus(latest.status)) {
          finalizeTurn(session.id, "failed", null, { code: bridgeError.code, message: bridgeError.message }, new Date().toISOString());
        }
        toastRef.current({ tone: "error", title: "Agent turn failed", message: bridgeError.message });
        return false;
      }
    },
    [applyEnvelope, finalizeTurn, setActiveBoth],
  );

  const respondUiRequest = useCallback(
    async (request: UiRequest, result: unknown) => {
      const approved =
        request.method === "ui.confirm"
          ? Boolean((result as { approved?: boolean }).approved)
          : request.method === "ui.choice"
            ? !Boolean((result as { cancelled?: boolean }).cancelled)
            : true;
      const label = request.method === "ui.confirm" ? (approved ? "Approved" : "Rejected") : request.method === "ui.choice" ? (approved ? "Selected" : "Cancelled") : "Answered";
      try {
        await respondUi(request.id, result);
      } catch (caught) {
        toastRef.current({ tone: "error", title: "Could not answer the agent", message: normalizeBridgeError(caught).message });
      }
      const remaining = uiRequestsRef.current.filter((entry) => entry.id !== request.id);
      uiRequestsRef.current = remaining;
      setUiRequests(remaining);
      const requestSessionId = (request.params as { sessionId?: string }).sessionId;
      const current = activeRef.current;
      if (!current || !requestSessionId || current.id !== requestSessionId) return;
      updateActive((session) => ({
        ...session,
        status: session.status === "waiting_approval" ? "executing" : session.status,
        updatedAt: new Date().toISOString(),
        activities: session.activities.map((activity) =>
          activity.id === `ui-activity-${request.id}`
            ? { ...activity, status: approved ? "completed" : "failed", description: `${activity.description} · ${label}` }
            : activity,
        ),
      }));
    },
    [updateActive],
  );

  const stopTurn = useCallback(async () => {
    const current = activeRef.current;
    if (!current || !isRunningStatus(current.status)) return;
    try {
      await call("turn.cancel", { sessionId: current.id });
    } catch (caught) {
      toastRef.current({ tone: "error", title: "Stop failed", message: normalizeBridgeError(caught).message });
    }
  }, []);

  const newSession = useCallback(() => {
    const current = activeRef.current;
    if (current && isRunningStatus(current.status)) {
      toastRef.current({ tone: "warning", title: "Turn is running", message: "Stop the current turn before starting a new session." });
      return;
    }
    setActiveBoth(null);
    setUiRequests([]);
    uiRequestsRef.current = [];
    setWaitingMessage(null);
  }, [setActiveBoth]);

  const openSession = useCallback(
    (id: string): boolean => {
      const current = activeRef.current;
      if (current && isRunningStatus(current.status)) {
        toastRef.current({ tone: "warning", title: "Turn is running", message: "Stop the current turn before opening another session." });
        return false;
      }
      if (current?.id === id) return true;
      const target = historyRef.current.find((session) => session.id === id);
      if (!target) return false;
      setActiveBoth({ ...target, status: target.status === "completed" || target.status === "failed" || target.status === "stopped" ? target.status : "idle" });
      setUiRequests([]);
      uiRequestsRef.current = [];
      setWaitingMessage(null);
      return true;
    },
    [setActiveBoth],
  );

  const renameSession = useCallback((id: string, title: string) => {
    const clean = title.trim();
    if (!clean) return;
    const now = new Date().toISOString();
    const current = activeRef.current;
    if (current && current.id === id) {
      const next = { ...current, title: clean, updatedAt: now };
      setActiveBoth(next);
    }
    const exists = historyRef.current.some((session) => session.id === id);
    if (exists) {
      const next = historyRef.current.map((session) => (session.id === id ? { ...session, title: clean, updatedAt: now } : session));
      historyRef.current = next;
      setHistory(next);
      persistHistory(next);
    }
  }, [setActiveBoth]);

  const deleteSession = useCallback((id: string) => {
    const current = activeRef.current;
    if (current && current.id === id) {
      if (isRunningStatus(current.status)) {
        toastRef.current({ tone: "warning", title: "Turn is running", message: "Stop the current turn before deleting this session." });
        return;
      }
      setActiveBoth(null);
      setUiRequests([]);
      uiRequestsRef.current = [];
      setWaitingMessage(null);
    }
    const next = historyRef.current.filter((session) => session.id !== id);
    historyRef.current = next;
    setHistory(next);
    persistHistory(next);
  }, [setActiveBoth]);

  const deleteHistory = useCallback((id: string) => {
    deleteSession(id);
  }, [deleteSession]);

  const clearHistory = useCallback(() => {
    historyRef.current = [];
    setHistory([]);
    persistHistory([]);
  }, []);

  return useMemo(
    () => ({
      active,
      history,
      uiRequests,
      waitingMessage,
      sendTurn,
      stopTurn,
      respondUiRequest,
      newSession,
      openSession,
      renameSession,
      deleteSession,
      deleteHistory,
      clearHistory,
    }),
    [active, history, uiRequests, waitingMessage, sendTurn, stopTurn, respondUiRequest, newSession, openSession, renameSession, deleteSession, deleteHistory, clearHistory],
  );
}

export function sessionSummary(session: SessionRecord): string {
  if (session.result?.summary) return truncate(session.result.summary, 160);
  const lastAssistant = [...session.messages].reverse().find((message) => message.role === "assistant");
  if (lastAssistant) return truncate(lastAssistant.content.replace(/\s+/g, " "), 160);
  if (session.error) return truncate(session.error.message, 160);
  return truncate(session.title, 160);
}
