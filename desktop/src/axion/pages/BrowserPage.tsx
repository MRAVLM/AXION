import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  ExternalLink,
  Globe,
  Info,
  Lock,
  MonitorUp,
  Play,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Square,
  XCircle,
} from "lucide-react";
import { call, normalizeBridgeError } from "../bridge";
import { ConfirmDialog } from "../components/Modal";
import { Badge, Button, EmptyState, Notice, SectionHeader, Spinner, cx } from "../components/ui";
import { formatDateTime, relativeTime } from "../text";
import type {
  BrowserLaunchResult,
  BrowserStatus,
  ChatDiagnosticsResult,
  HostStatus,
  Toast,
  WorkspaceInfo,
} from "../types";

interface BrowserPageProps {
  workspace: WorkspaceInfo | null;
  host: HostStatus | null;
  running: boolean;
  pushToast: (toast: Omit<Toast, "id">) => void;
  onOpenSettings: () => void;
  onOpenDoctor: () => void;
  onOpenProjects: () => void;
  onOpenBrowse: () => void;
}

export function BrowserPage({ workspace, host, running, pushToast, onOpenSettings, onOpenDoctor, onOpenProjects, onOpenBrowse }: BrowserPageProps) {
  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [launchResult, setLaunchResult] = useState<BrowserLaunchResult | null>(null);
  const [diagnostics, setDiagnostics] = useState<ChatDiagnosticsResult | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const seq = useRef(0);
  const mounted = useRef(true);
  const workspacePath = workspace?.path ?? null;
  const hostReady = Boolean(host?.running);
  const canLaunch = Boolean(host?.probe?.capabilities.browserLaunch);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    if (!workspacePath || !hostReady) {
      setStatus(null);
      return;
    }
    const requestId = ++seq.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const next = await call<BrowserStatus>("browser.status", { path: workspacePath });
      if (mounted.current && requestId === seq.current) setStatus(next);
    } catch (caught) {
      if (mounted.current && requestId === seq.current) {
        setError(normalizeBridgeError(caught).message);
        setStatus(null);
      }
    } finally {
      if (mounted.current && requestId === seq.current) setLoading(false);
    }
  }, [hostReady, workspacePath]);

  useEffect(() => {
    setLaunchResult(null);
    setDiagnostics(null);
    setDiagError(null);
    setError(null);
    void refresh();
  }, [refresh]);

  const runAction = async (action: "launch" | "show" | "hide" | "close") => {
    if (!workspacePath) return;
    setBusyAction(action);
    try {
      if (action === "launch") {
        const result = await call<BrowserLaunchResult>("browser.launch", { path: workspacePath });
        if (!mounted.current) return;
        setLaunchResult(result);
        pushToast({ tone: result.connected ? "success" : "warning", title: result.connected ? "Browser connected" : "Browser launched, not yet verified", message: result.note });
      } else {
        const result = await call<{ action: string; ok: boolean; message: string }>(`browser.${action}` as "browser.show" | "browser.hide" | "browser.close", { path: workspacePath });
        if (!mounted.current) return;
        pushToast({ tone: result.ok ? "success" : "warning", title: `Browser ${action}`, message: result.message });
      }
      await refresh(true);
    } catch (caught) {
      const bridgeError = normalizeBridgeError(caught);
      pushToast({ tone: "error", title: `Browser ${action} failed`, message: bridgeError.message });
    } finally {
      if (mounted.current) setBusyAction(null);
    }
  };

  const runDiagnostics = async () => {
    if (!workspacePath) return;
    setDiagBusy(true);
    setDiagError(null);
    try {
      const result = await call<ChatDiagnosticsResult>("diagnostics.chat", { path: workspacePath });
      if (mounted.current) setDiagnostics(result);
    } catch (caught) {
      if (mounted.current) setDiagError(normalizeBridgeError(caught).message);
    } finally {
      if (mounted.current) setDiagBusy(false);
    }
  };

  const connected = Boolean(status?.connected && status?.verified);
  const verifiedText = !status ? "Unknown" : connected ? "Connected" : status.debugPortOpen ? "Debug port open" : "Not connected";

  return (
    <div className="page browser-page">
      <SectionHeader
        title="Browser"
        description="KeylessAgent talks to your logged-in DeepSeek web chat through a dedicated Chrome instance. AXION diagnoses that connection and never reads browser cookies or tokens."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => void refresh()} disabled={loading || !workspacePath} title="Ask the host to re-check Chrome, the debug port and the dedicated profile">
              {loading ? "Checking…" : "Check connection"}
            </Button>
            <Button variant="primary" icon={Play} onClick={() => void runAction("launch")} disabled={!workspacePath || !canLaunch || busyAction !== null} title={canLaunch ? "Launch the dedicated Chrome profile through KeylessAgent Core" : "This runtime host does not expose browser launch"}>
              {busyAction === "launch" ? "Launching…" : "Launch browser"}
            </Button>
          </>
        }
      />

      {!workspace ? (
        <EmptyState
          icon={Globe}
          title="Open a workspace to inspect the browser"
          message="The browser configuration (debug port, dedicated profile and Chrome path) comes from the workspace's keyless.json through KeylessAgent Core. Open a project to view its real connection status."
          action={
            <div className="btn-row center">
              <Button variant="primary" icon={Globe} onClick={onOpenBrowse}>Open folder</Button>
              <Button variant="secondary" onClick={onOpenProjects}>Projects</Button>
            </div>
          }
        />
      ) : (
        <>
          {!hostReady && (
            <div className="page-notice"><Notice tone="error" icon={AlertTriangle}><strong>Runtime host is offline.</strong> Browser checks cannot run until the KeylessAgent host is connected. <button type="button" className="link-btn" onClick={onOpenDoctor}>Open Doctor</button></Notice></div>
          )}
          {error && (
            <div className="page-notice">
              <Notice tone="error" icon={XCircle}><strong>Browser status check failed.</strong> {error}</Notice>
            </div>
          )}
          {status?.error && (
            <div className="page-notice">
              <Notice tone="warning" icon={AlertTriangle}><strong>KeylessAgent reported a browser warning.</strong> {status.error}</Notice>
            </div>
          )}
          {!canLaunch && hostReady && host?.probe && (
            <div className="page-notice">
              <Notice tone="warning" icon={Info}>This runtime host does not expose browser launch. Start the dedicated Chrome manually, then use <em>Check connection</em>.</Notice>
            </div>
          )}

          <div className="browser-cards">
            <section className="status-card glass-subtle">
              <header className="status-card-head">
                <div className="status-card-icon"><Globe size={18} aria-hidden /></div>
                <div>
                  <h3>Connection</h3>
                  <p>Chrome DevTools port {status?.debugPort ?? "—"}</p>
                </div>
                <span className={cx("conn-badge", connected ? "on" : status?.debugPortOpen ? "warn" : "off")}>
                  {loading && !status ? <Spinner label="Checking connection" /> : connected ? <CheckCircle2 size={14} aria-hidden /> : status?.debugPortOpen ? <AlertTriangle size={14} aria-hidden /> : <CircleSlash size={14} aria-hidden />}
                  {loading && !status ? "Checking…" : verifiedText}
                </span>
              </header>
              {status ? (
                <>
                  <dl className="kv">
                    <div><dt>Host verified</dt><dd>{status.verified ? "Yes, by live probe" : "Probe could not verify the chat page"}</dd></div>
                    <div><dt>Debug port</dt><dd>{status.debugPortOpen ? "Open" : "Closed"}</dd></div>
                    <div><dt>Chrome processes</dt><dd>{status.processCount}</dd></div>
                    <div><dt>Owned by AXION session</dt><dd>{status.ownedByAgent ? "Yes" : "No"}</dd></div>
                    <div><dt>Last checked</dt><dd title={formatDateTime(status.lastCheckedAt)}>{relativeTime(status.lastCheckedAt)} <span className="muted">· {formatDateTime(status.lastCheckedAt)}</span></dd></div>
                  </dl>
                  <p className="card-note">“Connected” is shown only when the host's live probe verifies the browser connection. An open port alone is not treated as connected.</p>
                  <div className="card-actions">
                    {!connected && (
                      <Button size="sm" variant="primary" icon={RotateCw} onClick={() => void runAction("launch")} disabled={!canLaunch || busyAction !== null}>
                        {busyAction === "launch" ? "Launching…" : "Launch & reconnect"}
                      </Button>
                    )}
                    {connected && status.ownedByAgent && (
                      <>
                        <Button size="sm" variant="secondary" icon={MonitorUp} onClick={() => void runAction("show")} disabled={busyAction !== null || running}>Show window</Button>
                        <Button size="sm" variant="secondary" icon={Square} onClick={() => void runAction("hide")} disabled={busyAction !== null || running}>Hide window</Button>
                      </>
                    )}
                    {connected && status.ownedByAgent && (
                      <Button size="sm" variant="danger" icon={XCircle} onClick={() => setConfirmClose(true)} disabled={busyAction !== null || running} title={running ? "Stop the running turn before closing Chrome" : "Close the dedicated Chrome instance owned by this session"}>
                        Close dedicated Chrome
                      </Button>
                    )}
                  </div>
                </>
              ) : (
                <p className="inspector-muted">{loading ? "Checking the browser through the host…" : "No browser status is available. Check the runtime host or try again."}</p>
              )}
            </section>

            <section className="status-card glass-subtle">
              <header className="status-card-head">
                <div className="status-card-icon"><ShieldCheck size={18} aria-hidden /></div>
                <div>
                  <h3>Dedicated profile</h3>
                  <p>Isolated Chrome user data folder</p>
                </div>
                {status && (
                  <span className={cx("conn-badge", status.profileAvailable ? "on" : "off")}>
                    {status.profileAvailable ? <CheckCircle2 size={14} aria-hidden /> : <AlertTriangle size={14} aria-hidden />}
                    {status.profileAvailable ? "Available" : "Not found"}
                  </span>
                )}
              </header>
              {status ? (
                <>
                  <dl className="kv">
                    <div><dt>Profile folder</dt><dd className="mono wrap" title={status.profileDir}>{status.profileDir || "Default KeylessAgent profile"}</dd></div>
                    <div><dt>Profile exists</dt><dd>{status.profileAvailable ? "Yes" : "No — it is created on first launch"}</dd></div>
                  </dl>
                  <p className="card-note"><Lock size={13} aria-hidden /> AXION never opens this folder. Cookies, saved logins and storage stay with Chrome and KeylessAgent Core.</p>
                </>
              ) : (
                <p className="inspector-muted">Profile information appears after a successful status check.</p>
              )}
            </section>

            <section className="status-card glass-subtle">
              <header className="status-card-head">
                <div className="status-card-icon"><Activity size={18} aria-hidden /></div>
                <div>
                  <h3>DeepSeek session</h3>
                  <p>Verification of the logged-in web chat</p>
                </div>
                <span className="conn-badge neutral"><Info size={14} aria-hidden />Not verified</span>
              </header>
              {status ? (
                <>
                  <p className="card-note">{status.deepSeekSessionNote}</p>
                  <div className="card-actions">
                    <Button size="sm" variant="secondary" icon={Activity} onClick={() => void runDiagnostics()} disabled={diagBusy || busyAction !== null}>
                      {diagBusy ? "Checking selectors…" : "Run read-only chat diagnostics"}
                    </Button>
                  </div>
                  <p className="card-note">Read-only selector check. It never sends a message, types into the chat or changes browser state.</p>
                </>
              ) : (
                <p className="inspector-muted">Run a connection check first.</p>
              )}
            </section>

            <section className="status-card glass-subtle">
              <header className="status-card-head">
                <div className="status-card-icon"><Info size={18} aria-hidden /></div>
                <div>
                  <h3>Configuration</h3>
                  <p>From this workspace's keyless.json</p>
                </div>
              </header>
              {status ? (
                <>
                  <dl className="kv">
                    <div><dt>Configured Chrome path</dt><dd className="mono wrap">{status.configuredChromePath || "Auto-detect"}</dd></div>
                    <div><dt>Detected Chrome</dt><dd className="mono wrap">{status.detectedChromePath ?? "Not found"}</dd></div>
                    <div><dt>Auto-launch Chrome</dt><dd>{status.autoLaunchChrome ? "On" : "Off"}</dd></div>
                    <div><dt>Reuse existing tab</dt><dd>{status.reuseExistingTab ? "On" : "Off"}</dd></div>
                    <div><dt>Max turns per chat</dt><dd>{status.maxTurnsPerChat}</dd></div>
                    <div><dt>Reply source</dt><dd>{status.replySource}</dd></div>
                  </dl>
                  <div className="card-actions">
                    <Button size="sm" variant="ghost" icon={ExternalLink} onClick={onOpenSettings}>Browser settings</Button>
                  </div>
                </>
              ) : (
                <p className="inspector-muted">Configuration is read from the workspace through the host.</p>
              )}
            </section>
          </div>

          {launchResult && (
            <section className="browser-result glass-subtle">
              <header>
                <Badge tone={launchResult.connected ? "success" : "warning"}>{launchResult.kind}</Badge>
                <strong>Launch result</strong>
                <span className="muted">{formatDateTime(launchResult.checkedAt)}</span>
              </header>
              <p>{launchResult.note}</p>
              <dl className="detail-grid compact">
                <div><dt>Connected</dt><dd>{launchResult.connected ? "Yes" : "No"}</dd></div>
                <div><dt>Profile available</dt><dd>{launchResult.profileAvailable ? "Yes" : "No"}</dd></div>
                <div><dt>Process launched by this call</dt><dd>{launchResult.launchedProcess ? `PID ${launchResult.launchedProcessId || "—"}` : "No"}</dd></div>
                <div><dt>Page</dt><dd className="wrap">{launchResult.pageUrl ?? "No chat page URL reported"}</dd></div>
              </dl>
            </section>
          )}

          <section className="browser-diagnostics glass-subtle">
            <header className="browser-section-head">
              <div>
                <h3>Chat diagnostics</h3>
                <p>Real selector-readiness report from KeylessAgent Core. No message is sent and no chat input is modified.</p>
              </div>
              <Button variant="secondary" icon={RefreshCw} onClick={() => void runDiagnostics()} disabled={diagBusy || !status || busyAction !== null}>
                {diagBusy ? "Running…" : "Run diagnostics"}
              </Button>
            </header>
            {diagError && <Notice tone="error" icon={XCircle}><strong>Diagnostics failed.</strong> {diagError}</Notice>}
            {!diagnostics && !diagError && (
              <p className="inspector-muted">{diagBusy ? "Running a read-only selector check through the Core browser bridge…" : "No diagnostics have been run for this session yet."}</p>
            )}
            {diagnostics && (
              <>
                <div className="diag-summary">
                  <div className="diag-summary-item"><span>Page URL</span><strong className="mono wrap">{diagnostics.report.pageUrl || "—"}</strong></div>
                  <div className="diag-summary-item"><span>Logged in</span>{diagnostics.report.loggedIn ? <Badge tone="success"><CheckCircle2 size={12} aria-hidden />Chat detected</Badge> : <Badge tone="warning"><AlertTriangle size={12} aria-hidden />Not detected</Badge>}</div>
                  <div className="diag-summary-item"><span>DeepThink pressed</span><strong>{diagnostics.report.deepThinkPressed ?? "Not found"}</strong></div>
                  <div className="diag-summary-item"><span>Search pressed</span><strong>{diagnostics.report.searchPressed ?? "Not found"}</strong></div>
                  <div className="diag-summary-item"><span>Input accepts text</span>{diagnostics.report.inputAcceptsText ? <Badge tone="success">Yes</Badge> : <Badge tone="warning">No</Badge>}</div>
                  <div className="diag-summary-item"><span>Required selectors</span>{diagnostics.report.allRequiredMatched ? <Badge tone="success">All matched</Badge> : <Badge tone="warning">Incomplete</Badge>}</div>
                </div>
                <div className="diag-table-wrap">
                  <table className="diag-table">
                    <thead>
                      <tr><th>Selector</th><th>Status</th><th>Matches</th><th>Fallback index</th><th>Detail</th></tr>
                    </thead>
                    <tbody>
                      {diagnostics.report.checks.map((check) => (
                        <tr key={check.key}>
                          <td className="mono">{check.key}</td>
                          <td>
                            <Badge tone={check.status === "Matched" ? "success" : check.status === "NotFound" ? "error" : "neutral"}>{check.status}</Badge>
                          </td>
                          <td>{check.matchCount}</td>
                          <td>{check.fallbackIndex >= 0 ? check.fallbackIndex : "—"}</td>
                          <td>{check.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {diagnostics.report.capturedFiles.length > 0 && (
                  <p className="card-note">Captured files reported by Core: <span className="mono">{diagnostics.report.capturedFiles.join(", ")}</span></p>
                )}
                <p className="card-note"><Info size={13} aria-hidden /> {diagnostics.note} · Checked {formatDateTime(diagnostics.checkedAt)}</p>
              </>
            )}
          </section>

          <p className="page-footnote">
            AXION does not provide a DeepSeek API client and does not read browser cookies, passwords, session tokens or local storage. If the chat session is logged out, sign in inside the dedicated Chrome window yourself.
          </p>
        </>
      )}

      <ConfirmDialog
        open={confirmClose}
        title="Close the dedicated Chrome?"
        message="KeylessAgent will lose its browser connection and the current DeepSeek chat tab will close. Any turn in progress must be stopped first."
        confirmLabel="Close Chrome"
        tone="danger"
        busy={busyAction === "close"}
        onCancel={() => setConfirmClose(false)}
        onConfirm={() => {
          setConfirmClose(false);
          void runAction("close");
        }}
      />
    </div>
  );
}
