import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  Cpu,
  DatabaseBackup,
  FolderGit2,
  Globe,
  HardDrive,
  Info,
  Languages,
  LayoutGrid,
  Palette,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Type,
  Wrench,
} from "lucide-react";
import { call, normalizeBridgeError } from "../bridge";
import { Badge, Button, Notice, SectionHeader, Segmented, Toggle, cx } from "../components/ui";
import { ACCENTS, ACCENT_ORDER, STATUS_ACCENT, STATUS_LABEL } from "../theme";
import type {
  AccentId,
  AgentStatus,
  ApprovalMode,
  AxionSettings,
  HostStatus,
  KeylessConfig,
  Pace,
  Toast,
  WorkspaceInfo,
} from "../types";

type SettingsSection = "general" | "appearance" | "agent" | "workspace" | "browser" | "security" | "advanced";

const SECTIONS: Array<{ id: SettingsSection; label: string; icon: typeof Settings2 }> = [
  { id: "general", label: "General", icon: SlidersHorizontal },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "agent", label: "Agent", icon: Cpu },
  { id: "workspace", label: "Workspace", icon: FolderGit2 },
  { id: "browser", label: "Browser", icon: Globe },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "advanced", label: "Advanced", icon: Wrench },
];

export const APP_VERSION = "1.0.0";

interface SettingsPageProps {
  settings: AxionSettings;
  update: (patch: Partial<AxionSettings>) => void;
  workspace: WorkspaceInfo | null;
  host: HostStatus | null;
  accent: AccentId;
  agentStatus: AgentStatus;
  running: boolean;
  pushToast: (toast: Omit<Toast, "id">) => void;
  onWorkspaceRefresh: (quiet?: boolean) => Promise<void>;
  onUndoLatest: () => void;
  onRequestReset: () => void;
  onRestartHost: () => Promise<void>;
  onOpenDoctor: () => void;
  onOpenBrowser: () => void;
  onOpenAbout: () => void;
}

