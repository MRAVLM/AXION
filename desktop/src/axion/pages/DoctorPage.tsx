import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Cpu,
  Globe,
  Info,
  RefreshCw,
  RotateCw,
  ServerCog,
  ShieldAlert,
  Stethoscope,
  XCircle,
} from "lucide-react";
import { call, normalizeBridgeError } from "../bridge";
import { Badge, Button, EmptyState, Notice, SectionHeader, Spinner, cx } from "../components/ui";
import { formatDateTime, relativeTime } from "../text";
import type { CheckStatus, DoctorResult, HostStatus, Toast, WorkspaceInfo } from "../types";

interface DoctorPageProps {
  workspace: WorkspaceInfo | null;
  host: HostStatus | null;
  running: boolean;
  pushToast: (toast: Omit<Toast, "id">) => void;
  onRestartHost: () => Promise<void>;
  onOpenBrowser: () => void;
  onOpenSettings: () => void;
  onOpenProjects: () => void;
  onOpenBrowse: () => void;
}

const CHECK_META: Record<CheckStatus, { label: string; tone: "success" | "warning" | "error" | "neutral"; icon: typeof CheckCircle2 }> = {
  passed: { label: "Passed", tone: "success", icon: CheckCircle2 },
  warning: { label: "Warning", tone: "warning", icon: AlertTriangle },
  failed: { label: "Failed", tone: "error", icon: XCircle },
  not_checked: { label: "Not checked", tone: "neutral", icon: Circle },
};

