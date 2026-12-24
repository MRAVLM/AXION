import type { AgentActivity, AgentMessage, AgentTurnResult, SessionRecord } from "./types";

const RTL_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0590-\u05FF]/u;
const LTR_RE = /[A-Za-z\u00C0-\u024F\u0400-\u04FF]/u;

/// Detects the direction of a message from its first strong character. Numbers, spaces and
/// punctuation are neutral. Code blocks are always rendered LTR by their own component.
export function detectDirection(text: string): "rtl" | "ltr" {
  for (const char of text) {
    if (RTL_RE.test(char)) return "rtl";
    if (LTR_RE.test(char)) return "ltr";
  }
  return "ltr";
}

export function messageDirection(text: string, language: "auto" | import("./i18n").Lang): "rtl" | "ltr" {
  if (language === "fa") return "rtl";
  if (language === "en") return "ltr";
  return detectDirection(text);
}

export function directionForSession(settingsLanguage: "auto" | "en" | "fa", draft: string): "rtl" | "ltr" {
  return messageDirection(draft, settingsLanguage);
}

export function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

export function formatClock(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function relativeTime(iso?: string | null): string {
  if (!iso) return "never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "never";
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString();
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + "…";
}

export function titleFromRequest(request: string): string {
  const oneLine = request.replace(/\s+/g, " ").trim();
  return truncate(oneLine || "Untitled session", 72);
}

export function statusFromTurn(result: AgentTurnResult): "completed" | "failed" | "stopped" {
  if (result.errorMessage) return "failed";
  if (result.stoppedReason && result.errorCode === "KA_CANCELLED") return "stopped";
  return "completed";
}

export function activityDetails(activity: AgentActivity): string {
  return activity.expandable || activity.detail || "No additional detail was reported by the engine.";
}

/// Builds a Markdown execution receipt from recorded session data only. No credentials,
/// browser storage or environment secrets are included.
export function buildReceipt(session: SessionRecord): string {
  const lines: string[] = [];
  lines.push(`# AXION Execution Receipt`, "");
  lines.push(`- **Session:** ${session.id}`);
  lines.push(`- **Workspace:** ${session.workspaceName} (${session.workspacePath})`);
  lines.push(`- **Outcome:** ${session.status}`);
  lines.push(`- **Started:** ${session.createdAt}`);
  lines.push(`- **Updated:** ${session.updatedAt}`);
  if (session.result) {
    lines.push(`- **Branch:** ${session.result.branch || "unchanged"}`);
    lines.push(`- **Turn:** ${session.result.turn}`);
    if (session.result.dryRun) lines.push(`- **Dry run:** yes (no workspace command was executed)`);
  }
  lines.push("", "## Conversation", "");
  for (const message of session.messages) {
    lines.push(`### ${message.role === "user" ? "User" : "Agent"} · ${formatDateTime(message.createdAt)}`, "", message.content, "");
  }
  if (session.result?.summary) lines.push("## Final summary", "", session.result.summary, "");
  if (session.error) lines.push("## Error", "", `\`${session.error.code}\` — ${session.error.message}`, "");
  lines.push("## Activity summary", "");
  if (session.activities.length === 0) lines.push("No activity was recorded.");
  for (const activity of session.activities) {
    lines.push(`- ${formatDateTime(activity.createdAt)} · **${activity.status}** · ${activity.description}${activity.detail ? ` — ${activity.detail}` : ""}`);
  }
  if (session.result) {
    lines.push("", "## Changed files", "");
    if (session.result.changeSet.length === 0) lines.push("No file changes were reported.");
    for (const change of session.result.changeSet) lines.push(`- \`${change.kind}\` ${change.path}`);
    if (session.result.diffStat) lines.push("", "```text", session.result.diffStat.trim(), "```");
    if (session.result.commits.length > 0) {
      lines.push("", "## Commits", "");
      for (const commit of session.result.commits) lines.push(`- ${commit}`);
    }
  }
  lines.push("", "---", "_Generated by AXION from recorded session data. Browser cookies, tokens and credentials are never included._");
  return lines.join("\n");
}

export function sanitizeExportText(text: string): string {
  // Defensive redaction for values that could have been pasted into a prompt by accident.
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[redacted private key]")
    .replace(/((?:authorization|bearer)\s*[:=]?\s*)([A-Za-z0-9._~+/=-]{16,})/gi, "$1[redacted]");
}

export function assistantMessages(messages: AgentMessage[]): AgentMessage[] {
  return messages.filter((message) => message.role === "assistant");
}
