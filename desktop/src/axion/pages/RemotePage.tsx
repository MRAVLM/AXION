import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Link2,
  QrCode,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wifi,
  XCircle,
} from "lucide-react";
import { call, normalizeBridgeError, openExternal } from "../bridge";
import { Button, EmptyState, Notice, SectionHeader, Spinner, cx } from "../components/ui";
import { relativeTime } from "../text";
import type { HostStatus, RemoteStatus, Toast, WorkspaceInfo } from "../types";

interface RemotePageProps {
  workspace: WorkspaceInfo | null;
  host: HostStatus | null;
  pushToast: (toast: Omit<Toast, "id">) => void;
  onOpenBrowse: () => void;
  onOpenProjects: () => void;
  onOpenDoctor: () => void;
}

const PAGES_URL = "https://mravlm.github.io/AXION/remote/";

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // Webviews can deny the async clipboard API; fall back to a temporary selection.
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function RemotePage({ workspace, host, pushToast, onOpenBrowse, onOpenProjects, onOpenDoctor }: RemotePageProps) {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [revealToken, setRevealToken] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const seq = useRef(0);
  const mounted = useRef(true);
  const copyTimer = useRef<number | null>(null);
  const workspacePath = workspace?.path ?? null;
  const hostReady = Boolean(host?.running);
  const supported = host?.probe ? host.probe.capabilities.remote !== false : true;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    if (!workspacePath || !hostReady || !supported) {
      setStatus(null);
      return;
    }
    const requestId = ++seq.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const next = await call<RemoteStatus>("remote.status", { path: workspacePath });
      if (!mounted.current || requestId !== seq.current) return;
      setStatus(next);
      setCheckedAt(new Date().toISOString());
    } catch (caught) {
      if (!mounted.current || requestId !== seq.current) return;
      setError(normalizeBridgeError(caught).message);
      setStatus(null);
    } finally {
      if (mounted.current && requestId === seq.current) setLoading(false);
    }
  }, [hostReady, supported, workspacePath]);

  useEffect(() => {
    setRevealToken(false);
    setError(null);
    void refresh();
  }, [refresh]);

  const lanUrls = useMemo(() => (status?.lanUrls ?? []).filter(Boolean), [status?.lanUrls]);
  const primaryLan = lanUrls[0] ?? status?.url ?? "";
  const token = status?.token ?? "";
  const mobileUrl = primaryLan && token ? `${primaryLan}?token=${encodeURIComponent(token)}` : "";

  useEffect(() => {
    let cancelled = false;
    if (!mobileUrl) {
      setQr(null);
      setQrError(null);
      return;
    }
    QRCode.toDataURL(mobileUrl, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0b1020ff", light: "#ffffffff" },
    })
      .then((url) => {
        if (!cancelled) {
          setQr(url);
          setQrError(null);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setQr(null);
          setQrError(caught instanceof Error ? caught.message : "Could not render the QR code.");
        }
      });
    return () => { cancelled = true; };
  }, [mobileUrl]);

  const copyValue = async (key: string, label: string, value: string) => {
    if (!value) return;
    const ok = await copyText(value);
    if (!mounted.current) return;
    if (ok) {
      setCopied(key);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => { if (mounted.current) setCopied(null); }, 1800);
      pushToast({ tone: "success", title: "Copied", message: label });
    } else {
      pushToast({ tone: "warning", title: "Copy failed", message: "Select the value and copy it manually." });
    }
  };

  const openPages = async () => {
    try {
      await openExternal(PAGES_URL);
    } catch (caught) {
      pushToast({ tone: "error", title: "Could not open link", message: normalizeBridgeError(caught).message });
    }
  };

  return (
    <div className="page remote-page">
      <SectionHeader
        title="Remote"
        description="Control AXION from your phone on the same Wi-Fi. Send commands, answer approvals and review changes while the desktop keeps working in the background."
        actions={
          <Button
            variant="secondary"
            icon={RefreshCw}
            onClick={() => void refresh()}
            disabled={loading || !workspacePath || !hostReady || !supported}
            title="Ask the host to refresh the remote server status"
          >
            {loading ? "Checking…" : "Refresh status"}
          </Button>
        }
      />

      {!workspace ? (
        <EmptyState
          icon={Smartphone}
          title="Open a workspace to enable remote access"
          message="AXION Remote serves the workspace that is open on the desktop. Open a project first, then scan the QR code from your phone."
          action={
            <div className="btn-row center">
              <Button variant="primary" icon={Smartphone} onClick={onOpenBrowse}>Open folder</Button>
              <Button variant="secondary" onClick={onOpenProjects}>Projects</Button>
            </div>
          }
        />
      ) : (
        <>
          {!hostReady && (
            <div className="page-notice">
              <Notice tone="error" icon={AlertTriangle}>
                <strong>Runtime host is offline.</strong> Remote access starts with the KeylessAgent host.{" "}
                <button type="button" className="link-btn" onClick={onOpenDoctor}>Open Doctor</button>
              </Notice>
            </div>
          )}
          {hostReady && !supported && (
            <div className="page-notice">
              <Notice tone="warning" icon={AlertTriangle}>
                <strong>This runtime host does not include the remote server.</strong> Update AXION to enable phone access.
              </Notice>
            </div>
          )}
          {error && (
            <div className="page-notice">
              <Notice tone="error" icon={XCircle}>
                <strong>Could not start the remote server.</strong> {error}
              </Notice>
            </div>
          )}

          {status && (
            <div className="remote-grid">
              <section className="status-card glass-subtle remote-card">
                <header className="status-card-head">
                  <div className="status-card-icon"><Radio size={18} aria-hidden /></div>
                  <div>
                    <h3>Remote server</h3>
                    <p>Authenticated LAN endpoint on port {status.port}</p>
                  </div>
                  <span className={cx("conn-badge", status.enabled ? "on" : "off")}>
                    {status.enabled ? <Check size={14} aria-hidden /> : <XCircle size={14} aria-hidden />}
                    {status.enabled ? "Listening" : "Not listening"}
                  </span>
                </header>
                <dl className="kv">
                  <div><dt>Status</dt><dd>{status.enabled ? "Running" : "Stopped"}</dd></div>
                  <div><dt>Port</dt><dd className="mono">{status.port}</dd></div>
                  <div><dt>Connected phones</dt><dd>{status.clients}</dd></div>
                  <div><dt>Workspace</dt><dd className="mono wrap">{status.workspace || workspace.path}</dd></div>
                  <div>
                    <dt>Last checked</dt>
                    <dd>
                      {checkedAt ? relativeTime(checkedAt) : "Just now"}
                      {loading && <Spinner label="Refreshing remote status" />}
                    </dd>
                  </div>
                </dl>
                <div className="remote-address-block">
                  <span className="remote-label"><Wifi size={13} aria-hidden /> LAN addresses</span>
                  {lanUrls.length === 0 ? (
                    <p className="card-note">No LAN address was detected. Connect this computer to Wi-Fi or Ethernet, then refresh.</p>
                  ) : (
                    <ul className="remote-lan-list">
                      {lanUrls.map((url) => (
                        <li key={url}>
                          <span className="mono">{url}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Copy LAN address ${url}`}
                            title="Copy LAN address"
                            onClick={() => void copyValue(`lan-${url}`, url, url)}
                          >
                            {copied === `lan-${url}` ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="card-note">Phones must be on the same Wi-Fi network as this computer. Windows may ask once to allow AXION through the private-network firewall.</p>
                </div>
              </section>

              <section className="status-card glass-subtle remote-card remote-connect-card">
                <header className="status-card-head">
                  <div className="status-card-icon"><QrCode size={18} aria-hidden /></div>
                  <div>
                    <h3>Connect your phone</h3>
                    <p>Scan the code or open the link with the token</p>
                  </div>
                </header>
                <div className="remote-qr-wrap">
                  {qr ? (
                    <img className="remote-qr" src={qr} alt="QR code with the AXION Remote address and token" width={190} height={190} />
                  ) : (
                    <div className="remote-qr remote-qr-placeholder">
                      {qrError ? <span>{qrError}</span> : <Spinner label="Rendering QR code" />}
                    </div>
                  )}
                  <div className="remote-qr-copy">
                    <span className="remote-label"><Link2 size={13} aria-hidden /> Mobile link</span>
                    <div className="remote-url-row">
                      <code className="remote-url">{mobileUrl || "Waiting for a LAN address…"}</code>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Copy mobile link"
                        title="Copy the link including the token"
                        disabled={!mobileUrl}
                        onClick={() => void copyValue("link", "Mobile link with token", mobileUrl)}
                      >
                        {copied === "link" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                      </button>
                    </div>
                    <ol className="remote-steps">
                      <li>Connect your phone to the same Wi-Fi network.</li>
                      <li>Scan the QR code, or open the copied link in Chrome or Safari.</li>
                      <li>Use <strong>Add to Home Screen</strong> to install AXION Remote as an app.</li>
                    </ol>
                  </div>
                </div>
              </section>

              <section className="status-card glass-subtle remote-card">
                <header className="status-card-head">
                  <div className="status-card-icon"><KeyRound size={18} aria-hidden /></div>
                  <div>
                    <h3>Access token</h3>
                    <p>Required for every remote request</p>
                  </div>
                  <span className="conn-badge neutral"><ShieldCheck size={14} aria-hidden />Private</span>
                </header>
                <div className="remote-url-row">
                  <code className="remote-url remote-token">{revealToken ? token : token ? "•".repeat(Math.min(token.length, 44)) : "—"}</code>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={revealToken ? "Hide token" : "Reveal token"}
                    title={revealToken ? "Hide token" : "Reveal token"}
                    onClick={() => setRevealToken((value) => !value)}
                  >
                    {revealToken ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Copy token"
                    title="Copy token"
                    disabled={!token}
                    onClick={() => void copyValue("token", "Remote token", token)}
                  >
                    {copied === "token" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                  </button>
                </div>
                <p className="card-note">
                  Anyone on your network with this token can send requests to AXION. It is generated once and stored locally in{" "}
                  <span className="mono">
                    {typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent)
                      ? "%LOCALAPPDATA%\\AXION\\remote-token.txt"
                      : "~/.local/share/AXION/remote-token.txt"}
                  </span>.
                </p>
              </section>

              <section className="status-card glass-subtle remote-card">
                <header className="status-card-head">
                  <div className="status-card-icon"><Smartphone size={18} aria-hidden /></div>
                  <div>
                    <h3>Mobile web app</h3>
                    <p>Installable PWA · zero build</p>
                  </div>
                  <span className="conn-badge neutral"><ExternalLink size={14} aria-hidden />Published</span>
                </header>
                <p className="card-note">
                  The same app is published on GitHub Pages as an installable preview. For live control from a phone, open the LAN link above:
                  browsers block an HTTPS page from calling a local HTTP address.
                </p>
                <div className="card-actions">
                  <Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => void openPages()}>
                    Open GitHub Pages copy
                  </Button>
                </div>
                <div className="remote-security">
                  <ShieldCheck size={14} aria-hidden />
                  <p>
                    Remote access never exposes shell execution. It forwards only an allowlist: workspace inspection, Git status and diffs,
                    backup restore, config read, browser status, diagnostics, and turn run/cancel. Approvals appear on both desktop and phone;
                    the first answer wins.
                  </p>
                </div>
              </section>
            </div>
          )}

          {!status && loading && (
            <div className="page-loading"><Spinner label="Starting the remote server" /></div>
          )}
        </>
      )}
    </div>
  );
}
