import { useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Cpu,
  ExternalLink,
  FileText,
  Github,
  Info,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { isDemo, normalizeBridgeError, openExternal } from "../bridge";
import { AxionLogo } from "../components/Brand";
import { Badge, Button, Notice, SectionHeader } from "../components/ui";
import { APP_VERSION } from "./SettingsPage";
import type { HostStatus, Toast } from "../types";

const REPO_URL = "https://github.com/MRAVLM/AXION";
const DOCS_URL = "https://github.com/MRAVLM/AXION/tree/axion/docs";

const NOTICES = [
  { name: "Tauri", license: "Apache-2.0 / MIT", note: "Desktop shell runtime" },
  { name: "React", license: "MIT", note: "Interface library" },
  { name: "Lucide", license: "ISC", note: "Interface icons" },
  { name: "KeylessAgent", license: "MIT", note: "AI coding engine (engine/KeylessAgent/LICENSE.txt)" },
  { name: "Grok Build Desktop", license: "Apache-2.0", note: "Upstream desktop foundation and diff/highlight utilities" },
  { name: "highlight.js", license: "BSD-3-Clause", note: "Syntax highlighting" },
  { name: "markdown-to-jsx", license: "MIT", note: "Safe markdown rendering" },
  { name: "diff (jsdiff)", license: "BSD-3-Clause", note: "Line and word diff engine" },
  { name: "Inter", license: "SIL OFL-1.1", note: "Primary typeface" },
  { name: "JetBrains Mono", license: "SIL OFL-1.1", note: "Code typeface" },
];

interface AboutPageProps {
  host: HostStatus | null;
  onOpenDoctor: () => void;
  onOpenSettings: () => void;
  pushToast: (toast: Omit<Toast, "id">) => void;
}

export function AboutPage({ host, onOpenDoctor, onOpenSettings, pushToast }: AboutPageProps) {
  const [opening, setOpening] = useState<string | null>(null);

  const open = async (url: string, label: string) => {
    setOpening(label);
    try {
      await openExternal(url);
    } catch (caught) {
      pushToast({ tone: "warning", title: "Could not open link", message: normalizeBridgeError(caught).message });
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="page about-page">
      <SectionHeader title="About" description="Product identity, runtime information, licenses and third-party notices." />

      <section className="about-hero glass-subtle">
        <div className="about-mark">
          <span className="hero-ring r1" aria-hidden />
          <span className="hero-ring r2" aria-hidden />
          <AxionLogo height={132} />
        </div>
        <div className="about-hero-copy">
          <div className="about-title-row">
            <h2>AXION</h2>
            <Badge tone="accent">Version {APP_VERSION}</Badge>
            {isDemo() && <Badge tone="warning">Demo preview</Badge>}
          </div>
          <p className="about-tagline">ENGINEERED FOR INTELLIGENCE</p>
          <p className="about-description">
            AXION is a premium AI coding desktop environment. It pairs a lightweight Tauri/React interface with the real KeylessAgent .NET engine: select a workspace, send coding instructions, watch real activity, review diffs and approve operations while Core keeps its protected branches, workspace boundaries and backups.
          </p>
          <div className="about-pills">
            <span><Cpu size={13} aria-hidden />Tauri 2 · Rust</span>
            <span><Sparkles size={13} aria-hidden />React · TypeScript</span>
            <span><ShieldCheck size={13} aria-hidden />.NET 10 · KeylessAgent Core</span>
          </div>
          <div className="btn-row">
            <Button variant="primary" icon={Github} onClick={() => void open(REPO_URL, "repository")} disabled={opening !== null}>
              {opening === "repository" ? "Opening…" : "GitHub repository"}<ArrowUpRight size={13} aria-hidden />
            </Button>
            <Button variant="secondary" icon={BookOpen} onClick={() => void open(DOCS_URL, "docs")} disabled={opening !== null}>
              {opening === "docs" ? "Opening…" : "Documentation"}<ExternalLink size={12} aria-hidden />
            </Button>
            <Button variant="ghost" icon={Sparkles} onClick={onOpenSettings}>Appearance settings</Button>
          </div>
        </div>
      </section>

      <div className="about-grid">
        <section className="about-card glass-subtle">
          <header><Info size={16} aria-hidden /><h3>Runtime</h3><Badge tone={host?.running ? "success" : "error"}>{host?.running ? "Connected" : "Offline"}</Badge></header>
          {host?.probe ? (
            <dl className="kv">
              <div><dt>AXION</dt><dd className="mono">{APP_VERSION}</dd></div>
              <div><dt>Desktop shell</dt><dd>Tauri 2 · Rust host manager</dd></div>
              <div><dt>Interface</dt><dd>React 19 · TypeScript · Vite</dd></div>
              <div><dt>Runtime host</dt><dd className="mono">v{host.probe.hostVersion} · protocol v{host.probe.protocolVersion}</dd></div>
              <div><dt>.NET runtime</dt><dd className="mono">{host.probe.dotnetVersion} · {host.probe.architecture}</dd></div>
              <div><dt>Engine</dt><dd>{host.probe.engine} {host.probe.engineVersion}</dd></div>
              <div><dt>Operating system</dt><dd>{host.probe.os}</dd></div>
              <div><dt>Host process</dt><dd className="mono">{host.probe.processId > 0 ? `PID ${host.probe.processId}` : "Demo preview (no process)"}</dd></div>
            </dl>
          ) : (
            <p className="inspector-muted">{host?.error ?? "The runtime host has not reported its probe yet."}</p>
          )}
          <div className="card-actions">
            <Button size="sm" variant="secondary" icon={RefreshCw} onClick={onOpenDoctor}>Open Doctor</Button>
          </div>
        </section>

        <section className="about-card glass-subtle">
          <header><Scale size={16} aria-hidden /><h3>License</h3></header>
          <p>
            AXION is free software released under the <strong>Apache License 2.0</strong>. The desktop shell builds on Grok Build Desktop (Apache-2.0). The bundled KeylessAgent engine is licensed under the <strong>MIT License</strong>; its original license text is preserved at <code>engine/KeylessAgent/LICENSE.txt</code>.
          </p>
          <ul className="about-list">
            <li><FileText size={13} aria-hidden /><span><code>LICENSE</code> — Apache-2.0 for the AXION workspace.</span></li>
            <li><FileText size={13} aria-hidden /><span><code>NOTICE</code> — upstream attribution and modifications.</span></li>
            <li><FileText size={13} aria-hidden /><span><code>THIRD_PARTY_NOTICES.md</code> — dependency licenses.</span></li>
          </ul>
          <p className="muted">Full texts ship with the source repository and the documentation folder.</p>
        </section>

        <section className="about-card glass-subtle about-notices">
          <header><FileText size={16} aria-hidden /><h3>Third-party notices</h3></header>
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
        </section>

        <section className="about-card glass-subtle">
          <header><Sparkles size={16} aria-hidden /><h3>Update status</h3></header>
          <p>AXION 1.0.0 has <strong>no automatic updater</strong>. Updates are manual: pull the repository and rebuild the desktop app with the documented commands.</p>
          <dl className="kv">
            <div><dt>Release channel</dt><dd>Source build</dd></div>
            <div><dt>Validated target</dt><dd>Windows 11 (x64)</dd></div>
            <div><dt>Other platforms</dt><dd>Not verified for this release</dd></div>
          </dl>
          <p className="muted">Linux packages and macOS builds require validation of the .NET engine, Chrome integration and packaging before they are supported.</p>
        </section>
      </div>

      <Notice tone="info" icon={Info}>
        AXION is an independent project. It is not affiliated with, endorsed by, or connected to xAI, Grok, DeepSeek, or the KeylessAgent authors. DeepSeek is accessed only through KeylessAgent's existing authenticated browser workflow; AXION does not ship or claim an official DeepSeek API integration.
      </Notice>
    </div>
  );
}
