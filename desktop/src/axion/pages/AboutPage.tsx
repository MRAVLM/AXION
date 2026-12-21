import { useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Chrome,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Github,
  Globe,
  KeyRound,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { isDemo, normalizeBridgeError, openExternal } from "../bridge";
import { useI18n } from "../i18n";
import { AxionOrb } from "../components/Brand";
import { Badge, Button, Notice, SectionHeader } from "../components/ui";
import { APP_VERSION } from "../version";
import type { HostStatus, Toast } from "../types";

const REPO_URL = "https://github.com/MRAVLM/AXION";
const DOCS_URL = "https://github.com/MRAVLM/AXION/tree/axion/docs";
const RELEASES_URL = "https://github.com/MRAVLM/AXION/releases";
const DEMO_URL = "https://mravlm.github.io/AXION/";

const NOTICES = [
  { name: "Tauri", license: "Apache-2.0 / MIT", note: "Desktop shell runtime" },
  { name: "React", license: "MIT", note: "Interface library" },
  { name: "Lucide", license: "ISC", note: "Interface icons" },
  { name: "KeylessAgent", license: "MIT", note: "AI coding engine (engine/KeylessAgent/LICENSE)" },
  { name: "Grok Build Desktop", license: "Apache-2.0", note: "Upstream desktop foundation and diff/highlight utilities" },
  { name: "highlight.js", license: "BSD-3-Clause", note: "Syntax highlighting" },
  { name: "markdown-to-jsx", license: "MIT", note: "Safe markdown rendering" },
  { name: "diff (jsdiff)", license: "BSD-3-Clause", note: "Line and word diff engine" },
  { name: "Inter", license: "SIL OFL-1.1", note: "Primary typeface" },
  { name: "JetBrains Mono", license: "SIL OFL-1.1", note: "Code typeface" },
  { name: "Vazirmatn", license: "SIL OFL-1.1", note: "Persian typeface" },
];

interface AboutPageProps {
  host: HostStatus | null;
  onOpenDoctor: () => void;
  onOpenSettings: () => void;
  pushToast: (toast: Omit<Toast, "id">) => void;
}

export function AboutPage({ host, onOpenDoctor, onOpenSettings, pushToast }: AboutPageProps) {
  const { t, lang } = useI18n();
  const [opening, setOpening] = useState<string | null>(null);

  const open = async (url: string, label: string) => {
    setOpening(label);
    try {
      await openExternal(url);
    } catch (caught) {
      pushToast({ tone: "warning", title: t("agent.failed"), message: normalizeBridgeError(caught).message });
    } finally {
      setOpening(null);
    }
  };

  const steps = [
    { icon: Download, title: t("about.step1Title"), desc: t("about.step1Desc") },
    { icon: Chrome, title: t("about.step2Title"), desc: t("about.step2Desc") },
    { icon: KeyRound, title: t("about.step3Title"), desc: t("about.step3Desc") },
    { icon: Send, title: t("about.step4Title"), desc: t("about.step4Desc") },
  ];

  return (
    <div className="page about-page">
      <SectionHeader title={t("nav.about")} description={t("about.subtitle")} />

      <section className="about-hero glass-subtle">
        <div className="about-orb-wrap">
          <AxionOrb size={136} />
        </div>
        <div className="about-hero-copy">
          <div className="about-title-row">
            <Badge tone="accent">v{APP_VERSION}</Badge>
            {isDemo() && <Badge tone="warning">{t("shell.demo")}</Badge>}
          </div>
          <p className="about-tagline">ENGINEERED FOR INTELLIGENCE</p>
          <p className="about-description">{t("about.desc")}</p>
          <div className="about-pills">
            <span><Cpu size={13} aria-hidden />Tauri 2 · Rust</span>
            <span><Sparkles size={13} aria-hidden />React 19 · TypeScript</span>
            <span><ShieldCheck size={13} aria-hidden />.NET 10 · KeylessAgent Core</span>
          </div>
          <div className="btn-row">
            <Button variant="primary" icon={Download} onClick={() => void open(RELEASES_URL, "releases")} disabled={opening !== null}>
              {t("about.releases")}<ArrowUpRight size={13} aria-hidden />
            </Button>
            <Button variant="secondary" icon={Github} onClick={() => void open(REPO_URL, "repository")} disabled={opening !== null}>
              {t("about.repo")}<ExternalLink size={12} aria-hidden />
            </Button>
            <Button variant="secondary" icon={BookOpen} onClick={() => void open(DOCS_URL, "docs")} disabled={opening !== null}>
              {t("about.docs")}<ExternalLink size={12} aria-hidden />
            </Button>
            <Button variant="ghost" icon={Globe} onClick={() => void open(DEMO_URL, "demo")} disabled={opening !== null}>
              {t("about.demo")}<ExternalLink size={12} aria-hidden />
            </Button>
          </div>
          <p className="field-hint">{t("about.demoNote")}</p>
        </div>
      </section>

      <div className="about-grid">
        <section className="about-card glass-subtle about-steps">
          <header><KeyRound size={16} aria-hidden /><h3>{t("about.connectTitle")}</h3><Badge tone="neutral">Keyless</Badge></header>
          <ol className="about-step-list">
            {steps.map((step, index) => {
              const Icon = step.icon;
              return (
                <li key={step.title}>
                  <span className="step-index">{index + 1}</span>
                  <span className="step-icon"><Icon size={15} aria-hidden /></span>
                  <div>
                    <strong>{step.title}</strong>
                    <p>{step.desc}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="field-hint">{lang === "fa" ? "AXION هرگز کوکی، رمز یا توکن DeepSeek را نمی‌خواند یا ذخیره نمی‌کند." : "AXION never reads or stores DeepSeek cookies, passwords or tokens."}</p>
        </section>

        <section className="about-card glass-subtle">
          <header><RefreshCw size={16} aria-hidden /><h3>{t("about.updatesTitle")}</h3><Badge tone="accent">GitHub Actions</Badge></header>
          <p>{t("about.updatesDesc")}</p>
          <p className="field-hint">{t("about.makeInstaller")}</p>
          <div className="btn-row">
            <Button size="sm" variant="primary" icon={Download} onClick={() => void open(RELEASES_URL, "releases-updates")} disabled={opening !== null}>
              {t("about.releases")}<ArrowUpRight size={12} aria-hidden />
            </Button>
            <Button size="sm" variant="secondary" icon={Globe} onClick={() => void open(DEMO_URL, "demo-updates")} disabled={opening !== null}>
              {t("about.demo")}<ExternalLink size={12} aria-hidden />
            </Button>
          </div>
        </section>

        <section className="about-card glass-subtle">
          <header><Cpu size={16} aria-hidden /><h3>{t("about.runtime")}</h3><Badge tone={host?.running ? "success" : "error"}>{host?.running ? t("settings.connected") : t("settings.offline")}</Badge></header>
          {host?.probe ? (
            <dl className="kv">
              <div><dt>AXION</dt><dd className="mono">{APP_VERSION}</dd></div>
              <div><dt>Runtime host</dt><dd className="mono">v{host.probe.hostVersion} · protocol v{host.probe.protocolVersion}</dd></div>
              <div><dt>.NET runtime</dt><dd className="mono">{host.probe.dotnetVersion} · {host.probe.architecture}</dd></div>
              <div><dt>Engine</dt><dd>{host.probe.engine} {host.probe.engineVersion}</dd></div>
              <div><dt>Operating system</dt><dd>{host.probe.os}</dd></div>
              <div><dt>Host process</dt><dd className="mono">{host.probe.processId > 0 ? `PID ${host.probe.processId}` : "Demo preview"}</dd></div>
            </dl>
          ) : (
            <p className="inspector-muted">{host?.error ?? t("settings.offline")}</p>
          )}
          <div className="btn-row">
            <Button size="sm" variant="secondary" icon={RefreshCw} onClick={onOpenDoctor}>{t("settings.openDoctor")}</Button>
            <Button size="sm" variant="ghost" icon={Sparkles} onClick={onOpenSettings}>{t("nav.settings")}</Button>
          </div>
        </section>

        <section className="about-card glass-subtle">
          <header><FileText size={16} aria-hidden /><h3>{t("about.licenses")}</h3></header>
          <p className="field-hint">
            AXION · Apache-2.0 · KeylessAgent Core · MIT · <code>NOTICE</code> / <code>THIRD_PARTY_NOTICES.md</code>
          </p>
          <p className="field-hint">{t("about.copyright")}</p>
          <details className="about-notices-details">
            <summary>{lang === "fa" ? "نمایش مجوز مؤلفه‌ها" : "Show component licenses"}</summary>
            <div className="notice-table-wrap">
              <table className="notice-table">
                <thead><tr><th>Component</th><th>License</th><th>Use</th></tr></thead>
                <tbody>
                  {NOTICES.map((item) => (
                    <tr key={item.name}><td><strong>{item.name}</strong></td><td><Badge tone="neutral">{item.license}</Badge></td><td>{item.note}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      </div>

      <Notice tone="info" icon={ShieldCheck}>
        {lang === "fa"
          ? "AXION یک پروژه مستقل است و به xAI، Grok، DeepSeek یا نویسندگان KeylessAgent وابسته نیست. DeepSeek فقط از طریق ورود مرورگری KeylessAgent استفاده می‌شود."
          : "AXION is an independent project. It is not affiliated with xAI, Grok, DeepSeek or the KeylessAgent authors. DeepSeek is used only through KeylessAgent's authenticated browser workflow."}
      </Notice>
    </div>
  );
}
