import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  Cpu,
  FolderGit2,
  Globe,
  Info,
  Languages,
  Palette,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { call, normalizeBridgeError } from "../bridge";
import { LANGUAGES, useI18n } from "../i18n";
import { Badge, Button, Notice, SectionHeader, Segmented, Select, Toggle, cx } from "../components/ui";
import {
  ACCENTS,
  ACCENT_ORDER,
  BACKGROUNDS,
  BACKGROUND_ORDER,
  STATUS_ACCENT,
  STATUS_LABEL,
  backgroundForSettings,
  isHexColor,
} from "../theme";
import { APP_VERSION } from "../version";
import type {
  AccentId,
  AgentStatus,
  ApprovalMode,
  AxionSettings,
  BackgroundId,
  HostStatus,
  KeylessConfig,
  Pace,
  Toast,
  WorkspaceInfo,
} from "../types";

type SettingsSection = "general" | "appearance" | "agent" | "workspace" | "browser" | "advanced";

const SECTIONS: Array<{ id: SettingsSection; labelKey: string; icon: LucideIcon }> = [
  { id: "general", labelKey: "settings.general", icon: SlidersHorizontal },
  { id: "appearance", labelKey: "settings.appearance", icon: Palette },
  { id: "agent", labelKey: "settings.agent", icon: Cpu },
  { id: "workspace", labelKey: "settings.workspace", icon: FolderGit2 },
  { id: "browser", labelKey: "settings.browser", icon: Globe },
  { id: "advanced", labelKey: "settings.advanced", icon: Wrench },
];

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
  if (items.length === 0) return <span className="inspector-muted">—</span>;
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
  const { t, lang } = useI18n();
  const [section, setSection] = useState<SettingsSection>("general");
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(workspace?.config.mode ?? "Ask");
  const [providerKey, setProviderKey] = useState("");
  const [providerModel, setProviderModel] = useState("");
  const [providerBusy, setProviderBusy] = useState(false);
  const [providerStatus, setProviderStatus] = useState<string | null>(null);
  const credentialProvider = settings.agentProvider === "deepseek" ? null : settings.agentProvider;
  const providerConfig = credentialProvider === "openai" ? workspace?.config.openai : credentialProvider === "anthropic" ? workspace?.config.anthropic : undefined;
  const [modeBusy, setModeBusy] = useState(false);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [chromeDraft, setChromeDraft] = useState(settings.browserChromePath);
  const [autoDraft, setAutoDraft] = useState(settings.browserAutoLaunch);
  const [reuseDraft, setReuseDraft] = useState(settings.browserReuseTab);

  useEffect(() => {
    if (workspace) setApprovalMode(workspace.config.mode);
    setProviderKey("");
    setProviderModel(providerConfig?.model ?? "");
    setProviderStatus(providerConfig?.apiKey ? t("settings.providerKeySet") : null);
  }, [workspace?.path, workspace?.config.mode, settings.agentProvider, providerConfig?.apiKey, providerConfig?.model]); // eslint-disable-line react-hooks/exhaustive-deps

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
      pushToast({ tone: "success", title: t("settings.saved"), message: `${workspace.name} · ${approvalMode}` });
      await onWorkspaceRefresh(true);
    } catch (caught) {
      pushToast({ tone: "error", title: t("agent.failed"), message: normalizeBridgeError(caught).message });
    } finally {
      setModeBusy(false);
    }
  };

  const providerLabel = credentialProvider === "anthropic" ? "Anthropic" : "OpenAI";
  const setProviderMethod = credentialProvider === "anthropic" ? "config.set_anthropic" : "config.set_openai";
  const validateProviderMethod = credentialProvider === "anthropic" ? "config.validate_anthropic" : "config.validate_openai";

  const saveProvider = async (apiKey: string | null) => {
    if (!workspace || !credentialProvider) return;
    setProviderBusy(true);
    setProviderStatus(null);
    try {
      const params: Record<string, unknown> = { path: workspace.path, model: providerModel };
      if (apiKey !== null) params.apiKey = apiKey;
      await call<KeylessConfig>(setProviderMethod, params);
      setProviderKey("");
      pushToast({ tone: "success", title: t("settings.saved"), message: `${workspace.name} · ${providerLabel}` });
      await onWorkspaceRefresh(true);
    } catch (caught) {
      pushToast({ tone: "error", title: t("agent.failed"), message: normalizeBridgeError(caught).message });
    } finally {
      setProviderBusy(false);
    }
  };

  const applyProvider = () => saveProvider(providerKey.trim() ? providerKey : null);
  const clearProviderKey = () => saveProvider("");

  const validateProvider = async () => {
    if (!workspace || !credentialProvider) return;
    setProviderBusy(true);
    setProviderStatus(null);
    try {
      const result = await call<{ ok: boolean; message: string }>(validateProviderMethod, { path: workspace.path, apiKey: providerKey });
      setProviderStatus(result.message);
      pushToast({ tone: "success", title: t("settings.saved"), message: result.message });
    } catch (caught) {
      const msg = normalizeBridgeError(caught).message;
      setProviderStatus(msg);
      pushToast({ tone: "error", title: t("agent.failed"), message: msg });
    } finally {
      setProviderBusy(false);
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
      pushToast({ tone: "success", title: t("settings.saved") });
      await onWorkspaceRefresh(true);
    } catch (caught) {
      pushToast({ tone: "error", title: t("agent.failed"), message: normalizeBridgeError(caught).message });
    } finally {
      setBrowserBusy(false);
    }
  };

  const restartHost = async () => {
    setRestarting(true);
    try {
      await onRestartHost();
      pushToast({ tone: "success", title: t("settings.restartHost") });
    } finally {
      setRestarting(false);
    }
  };

  const config = workspace?.config ?? null;
  const customHex = isHexColor(settings.customBackground) ? settings.customBackground : "#0A0C16";
  const backgroundName = (id: BackgroundId) => (lang === "fa" ? BACKGROUNDS[id].faLabel : BACKGROUNDS[id].label);
  const modeLabel = (mode: ApprovalMode) => {
    if (lang !== "fa") return mode;
    return mode === "Ask" ? "پرسش" : mode === "AutoSafe" ? "ایمن خودکار" : "خودکار";
  };

  return (
    <div className="page settings-page">
      <SectionHeader title={t("settings.title")} description={t("settings.subtitle")} />

      <div className="settings-layout">
        <nav className="settings-nav glass-subtle" aria-label={t("settings.title")}>
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={cx("settings-nav-item", section === item.id && "active")}
                aria-current={section === item.id ? "page" : undefined}
                onClick={() => setSection(item.id)}
              >
                <Icon size={16} strokeWidth={1.85} aria-hidden />
                <span>{t(item.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="settings-content glass-subtle">
          {section === "general" && (
            <section className="settings-section" aria-label={t("settings.general")}>
              <h3>{t("settings.general")}</h3>
              <Row title={t("settings.language")} description={t("settings.languageDesc")}>
                <div className="select-with-icon">
                  <Languages size={15} aria-hidden />
                  <Select
                    ariaLabel={t("settings.language")}
                    value={settings.language}
                    onChange={(value) => update({ language: value as AxionSettings["language"] })}
                    options={[
                      { value: "auto", label: t("settings.langAuto") },
                      ...LANGUAGES.map((item) => ({ value: item.code, label: item.native })),
                    ]}
                  />
                </div>
              </Row>
              <Row title={t("settings.startup")}>
                <Segmented<AxionSettings["startup"]>
                  ariaLabel={t("settings.startup")}
                  value={settings.startup}
                  onChange={(startup) => update({ startup })}
                  options={[{ value: "last", label: t("settings.startupLast") }, { value: "projects", label: t("settings.startupProjects") }]}
                />
              </Row>
              <Row title={t("settings.density")}>
                <Segmented<AxionSettings["density"]>
                  ariaLabel={t("settings.density")}
                  value={settings.density}
                  onChange={(density) => update({ density })}
                  options={[{ value: "comfortable", label: t("settings.densityBalanced") }, { value: "compact", label: t("settings.densityCompact") }]}
                />
              </Row>
              <Row title={t("settings.fontSize")}>
                <Segmented<string>
                  ariaLabel={t("settings.fontSize")}
                  value={String(settings.fontSize)}
                  onChange={(value) => update({ fontSize: Number(value) })}
                  options={[{ value: "13", label: "13" }, { value: "14", label: "14" }, { value: "16", label: "16" }]}
                />
              </Row>
              <Row title={t("settings.reduceMotion")} description={t("settings.reduceMotionDesc")}>
                <Toggle checked={settings.reduceMotion} onChange={(reduceMotion) => update({ reduceMotion })} label={t("settings.reduceMotion")} />
              </Row>
              <Row title={t("settings.performance")} description={t("settings.performanceDesc")}>
                <Toggle checked={settings.performanceMode} onChange={(performanceMode) => update({ performanceMode })} label={t("settings.performance")} />
              </Row>
            </section>
          )}

          {section === "appearance" && (
            <section className="settings-section" aria-label={t("settings.appearance")}>
              <h3>{t("settings.appearance")}</h3>
              <Row title={t("settings.themeMode")} description={t("settings.themeModeDesc")}>
                <Segmented<AxionSettings["themeMode"]>
                  ariaLabel={t("settings.themeMode")}
                  value={settings.themeMode}
                  onChange={(themeMode) => update({ themeMode })}
                  options={[{ value: "ambient", label: t("settings.ambient"), icon: Sparkles }, { value: "fixed", label: t("settings.fixed"), icon: Palette }]}
                />
              </Row>
              <Row title={t("settings.background")} description={t("settings.backgroundDesc")} stack>
                <div className="bg-picker" role="radiogroup" aria-label={t("settings.background")}>
                  {BACKGROUND_ORDER.map((id) => {
                    const preview = backgroundForSettings({ background: id, customBackground: customHex });
                    const selected = settings.background === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={cx("bg-option", selected && "selected")}
                        onClick={() => update({ background: id })}
                        title={backgroundName(id)}
                      >
                        <span className="bg-swatch" style={{ background: `radial-gradient(circle at 30% 20%, ${preview.glow}55, transparent 60%), linear-gradient(160deg, ${preview.top}, ${preview.base})` } as CSSProperties} />
                        <span className="bg-option-label">{backgroundName(id)}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="custom-bg-row">
                  <label htmlFor="axion-custom-bg">{t("settings.customColor")}</label>
                  <input
                    id="axion-custom-bg"
                    type="color"
                    className="color-input"
                    value={customHex}
                    onChange={(event) => update({ background: "custom", customBackground: event.target.value.toUpperCase() })}
                    aria-label={t("settings.customColor")}
                  />
                  <code>{customHex}</code>
                  {settings.background === "custom" ? <Badge tone="accent">{backgroundName("custom")}</Badge> : (
                    <Button size="sm" variant="ghost" onClick={() => update({ background: "custom" })}>{backgroundName("custom")}</Button>
                  )}
                </div>
              </Row>
              <Row title={t("settings.accent")} stack>
                <div className="accent-grid" role="radiogroup" aria-label={t("settings.accent")}>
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
                        title={`${def.label} ${def.hex}`}
                      >
                        <span className="accent-dot" style={{ background: def.hex } as CSSProperties}>{selected && <Check size={13} aria-hidden />}</span>
                        <span className="accent-option-copy"><strong>{def.label}</strong><small>{def.hex}</small></span>
                      </button>
                    );
                  })}
                </div>
              </Row>
              <Row title={t("settings.glass")} description={t("settings.glassDesc")}>
                <Toggle checked={settings.glass} onChange={(glass) => update({ glass })} label={t("settings.glass")} />
              </Row>
              <Row title={t("settings.ambient")} stack>
                <div className="ambient-table compact">
                  {(Object.keys(STATUS_ACCENT) as AgentStatus[]).map((status) => {
                    const def = ACCENTS[STATUS_ACCENT[status]];
                    return (
                      <div key={status} className={cx("ambient-row", status === agentStatus && "current")}>
                        <span className="ambient-swatch" style={{ background: def.hex } as CSSProperties} />
                        <span className="ambient-state">{lang === "fa" ? t(`agent.${status === "waiting_approval" ? "waitingApproval" : status}`) : STATUS_LABEL[status]}</span>
                        <span className="ambient-name">{def.label} <code>{def.hex}</code></span>
                        {status === agentStatus && <Badge tone="accent">{lang === "fa" ? "اکنون" : "Now"}</Badge>}
                      </div>
                    );
                  })}
                </div>
                <p className="field-hint">{lang === "fa" ? "رنگ فعال:" : "Active accent:"} <strong style={{ color: ACCENTS[accent].hex } as CSSProperties}>{ACCENTS[accent].label}</strong></p>
              </Row>
            </section>
          )}

          {section === "agent" && (
            <section className="settings-section" aria-label={t("settings.agent")}>
              <h3>{t("settings.agent")}</h3>
              <Row title={t("settings.approvalMode")} description={t("settings.approvalModeDesc")} stack>
                <div className="settings-inline">
                  <Select
                    ariaLabel={t("settings.approvalMode")}
                    value={approvalMode}
                    onChange={(value) => setApprovalMode(value as ApprovalMode)}
                    options={[
                      { value: "Ask", label: modeLabel("Ask") },
                      { value: "AutoSafe", label: modeLabel("AutoSafe") },
                      { value: "Auto", label: modeLabel("Auto") },
                    ]}
                  />
                  <Button variant="secondary" icon={modeBusy ? undefined : Check} onClick={() => void applyApprovalMode()} disabled={!workspace || modeBusy || approvalMode === workspace?.config.mode}>
                    {modeBusy ? t("settings.saving") : t("settings.apply")}
                  </Button>
                </div>
                {!workspace && <p className="field-hint">{t("settings.noDefaultWs")}</p>}
                {approvalMode === "Auto" && workspace && <p className="field-hint warn-text"><AlertTriangle size={12} aria-hidden /> {lang === "fa" ? "حالت خودکار تأییدهای Core را حذف می‌کند." : "Auto removes Core confirmation prompts."}</p>}
              </Row>
              <Row title={t("settings.provider")} description={t("settings.providerDesc")}>
                <Segmented<AxionSettings["agentProvider"]>
                  ariaLabel={t("settings.provider")}
                  value={settings.agentProvider}
                  onChange={(agentProvider) => update({ agentProvider })}
                  options={[
                    { value: "deepseek", label: t("settings.providerDeepSeek") },
                    { value: "openai", label: t("settings.providerOpenAI") },
                    { value: "anthropic", label: t("settings.providerAnthropic") },
                  ]}
                />
              </Row>
              {credentialProvider && (
                <Row title={t("settings.providerKey")} description={t("settings.providerKeyDesc")} stack>
                  <div className="config-grid">
                    <input
                      type="password"
                      className="text-input"
                      value={providerKey}
                      onChange={(e) => setProviderKey(e.target.value)}
                      placeholder={credentialProvider === "anthropic" ? "sk-ant-..." : "sk-..."}
                      aria-label={t("settings.providerKey")}
                    />
                    <input
                      type="text"
                      className="text-input"
                      value={providerModel}
                      onChange={(e) => setProviderModel(e.target.value)}
                      placeholder={credentialProvider === "anthropic" ? "claude-3-5-haiku-latest" : "gpt-4o-mini"}
                      aria-label={t("settings.providerModel")}
                    />
                    <div className="button-row">
                      <Button variant="primary" onClick={() => void applyProvider()} disabled={!workspace || providerBusy || !providerKey.trim()}>
                        {providerBusy ? t("settings.saving") : t("settings.save")}
                      </Button>
                      <Button variant="secondary" onClick={() => void validateProvider()} disabled={!workspace || providerBusy || (!providerKey.trim() && !providerConfig?.apiKey)}>
                        {t("settings.validate")}
                      </Button>
                      <Button variant="secondary" onClick={() => void clearProviderKey()} disabled={!workspace || providerBusy || !providerConfig?.apiKey}>
                        {t("settings.clearKey")}
                      </Button>
                    </div>
                    {providerStatus && <p className="field-hint">{providerStatus}</p>}
                    {!workspace && <p className="field-hint">{t("settings.noDefaultWs")}</p>}
                  </div>
                </Row>
              )}
              <Row title={t("settings.pace")}>
                <Segmented<Pace>
                  ariaLabel={t("settings.pace")}
                  value={settings.defaultPace}
                  onChange={(defaultPace) => update({ defaultPace })}
                  options={[{ value: "Step", label: t("settings.paceStep") }, { value: "Balanced", label: t("settings.paceBalanced") }, { value: "Batch", label: t("settings.paceBatch") }]}
                />
              </Row>
              <Row title={t("settings.dryRunDefault")}>
                <Toggle checked={settings.dryRunDefault} onChange={(dryRunDefault) => update({ dryRunDefault })} label={t("settings.dryRunDefault")} />
              </Row>
              <Row title={t("settings.verbose")}>
                <Toggle checked={settings.verbose} onChange={(verbose) => update({ verbose })} label={t("settings.verbose")} />
              </Row>
              {config && (
                <details className="config-readonly">
                  <summary><Terminal size={14} aria-hidden /> {lang === "fa" ? "پیکربندی Core (فقط خواندنی)" : "Core configuration (read-only)"}</summary>
                  <dl className="detail-grid compact">
                    <div><dt>Max commands</dt><dd>{config.limits.maxCommandsPerResponse}</dd></div>
                    <div><dt>Max iterations</dt><dd>{config.limits.maxIterationsPerTurn}</dd></div>
                    <div><dt>Max retries</dt><dd>{config.limits.maxFormatRetries}</dd></div>
                    <div><dt>Command timeout</dt><dd>{config.commands.timeoutSeconds}s</dd></div>
                    <div><dt>Reply source</dt><dd>{config.browser.replySource}</dd></div>
                    <div><dt>Batch failure</dt><dd className="mono">{config.commands.batchFailureMode}</dd></div>
                  </dl>
                </details>
              )}
            </section>
          )}

          {section === "workspace" && (
            <section className="settings-section" aria-label={t("settings.workspace")}>
              <h3>{t("settings.workspace")}</h3>
              {!workspace && <Notice tone="warning" icon={Info}>{t("projects.noWorkspace")}</Notice>}
              <Row title={t("settings.defaultWorkspace")} stack>
                <div className="default-workspace-row">
                  <code className={cx("default-workspace-path", !settings.defaultWorkspace && "empty")}>{settings.defaultWorkspace ?? t("settings.noDefaultWs")}</code>
                  <div className="btn-row">
                    <Button size="sm" variant="secondary" onClick={() => { if (workspace) update({ defaultWorkspace: workspace.path }); }} disabled={!workspace || settings.defaultWorkspace === workspace?.path}>{t("settings.useCurrent")}</Button>
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => update({ defaultWorkspace: null })} disabled={!settings.defaultWorkspace}>{t("settings.clear")}</Button>
                  </div>
                </div>
              </Row>
              <Row title={t("settings.backups")} stack>
                {workspace ? (
                  <div className="settings-inline">
                    <Badge tone="neutral">{workspace.backups.count}</Badge>
                    <code className="mono small">{workspace.backups.latest ?? "—"}</code>
                    <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onUndoLatest} disabled={workspace.backups.count === 0 || running}>{t("settings.restoreBackup")}</Button>
                  </div>
                ) : <span className="inspector-muted">—</span>}
              </Row>
              {config && (
                <Row title={lang === "fa" ? "محافظت Git" : "Git protection"} stack>
                  <dl className="kv">
                    <div><dt>Branch prefix</dt><dd className="mono">{config.git.branchPrefix || "—"}</dd></div>
                    <div><dt>Auto-init</dt><dd>{config.git.autoInit ? "On" : "Off"}</dd></div>
                    <div><dt>Protected</dt><dd><ChipList items={config.git.protectedBranchPatterns} tone="warning" /></dd></div>
                  </dl>
                </Row>
              )}
              <Notice tone="info" icon={Info}>{t("settings.security")}</Notice>
            </section>
          )}

          {section === "browser" && (
            <section className="settings-section" aria-label={t("settings.browser")}>
              <h3>{t("settings.browser")}</h3>
              <Notice tone="info" icon={Globe}>{t("settings.browserNote")}</Notice>
              <Row title={t("settings.chromePath")} stack>
                <input className="input mono grow" value={chromeDraft} onChange={(event) => setChromeDraft(event.target.value)} placeholder={t("settings.chromePlaceholder")} aria-label={t("settings.chromePath")} spellCheck={false} />
              </Row>
              <Row title={t("settings.autoLaunch")}>
                <Toggle checked={autoDraft} onChange={setAutoDraft} label={t("settings.autoLaunch")} />
              </Row>
              <Row title={t("settings.reuseTab")}>
                <Toggle checked={reuseDraft} onChange={setReuseDraft} label={t("settings.reuseTab")} />
              </Row>
              <div className="settings-inline">
                <Button variant="primary" icon={browserBusy ? undefined : Check} onClick={() => void applyBrowserOptions()} disabled={!workspace || browserBusy}>
                  {browserBusy ? t("settings.saving") : t("settings.apply")}
                </Button>
                <Button variant="secondary" icon={Activity} onClick={onOpenBrowser}>{t("settings.openBrowser")}</Button>
              </div>
              {config && (
                <details className="config-readonly">
                  <summary>{lang === "fa" ? "تنظیمات مرورگر (فقط خواندنی)" : "Browser configuration (read-only)"}</summary>
                  <dl className="detail-grid compact">
                    <div><dt>Debug port</dt><dd>{config.browser.chromeDebugPort}</dd></div>
                    <div><dt>Max turns</dt><dd>{config.browser.maxTurnsPerChat}</dd></div>
                    <div><dt>Timeout</dt><dd>{config.browser.replyTimeoutSeconds}s</dd></div>
                    <div><dt>DeepThink</dt><dd>{config.browser.enableDeepThink ? "On" : "Off"}</dd></div>
                    <div><dt>Search</dt><dd>{config.browser.enableSearch ? "On" : "Off"}</dd></div>
                    <div><dt>Window</dt><dd>{config.browser.windowMode}</dd></div>
                  </dl>
                </details>
              )}
            </section>
          )}

          {section === "advanced" && (
            <section className="settings-section" aria-label={t("settings.advanced")}>
              <h3>{t("settings.advanced")}</h3>
              <Row title={t("settings.runtime")} stack>
                <dl className="detail-grid compact">
                  <div><dt>AXION</dt><dd className="mono">{APP_VERSION}</dd></div>
                  <div><dt>Runtime</dt><dd>{host?.running ? <Badge tone="success">{t("settings.connected")}</Badge> : <Badge tone="error">{t("settings.offline")}</Badge>}</dd></div>
                  <div><dt>Protocol</dt><dd className="mono">v{host?.protocolVersion ?? "1"}</dd></div>
                  {host?.probe && (
                    <>
                      <div><dt>.NET</dt><dd className="mono">{host.probe.dotnetVersion}</dd></div>
                      <div><dt>Core</dt><dd>{host.probe.engine} {host.probe.engineVersion}</dd></div>
                      <div><dt>OS</dt><dd>{host.probe.os} · {host.probe.architecture}</dd></div>
                    </>
                  )}
                </dl>
              </Row>
              <Row title={t("nav.doctor")}>
                <div className="btn-row">
                  <Button variant="secondary" icon={RefreshCw} onClick={onOpenDoctor}>{t("settings.openDoctor")}</Button>
                  <Button variant="secondary" icon={RotateCcw} onClick={() => void restartHost()} disabled={restarting || running}>{restarting ? t("settings.saving") : t("settings.restartHost")}</Button>
                </div>
              </Row>
              <Row title={t("settings.updates")} stack>
                <p className="field-hint">{t("settings.updatesNote")}</p>
                <Button variant="ghost" icon={Sparkles} onClick={onOpenAbout}>{t("settings.openAbout")}</Button>
              </Row>
              <Row title={t("settings.reset")}>
                <Button variant="danger" icon={Trash2} onClick={onRequestReset}>{t("settings.reset")}</Button>
              </Row>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