export function DoctorPage({ workspace, host, running, pushToast, onRestartHost, onOpenBrowser, onOpenSettings, onOpenProjects, onOpenBrowse }: DoctorPageProps) {
  const [result, setResult] = useState<DoctorResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const mounted = useRef(true);
  const seq = useRef(0);
  const workspacePath = workspace?.path ?? null;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const recheck = useCallback(async () => {
    const requestId = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const next = await call<DoctorResult>("diagnostics.system", workspacePath ? { path: workspacePath } : {});
      if (mounted.current && requestId === seq.current) setResult(next);
    } catch (caught) {
      if (mounted.current && requestId === seq.current) setError(normalizeBridgeError(caught).message);
    } finally {
      if (mounted.current && requestId === seq.current) setLoading(false);
    }
  }, [workspacePath]);

  useEffect(() => {
    void recheck();
  }, [recheck, host?.running]);

  const restart = async () => {
    if (running) return;
    setRestarting(true);
    try {
      await onRestartHost();
      pushToast({ tone: "success", title: "Runtime restart requested", message: "Refreshing system checks…" });
      await recheck();
    } finally {
      if (mounted.current) setRestarting(false);
    }
  };

  const hostConnected = Boolean(host?.running);
  const counts = result ? { passed: result.passed, warnings: result.warnings, failed: result.failed } : { passed: 0, warnings: 0, failed: 0 };

  return (
    <div className="page doctor-page">
      <SectionHeader
        title="Doctor"
        description="Live checks of the AXION runtime, KeylessAgent Core, Git, tools, workspace access and Chrome. Results come only from real host checks."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => void recheck()} disabled={loading} title="Run all system checks again">
              {loading ? "Checking…" : "Recheck"}
            </Button>
            <Button variant="secondary" icon={RotateCw} onClick={() => void restart()} disabled={restarting || running} title={running ? "Stop the running turn before restarting the host" : "Restart the .NET runtime host process"}>
              {restarting ? "Restarting…" : "Restart runtime host"}
            </Button>
          </>
        }
      />

      {!hostConnected && host && (
        <div className="page-notice">
          <Notice tone="error" icon={ShieldAlert}>
            <strong>Runtime host is offline.</strong> {host.error ?? "The .NET host process is not running."} {host.hostPath ? `Expected host: ${host.hostPath}` : "Run npm run engine:publish and npm run tauri dev to rebuild the host on this machine."}
          </Notice>
        </div>
      )}

      <div className="doctor-summary">
        <div className="doctor-count pass"><CheckCircle2 size={18} aria-hidden /><div><strong>{counts.passed}</strong><span>Passed</span></div></div>
        <div className="doctor-count warn"><AlertTriangle size={18} aria-hidden /><div><strong>{counts.warnings}</strong><span>Warnings</span></div></div>
        <div className="doctor-count fail"><XCircle size={18} aria-hidden /><div><strong>{counts.failed}</strong><span>Failed</span></div></div>
        <div className="doctor-summary-meta">
          {loading && !result ? (
            <span className="loading-inline"><Spinner label="Running checks" /> Running system checks…</span>
          ) : result ? (
            <>
              <span>Checked {relativeTime(result.checkedAt)}</span>
              <span className="muted">{formatDateTime(result.checkedAt)}</span>
            </>
          ) : (
            <span>Not checked yet</span>
          )}
        </div>
      </div>

      {error && (
        <div className="page-notice">
          <Notice tone="error" icon={XCircle}><strong>System diagnostics failed.</strong> {error}</Notice>
        </div>
      )}

      {result && (
        <div className="doctor-layout">
          <section className="doctor-checks glass-subtle" aria-label="System checks">
            <header className="browser-section-head">
              <div><h3>System checks</h3><p>Each row is produced by the .NET host or the Rust runtime on this computer.</p></div>
            </header>
            <ul className="check-list">
              {result.checks.map((check) => {
                const meta = CHECK_META[check.status] ?? CHECK_META.not_checked;
                const Icon = meta.icon;
                return (
                  <li key={check.id} className={cx("check-row", `check-${check.status}`)} data-check={check.id}>
                    <span className={cx("check-icon", `tone-${meta.tone}`)}><Icon size={17} aria-hidden /></span>
                    <div className="check-copy">
                      <div className="check-title"><strong>{check.label}</strong><Badge tone={meta.tone}>{meta.label}</Badge></div>
                      <p>{check.detail}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="doctor-side">
            <section className="doctor-card glass-subtle">
              <header className="doctor-card-head"><ServerCog size={16} aria-hidden /><h3>Runtime host</h3><Badge tone={hostConnected ? "success" : "error"}>{hostConnected ? "Connected" : "Offline"}</Badge></header>
              <dl className="kv">
                <div><dt>Phase</dt><dd>{host?.phase ?? "—"}</dd></div>
                <div><dt>Host binary</dt><dd className="mono wrap">{host?.hostPath ?? "Not located"}</dd></div>
                <div><dt>Runtime</dt><dd>{host?.runtime ?? "—"}</dd></div>
                <div><dt>Protocol</dt><dd className="mono">v{host?.protocolVersion ?? "1"}</dd></div>
                {result.host && (
                  <>
                    <div><dt>Host version</dt><dd className="mono">{result.host.hostVersion}</dd></div>
                    <div><dt>.NET runtime</dt><dd className="mono">{result.host.dotnetVersion} · {result.host.architecture}{result.host.is64Bit === false ? " (32-bit)" : ""}</dd></div>
                    <div><dt>KeylessAgent Core</dt><dd>{result.host.engine} {result.host.engineVersion}</dd></div>
                    <div><dt>Operating system</dt><dd>{result.host.os}</dd></div>
                    <div><dt>Host process</dt><dd className="mono">PID {result.host.processId}</dd></div>
                  </>
                )}
              </dl>
              {host?.error && <Notice tone="error" icon={XCircle}>{host.error}</Notice>}
              {host?.stderrTail && host.stderrTail.length > 0 && (
                <details className="stderr-details">
                  <summary>Host stderr tail ({host.stderrTail.length} lines)</summary>
                  <pre>{host.stderrTail.join("\n")}</pre>
                  <p className="field-hint">Diagnostic output only. AXION keeps the tail bounded and never writes it to logs automatically.</p>
                </details>
              )}
            </section>

            {result.host && (
              <section className="doctor-card glass-subtle">
                <header className="doctor-card-head"><Cpu size={16} aria-hidden /><h3>Engine capabilities</h3></header>
                <ul className="cap-list">
                  <li><span>Real KeylessAgent loop</span><Badge tone={result.host.capabilities.realAgentLoop ? "success" : "error"}>{result.host.capabilities.realAgentLoop ? "Yes" : "No"}</Badge></li>
                  <li><span>Fake chat engine</span><Badge tone={result.host.capabilities.fakeChat ? "error" : "neutral"}>{result.host.capabilities.fakeChat ? "Reported" : "No"}</Badge></li>
                  <li><span>Approval callbacks</span><Badge tone={result.host.capabilities.approvalCallbacks ? "success" : "warning"}>{result.host.capabilities.approvalCallbacks ? "Yes" : "No"}</Badge></li>
                  <li><span>Choice callbacks</span><Badge tone={result.host.capabilities.choices ? "success" : "warning"}>{result.host.capabilities.choices ? "Yes" : "No"}</Badge></li>
                  <li><span>Dry run</span><Badge tone={result.host.capabilities.dryRun ? "success" : "warning"}>{result.host.capabilities.dryRun ? "Yes" : "No"}</Badge></li>
                  <li><span>Execution pace</span><Badge tone={result.host.capabilities.pace ? "success" : "warning"}>{result.host.capabilities.pace ? "Yes" : "No"}</Badge></li>
                  <li><span>Undo / backups</span><Badge tone={result.host.capabilities.undoBackup ? "success" : "warning"}>{result.host.capabilities.undoBackup ? "Yes" : "No"}</Badge></li>
                  <li><span>Browser launch</span><Badge tone={result.host.capabilities.browserLaunch ? "success" : "warning"}>{result.host.capabilities.browserLaunch ? "Yes" : "No"}</Badge></li>
                  <li><span>File attachments</span><Badge tone={result.host.capabilities.attachments ? "success" : "neutral"}>{result.host.capabilities.attachments ? "Yes" : "Not exposed"}</Badge></li>
                  <li><span>Streaming reply</span><Badge tone={result.host.capabilities.streamingReply ? "success" : "neutral"}>{result.host.capabilities.streamingReply ? "Yes" : "Not exposed"}</Badge></li>
                  <li><span>Engine session history</span><Badge tone={result.host.capabilities.sessionHistoryFromEngine ? "success" : "neutral"}>{result.host.capabilities.sessionHistoryFromEngine ? "Yes" : "Local AXION history"}</Badge></li>
                </ul>
              </section>
            )}

            <section className="doctor-card glass-subtle">
              <header className="doctor-card-head"><Globe size={16} aria-hidden /><h3>Tools detected</h3></header>
              {result.tools.length === 0 ? (
                <p className="inspector-muted">No tool probes were returned for this workspace.</p>
              ) : (
                <ul className="tool-list">
                  {result.tools.map((tool) => (
                    <li key={tool.tool}>
                      <div><strong className="mono">{tool.tool}</strong><span>{tool.version || tool.command || "not found"}</span></div>
                      <Badge tone={tool.state === "available" ? "success" : tool.state === "missing" ? "warning" : "neutral"}>{tool.state}</Badge>
                    </li>
                  ))}
                </ul>
              )}
              <p className="card-note"><Info size={13} aria-hidden /> Missing tools only matter when the agent needs them. KeylessAgent Core decides which commands it can run.</p>
              <div className="card-actions">
                <Button size="sm" variant="secondary" icon={Globe} onClick={onOpenBrowser}>Browser diagnostics</Button>
                <Button size="sm" variant="ghost" onClick={onOpenSettings}>Settings</Button>
              </div>
            </section>
          </div>
        </div>
      )}

      {!result && !error && (
        <EmptyState
          icon={Stethoscope}
          title={loading ? "Running real checks…" : "No diagnostic report yet"}
          message="Recheck queries the .NET host for the runtime, KeylessAgent Core, tools, Git, workspace permissions, browser profile and app storage."
          action={<Button variant="primary" icon={RefreshCw} onClick={() => void recheck()} disabled={loading}>Recheck</Button>}
        />
      )}

      {!workspace && (
        <div className="doctor-no-workspace glass-subtle">
          <div>
            <strong>No workspace is open.</strong>
            <span>System checks cover the runtime only. Open a project to check workspace permissions, Git, tools and backups.</span>
          </div>
          <Button variant="secondary" size="sm" onClick={onOpenBrowse}>Open folder</Button>
          <Button variant="ghost" size="sm" onClick={onOpenProjects}>Projects</Button>
        </div>
      )}
    </div>
  );
}