function Row({ title, description, children, stack = false }: { title: string; description?: string; children: ReactNode; stack?: boolean }) {
  return (
    <div className={cx("setting-row", stack && "stack")}>
      <div className="setting-copy">
        <strong>{title}</strong>
        {description && <p>{description}</p>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function ChipList({ items, tone = "neutral" }: { items: string[]; tone?: "neutral" | "accent" | "warning" | "error" }) {
  if (items.length === 0) return <span className="inspector-muted">None configured</span>;
  return (
    <div className="chip-list">
      {items.map((item) => <Badge key={item} tone={tone}>{item}</Badge>)}
    </div>
  );
}

export function SettingsPage({
  settings,
  update,
  workspace,
  host,
  accent,
  agentStatus,
  running,
  pushToast,
  onWorkspaceRefresh,
  onUndoLatest,
  onRequestReset,
  onRestartHost,
  onOpenDoctor,
  onOpenBrowser,
  onOpenAbout,
}: SettingsPageProps) {
  const [section, setSection] = useState<SettingsSection>("general");
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(workspace?.config.mode ?? "Ask");
  const [modeBusy, setModeBusy] = useState(false);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [chromeDraft, setChromeDraft] = useState(settings.browserChromePath);
  const [autoDraft, setAutoDraft] = useState(settings.browserAutoLaunch);
  const [reuseDraft, setReuseDraft] = useState(settings.browserReuseTab);

  useEffect(() => {
    if (workspace) setApprovalMode(workspace.config.mode);
  }, [workspace?.path, workspace?.config.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setChromeDraft(settings.browserChromePath);
    setAutoDraft(settings.browserAutoLaunch);
    setReuseDraft(settings.browserReuseTab);
  }, [settings.browserChromePath, settings.browserAutoLaunch, settings.browserReuseTab]);

  const applyApprovalMode = async () => {
    if (!workspace) return;
    setModeBusy(true);
    try {
      await call<KeylessConfig>("config.set_approval_mode", { path: workspace.path, mode: approvalMode });
      pushToast({ tone: "success", title: "Approval mode saved", message: `keyless.json in ${workspace.name} now uses ${approvalMode}. Protected branches remain enforced by Core.` });
      await onWorkspaceRefresh(true);
    } catch (caught) {
      pushToast({ tone: "error", title: "Could not save approval mode", message: normalizeBridgeError(caught).message });
    } finally {
      setModeBusy(false);
    }
  };

  const applyBrowserOptions = async () => {
    if (!workspace) return;
    setBrowserBusy(true);
    try {
      await call<KeylessConfig>("config.set_browser", {
        path: workspace.path,
        chromePath: chromeDraft,
        autoLaunchChrome: autoDraft,
        reuseExistingTab: reuseDraft,
      });
      update({ browserChromePath: chromeDraft, browserAutoLaunch: autoDraft, browserReuseTab: reuseDraft });
      pushToast({ tone: "success", title: "Browser options saved", message: "The workspace keyless.json was updated through KeylessAgent Core." });
      await onWorkspaceRefresh(true);
    } catch (caught) {
      pushToast({ tone: "error", title: "Could not save browser options", message: normalizeBridgeError(caught).message });
    } finally {
      setBrowserBusy(false);
    }
  };

  const restartHost = async () => {
    setRestarting(true);
    try {
      await onRestartHost();
      pushToast({ tone: "success", title: "Runtime host restarted" });
    } finally {
      setRestarting(false);
    }
  };

  const config = workspace?.config ?? null;

  return (
    <div className="page settings-page">
      <SectionHeader title="Settings" description="UI preferences are stored locally. Engine configuration is written to the open workspace's keyless.json through KeylessAgent Core." />

      <div className="settings-layout">
        <nav className="settings-nav glass-subtle" aria-label="Settings sections">
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} type="button" className={cx("settings-nav-item", section === item.id && "active")} aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)}>
                <Icon size={16} strokeWidth={1.85} aria-hidden />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="settings-content glass-subtle">
          {section === "general" && (
            <section className="settings-section" aria-label="General settings">
              <h3>General</h3>
              <Row title="Language" description="Controls AXION's document direction and Unicode handling. Messages also auto-detect Persian or English text when set to Auto.">
                <div className="select-with-icon"><Languages size={15} aria-hidden /><select className="input select" value={settings.language} onChange={(event) => update({ language: event.target.value as AxionSettings["language"] })} aria-label="Language">
                  <option value="auto">Auto-detect</option>
                  <option value="en">English (LTR)</option>
                  <option value="fa">فارسی (RTL)</option>
                </select></div>
              </Row>
              <Row title="Startup behavior" description="What AXION opens after the runtime host connects.">
                <Segmented<AxionSettings["startup"]>
                  ariaLabel="Startup behavior"
                  value={settings.startup}
                  onChange={(startup) => update({ startup })}
                  options={[{ value: "last", label: "Last workspace" }, { value: "projects", label: "Projects page" }]}
                />
              </Row>
              <Row title="UI density" description="Balanced density is the fixed design default. Compact tightens spacing for smaller screens.">
                <Segmented<AxionSettings["density"]>
                  ariaLabel="UI density"
                  value={settings.density}
                  onChange={(density) => update({ density })}
                  options={[{ value: "comfortable", label: "Balanced", icon: LayoutGrid }, { value: "compact", label: "Compact", icon: LayoutGrid }]}
                />
              </Row>
              <Row title="Reduce motion" description="Removes transition, pulse and ambient motion while keeping every control usable.">
                <Toggle checked={settings.reduceMotion} onChange={(reduceMotion) => update({ reduceMotion })} label="Reduce motion" description="Also follows the system prefers-reduced-motion setting." />
              </Row>
              <Row title="Performance mode" description="Disables glass blur and decorative effects, shortens transitions and reduces shadow work. Core functionality is unchanged.">
                <Toggle checked={settings.performanceMode} onChange={(performanceMode) => update({ performanceMode })} label="Performance mode" description="Recommended on software-rendered or remote desktops." />
              </Row>
              <Notice tone="info" icon={Info}>
                Window dragging, native window controls and fullscreen are handled by Tauri. AXION never simulates window chrome.
              </Notice>
            </section>
          )}

          {section === "appearance" && (
            <section className="settings-section" aria-label="Appearance settings">
              <h3>Appearance</h3>
              <Row title="Theme mode" description="Dynamic Ambient follows the real agent state through the Ambient Theme Engine. Fixed Accent keeps one color.">
                <Segmented<AxionSettings["themeMode"]>
                  ariaLabel="Theme mode"
                  value={settings.themeMode}
                  onChange={(themeMode) => update({ themeMode })}
                  options={[{ value: "ambient", label: "Dynamic Ambient", icon: Sparkles }, { value: "fixed", label: "Fixed Accent", icon: Palette }]}
                />
              </Row>
              <Row title="Accent color" description="Used in Fixed Accent mode. Choosing a swatch switches to Fixed Accent; switch back to Dynamic Ambient at any time." stack>
                <div className="accent-grid" role="radiogroup" aria-label="Accent color">
                  {ACCENT_ORDER.map((id) => {
                    const def = ACCENTS[id];
                    const selected = settings.themeMode === "fixed" && settings.accent === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={cx("accent-option", selected && "selected")}
                        onClick={() => update({ accent: id, themeMode: "fixed" })}
                        title={`${def.label} ${def.hex} — ${def.description}`}
                      >
                        <span className="accent-dot" style={{ background: def.hex } as CSSProperties}>{selected && <Check size={13} aria-hidden />}</span>
                        <span className="accent-option-copy"><strong>{def.label}</strong><small>{def.hex}</small></span>
                      </button>
                    );
                  })}
                </div>
              </Row>
              <Row title="Ambient state mapping" description="Each real agent state maps to one accent. The current state is highlighted." stack>
                <div className="ambient-table">
                  {(Object.keys(STATUS_ACCENT) as AgentStatus[]).map((status) => {
                    const accentId = STATUS_ACCENT[status];
                    const def = ACCENTS[accentId];
                    return (
                      <div key={status} className={cx("ambient-row", status === agentStatus && "current")} title={`${STATUS_LABEL[status]} → ${def.label}`}>
                        <span className="ambient-swatch" style={{ background: def.hex } as CSSProperties} />
                        <span className="ambient-state">{STATUS_LABEL[status]}</span>
                        <span className="ambient-name">{def.label} <code>{def.hex}</code></span>
                        {status === agentStatus && <Badge tone="accent">Now</Badge>}
                      </div>
                    );
                  })}
                </div>
                <p className="field-hint">Status colors use the same accents: success #62C99B, warning #E8B96C, error #D87580, info #61A9E8. The active accent is <strong style={{ color: ACCENTS[accent].hex } as CSSProperties}>{ACCENTS[accent].label}</strong> right now.</p>
              </Row>
              <Row title="Glass intensity" description="Subtle Glass is the fixed design configuration: restrained blur on floating panels only, opaque surfaces for content.">
                <Badge tone="accent">Subtle · fixed</Badge>
              </Row>
              <Row title="Glass surfaces" description="Turns translucent panels into solid surfaces. Main workspaces stay readable either way.">
                <Toggle checked={settings.glass} onChange={(glass) => update({ glass })} label="Glass surfaces" description="Disable for maximum contrast on low-end GPUs." />
              </Row>
              <Row title="Motion" description="Fluid motion is the design default: 120–400 ms CSS transitions using the fluid easing curve.">
                <div className="setting-stack">
                  <Toggle checked={settings.reduceMotion} onChange={(reduceMotion) => update({ reduceMotion })} label="Reduce motion" />
                  <Toggle checked={settings.performanceMode} onChange={(performanceMode) => update({ performanceMode })} label="Performance mode" />
                </div>
              </Row>
              <Row title="Font size" description="Scales the interface base size. Code blocks and the layout grid keep their own proportions.">
                <div className="range-control">
                  <Type size={14} aria-hidden />
                  <input type="range" min={12} max={18} step={1} value={settings.fontSize} onChange={(event) => update({ fontSize: Number(event.target.value) })} aria-label="Font size" />
                  <span className="range-value">{settings.fontSize}px</span>
                </div>
              </Row>
              <Row title="Typographic scale" description="Primary typeface Inter, code typeface JetBrains Mono. Both are bundled with the app; no network fonts are loaded.">
                <div className="type-sample"><span className="sample-sans">Inter — Engineer for intelligence</span><span className="sample-mono">const accent = resolve(state);</span></div>
              </Row>
            </section>
          )}

          {section === "agent" && (
            <section className="settings-section" aria-label="Agent settings">
              <h3>Agent</h3>
              <Notice tone="info" icon={ShieldCheck}>
                AXION does not run commands itself. Every request goes to KeylessAgent Core, which enforces approval modes, command policies, protected branches and workspace boundaries.
              </Notice>
              <Row title="Approval mode" description="Stored in the workspace's keyless.json by Core. Ask is the safest; AutoSafe skips confirmations only for commands Core classifies as safe; Auto confirms everything Core would otherwise ask about." stack>
                <div className="approval-mode-row">
                  <select className="input select" value={approvalMode} onChange={(event) => setApprovalMode(event.target.value as ApprovalMode)} aria-label="Approval mode" disabled={!workspace || modeBusy}>
                    <option value="Ask">Ask — confirm each risky operation</option>
                    <option value="AutoSafe">AutoSafe — auto-approve safe commands only</option>
                    <option value="Auto">Auto — auto-approve all Core prompts</option>
                  </select>
                  <Button variant="secondary" icon={modeBusy ? undefined : Check} onClick={() => void applyApprovalMode()} disabled={!workspace || modeBusy || approvalMode === workspace?.config.mode}>
                    {modeBusy ? "Saving…" : "Apply to workspace"}
                  </Button>
                </div>
                {!workspace ? <p className="field-hint">Open a workspace to change its approval mode.</p> : <p className="field-hint">Current workspace mode: <strong>{workspace.config.mode}</strong>. {approvalMode === "Auto" && <span className="warn-text"><AlertTriangle size={12} aria-hidden /> Auto removes Core's confirmation prompts; use it only in trusted repositories.</span>}</p>}
              </Row>
              <Row title="Default execution pace" description="Preset for new turns. Each turn's pace can still be changed in the composer.">
                <Segmented<Pace>
                  ariaLabel="Default execution pace"
                  value={settings.defaultPace}
                  onChange={(defaultPace) => update({ defaultPace })}
                  options={[{ value: "Step", label: "Step" }, { value: "Balanced", label: "Balanced" }, { value: "Batch", label: "Batch" }]}
                />
              </Row>
              <Row title="Dry run by default" description="New turns start with Dry run on: Core previews actions without applying workspace changes or running commands.">
                <Toggle checked={settings.dryRunDefault} onChange={(dryRunDefault) => update({ dryRunDefault })} label="Dry run by default" />
              </Row>
              <Row title="Verbose turn diagnostics" description="Asks the host to include extra diagnostic output in turn results when Core supports it.">
                <Toggle checked={settings.verbose} onChange={(verbose) => update({ verbose })} label="Verbose turn diagnostics" />
              </Row>
              <Row title="Session defaults" description="New sessions start in the open workspace. AXION keeps one live KeylessAgent session per workspace window and records finished sessions in History.">
                <Badge tone="neutral">{settings.startup === "last" ? "Reopen last workspace" : "Start on Projects page"}</Badge>
              </Row>
              {config && (
                <div className="config-readonly">
                  <h4><Terminal size={14} aria-hidden /> Core execution configuration <span className="muted">(read-only from keyless.json)</span></h4>
                  <dl className="detail-grid compact">
                    <div><dt>Max commands per response</dt><dd>{config.limits.maxCommandsPerResponse}</dd></div>
                    <div><dt>Max iterations per turn</dt><dd>{config.limits.maxIterationsPerTurn}</dd></div>
                    <div><dt>Max format retries</dt><dd>{config.limits.maxFormatRetries}</dd></div>
                    <div><dt>Command timeout</dt><dd>{config.commands.timeoutSeconds}s</dd></div>
                    <div><dt>Batch failure mode</dt><dd className="mono">{config.commands.batchFailureMode}</dd></div>
                    <div><dt>Reply source</dt><dd>{config.browser.replySource}</dd></div>
                  </dl>
                </div>
              )}
            </section>
          )}

          {section === "workspace" && (
            <section className="settings-section" aria-label="Workspace settings">
              <h3>Workspace</h3>
              {!workspace && <Notice tone="warning" icon={Info}>No workspace is open. Open a project to view and change its Core configuration.</Notice>}
              <Row title="Default workspace" description="Opened on startup when Startup behavior is Last workspace. Clearing it does not touch any folder on disk." stack>
                <div className="default-workspace-row">
                  <code className={cx("default-workspace-path", !settings.defaultWorkspace && "empty")}>{settings.defaultWorkspace ?? "No default workspace set"}</code>
                  <div className="btn-row">
                    <Button size="sm" variant="secondary" onClick={() => { if (workspace) update({ defaultWorkspace: workspace.path }); }} disabled={!workspace || settings.defaultWorkspace === workspace?.path}>Use current workspace</Button>
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => update({ defaultWorkspace: null })} disabled={!settings.defaultWorkspace}>Clear</Button>
                  </div>
                </div>
              </Row>
              <Row title="Git protection" description="Protected branch patterns are enforced by KeylessAgent Core. AXION does not offer a switch to bypass them." stack>
                {config ? (
                  <div className="config-readonly">
                    <dl className="kv">
                      <div><dt>Branch prefix</dt><dd className="mono">{config.git.branchPrefix || "—"}</dd></div>
                      <div><dt>Auto-init Git</dt><dd>{config.git.autoInit ? "Enabled by Core config" : "Disabled"}</dd></div>
                      <div><dt>Protected branches</dt><dd><ChipList items={config.git.protectedBranchPatterns} tone="warning" /></dd></div>
                    </dl>
                  </div>
                ) : (
                  <span className="inspector-muted">Open a workspace to read its Git protection settings.</span>
                )}
              </Row>
              <Row title="Backup and recovery" description="Core backs up files before applying agent changes. Restoring is destructive and always asks for confirmation." stack>
                {workspace ? (
                  <>
                    <dl className="kv">
                      <div><dt>Backups available</dt><dd>{workspace.backups.count}</dd></div>
                      <div><dt>Latest backup</dt><dd className="mono">{workspace.backups.latest ?? "None"}</dd></div>
                      <div><dt>Backup directory</dt><dd className="mono wrap">{workspace.backups.directory}</dd></div>
                    </dl>
                    <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onUndoLatest} disabled={workspace.backups.count === 0 || running}>Restore latest backup…</Button>
                  </>
                ) : (
                  <span className="inspector-muted">Open a workspace to inspect backups.</span>
                )}
              </Row>
              <Row title="Snapshot configuration" description="Read-only values reported by Core for context attachment." stack>
                {config ? (
                  <dl className="detail-grid compact">
                    <div><dt>First message mode</dt><dd>{config.snapshot.firstMessageMode}</dd></div>
                    <div><dt>Default mode</dt><dd>{config.snapshot.defaultMode}</dd></div>
                    <div><dt>Max context files</dt><dd>{config.snapshot.maxContextFiles}</dd></div>
                    <div><dt>Refresh after each batch</dt><dd>{config.snapshot.refreshAfterEachBatch ? "Yes" : "No"}</dd></div>
                    <div><dt>Attach on feedback</dt><dd>{config.snapshot.attachOnFeedback ? "Yes" : "No"}</dd></div>
                    <div><dt>Mask sensitive lines</dt><dd>{config.snapshot.filter.maskSensitiveLines ? "Yes" : "No"}</dd></div>
                  </dl>
                ) : (
                  <span className="inspector-muted">Open a workspace to read snapshot settings.</span>
                )}
              </Row>
            </section>
          )}

          {section === "browser" && (
            <section className="settings-section" aria-label="Browser settings">
              <h3>Browser</h3>
              <Notice tone="info" icon={Globe}>
                KeylessAgent uses a dedicated Chrome profile for DeepSeek. AXION writes these options to the workspace keyless.json through Core and never reads cookies, passwords or session tokens.
              </Notice>
              <Row title="Chrome location" description="Leave empty for auto-detection. When set, the path must point to an existing Chrome executable; Core validates it before saving." stack>
                <div className="default-workspace-row">
                  <input className="input mono grow" value={chromeDraft} onChange={(event) => setChromeDraft(event.target.value)} placeholder="Auto-detect Chrome (leave empty)" aria-label="Chrome executable path" spellCheck={false} />
                </div>
                <p className="field-hint">{config?.browser.chromePath ? `Workspace currently uses: ${config.browser.chromePath}` : "Workspace currently uses auto-detection."}</p>
              </Row>
              <Row title="Auto-launch Chrome" description="Let Core start the dedicated Chrome with its debug port when no compatible browser is running.">
                <Toggle checked={autoDraft} onChange={setAutoDraft} label="Auto-launch Chrome" />
              </Row>
              <Row title="Reuse existing tab" description="Reuse an already open DeepSeek chat tab in the dedicated profile instead of opening a new one each turn.">
                <Toggle checked={reuseDraft} onChange={setReuseDraft} label="Reuse existing tab" />
              </Row>
              <Row title="Apply browser options" description="Saves Chrome location, auto-launch and tab reuse to the open workspace. Debug port, profile folder, reply source and limits stay managed by keyless.json.">
                <Button variant="primary" icon={browserBusy ? undefined : Check} onClick={() => void applyBrowserOptions()} disabled={!workspace || browserBusy}>
                  {browserBusy ? "Saving…" : "Apply to workspace"}
                </Button>
              </Row>
              {config && (
                <div className="config-readonly">
                  <h4>Read-only browser configuration</h4>
                  <dl className="detail-grid compact">
                    <div><dt>Debug port</dt><dd>{config.browser.chromeDebugPort}</dd></div>
                    <div><dt>Max turns per chat</dt><dd>{config.browser.maxTurnsPerChat}</dd></div>
                    <div><dt>Reply timeout</dt><dd>{config.browser.replyTimeoutSeconds}s</dd></div>
                    <div><dt>Reply source</dt><dd>{config.browser.replySource}</dd></div>
                    <div><dt>DeepThink</dt><dd>{config.browser.enableDeepThink ? "Enabled" : "Disabled"}</dd></div>
                    <div><dt>Search</dt><dd>{config.browser.enableSearch ? "Enabled" : "Disabled"}</dd></div>
                    <div><dt>Window mode</dt><dd>{config.browser.windowMode}</dd></div>
                    <div><dt>Playwright launch</dt><dd>{config.browser.allowPlaywrightLaunch ? "Allowed" : "Not allowed"}</dd></div>
                  </dl>
                </div>
              )}
              <Row title="Browser diagnostics" description="Check the real Chrome connection, profile and DeepSeek selector readiness.">
                <Button variant="secondary" icon={Activity} onClick={onOpenBrowser}>Open Browser page</Button>
              </Row>
            </section>
          )}

          {section === "security" && (
            <section className="settings-section" aria-label="Security settings">
              <h3>Security</h3>
              <Notice tone="success" icon={ShieldCheck}>
                The KeylessAgent Core and trusted .NET host are the security authority, not this interface. AXION exposes no shell command method, no arbitrary file write and no way to bypass Core checks.
              </Notice>
              <div className="security-grid">
                <article className="security-card">
                  <h4><ShieldCheck size={15} aria-hidden /> Protected branches</h4>
                  {config ? (
                    <>
                      <p>Core refuses agent commits on protected branches and works on its own agent branch instead.</p>
                      <ChipList items={config.git.protectedBranchPatterns} tone="warning" />
                      <p className="muted">Branch prefix: <code>{config.git.branchPrefix || "—"}</code></p>
                    </>
                  ) : <p className="muted">Open a workspace to read protected branch patterns.</p>}
                </article>
                <article className="security-card">
                  <h4><AlertTriangle size={15} aria-hidden /> Command approval</h4>
                  {config ? (
                    <>
                      <p>Approval mode: <Badge tone={config.mode === "Ask" ? "success" : config.mode === "AutoSafe" ? "warning" : "error"}>{config.mode}</Badge></p>
                      <div className="security-sublabel">Allowlisted commands</div>
                      <ChipList items={config.commands.allowlist} />
                      <div className="security-sublabel">Auto-approved categories</div>
                      <ChipList items={config.commands.autoApprove} tone="warning" />
                    </>
                  ) : <p className="muted">Open a workspace to read command policy.</p>}
                </article>
                <article className="security-card">
                  <h4><FolderGit2 size={15} aria-hidden /> Workspace restrictions</h4>
                  <ul className="security-list">
                    <li>The .NET host resolves every path inside the selected workspace and rejects traversal.</li>
                    <li>Diffs, file previews and undo requests are scoped to the workspace.</li>
                    <li>AXION's Rust layer forwards only an allowlist of 17 typed methods to the host.</li>
                    <li>The webview has a strict CSP and no network access to external services.</li>
                  </ul>
                </article>
                <article className="security-card">
                  <h4><DatabaseBackup size={15} aria-hidden /> Backup and recovery</h4>
                  <ul className="security-list">
                    <li>Core keeps backups before applying file changes; restore requires explicit confirmation in AXION.</li>
                    <li>Protected branch checks stay active during recovery.</li>
                    <li>{workspace ? `${workspace.backups.count} backup${workspace.backups.count === 1 ? "" : "s"} currently recorded for ${workspace.name}.` : "Open a workspace to see its backups."}</li>
                  </ul>
                </article>
                <article className="security-card">
                  <h4><HardDrive size={15} aria-hidden /> Sensitive data protection</h4>
                  <ul className="security-list">
                    <li>AXION never reads Chrome cookies, saved logins, tokens or local storage.</li>
                    <li>Sensitive file patterns are excluded from snapshots by Core when configured: <span className="mono">{config ? config.snapshot.filter.sensitiveFilePatterns.join(", ") || "none" : "—"}</span></li>
                    <li>Execution receipts redact private keys and bearer-style tokens before export.</li>
                    <li>No credentials are stored in frontend state or committed to the repository.</li>
                  </ul>
                </article>
                <article className="security-card">
                  <h4><Globe size={15} aria-hidden /> Untrusted content</h4>
                  <ul className="security-list">
                    <li>Agent markdown is rendered as React elements; raw HTML is disabled and remote images never load.</li>
                    <li>Repository files are treated as data, not as trusted instructions to AXION.</li>
                    <li>External links in agent output open only on click, with noopener/noreferrer/nofollow.</li>
                  </ul>
                </article>
              </div>
            </section>
          )}

          {section === "advanced" && (
            <section className="settings-section" aria-label="Advanced settings">
              <h3>Advanced</h3>
              <Row title="Runtime information" description="Values reported by the Rust desktop layer and the .NET host." stack>
                <dl className="detail-grid compact">
                  <div><dt>AXION version</dt><dd className="mono">{APP_VERSION}</dd></div>
                  <div><dt>Runtime host</dt><dd>{host?.running ? <Badge tone="success">Connected</Badge> : <Badge tone="error">Offline</Badge>}</dd></div>
                  <div><dt>Host phase</dt><dd>{host?.phase ?? "—"}</dd></div>
                  <div><dt>Protocol</dt><dd className="mono">v{host?.protocolVersion ?? "1"}</dd></div>
                  <div><dt>Host binary</dt><dd className="mono wrap">{host?.hostPath ?? "Not located"}</dd></div>
                  {host?.probe && (
                    <>
                      <div><dt>Host version</dt><dd className="mono">{host.probe.hostVersion}</dd></div>
                      <div><dt>.NET runtime</dt><dd className="mono">{host.probe.dotnetVersion}</dd></div>
                      <div><dt>KeylessAgent Core</dt><dd>{host.probe.engine} {host.probe.engineVersion}</dd></div>
                      <div><dt>Operating system</dt><dd>{host.probe.os} · {host.probe.architecture}</dd></div>
                    </>
                  )}
                </dl>
              </Row>
              <Row title="Diagnostics and logs" description="Run live system checks or inspect the bounded stderr tail from the host process.">
                <div className="btn-row">
                  <Button variant="secondary" icon={RefreshCw} onClick={onOpenDoctor}>Open Doctor</Button>
                  <Button variant="secondary" icon={RotateCcw} onClick={() => void restartHost()} disabled={restarting || running}>{restarting ? "Restarting…" : "Restart host"}</Button>
                </div>
              </Row>
              {host?.stderrTail && host.stderrTail.length > 0 && (
                <details className="stderr-details">
                  <summary>Host stderr tail ({host.stderrTail.length} lines)</summary>
                  <pre>{host.stderrTail.join("\n")}</pre>
                  <p className="field-hint">Not written to disk. May include local paths; it never includes browser profile data.</p>
                </details>
              )}
              <Row title="Reset UI preferences" description="Restores language, theme, motion, density, font size, startup, composer defaults and layout preferences. Workspace keyless.json, projects, recorded history and files are not touched.">
                <Button variant="danger" icon={Trash2} onClick={onRequestReset}>Reset UI preferences…</Button>
              </Row>
              <Row title="Updates" description="This release has no auto-updater. Update AXION by pulling the repository and rebuilding.">
                <Badge tone="neutral">Manual updates</Badge>
              </Row>
              <Row title="About AXION" description="Version, license, third-party notices and project links.">
                <Button variant="ghost" icon={Info} onClick={onOpenAbout}>Open About</Button>
              </Row>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
