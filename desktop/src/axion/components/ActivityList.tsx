import { memo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Circle, LoaderCircle, ShieldAlert, XCircle } from "lucide-react";
import type { AgentActivity, ActivityStatus } from "../types";
import { Badge } from "./ui";

const STATUS_META: Record<ActivityStatus, { label: string; icon: typeof Circle; tone: "neutral" | "info" | "success" | "error" | "warning"; spin?: boolean }> = {
  pending: { label: "Pending", icon: Circle, tone: "neutral" },
  running: { label: "Running", icon: LoaderCircle, tone: "info", spin: true },
  completed: { label: "Completed", icon: CheckCircle2, tone: "success" },
  failed: { label: "Failed", icon: XCircle, tone: "error" },
  requires_approval: { label: "Needs approval", icon: ShieldAlert, tone: "warning" },
};

function timeOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

interface ActivityRowProps {
  activity: AgentActivity;
  expanded: boolean;
  onToggle: () => void;
}

const ActivityRow = memo(function ActivityRow({ activity, expanded, onToggle }: ActivityRowProps) {
  const meta = STATUS_META[activity.status] ?? STATUS_META.pending;
  const Icon = meta.icon;
  const isTerminal = activity.type === "CommandCompleted" && activity.commandKind === "RunCommand";
  const terminalOutput = activity.output ?? "";
  const detail = isTerminal
    ? terminalOutput.trim().length > 0
      ? terminalOutput
      : activity.detail || "(no output)"
    : activity.expandable ?? activity.detail;
  const expandable = Boolean(detail && detail.trim().length > 0);
  return (
    <li className={`activity-row activity-${activity.status}`} data-type={activity.type}>
      <div className="activity-rail">
        <span className={`activity-icon tone-${meta.tone}`}>
          <Icon size={15} strokeWidth={2} className={meta.spin ? "spin" : undefined} aria-hidden />
        </span>
      </div>
      <div className="activity-body">
        <div className="activity-head">
          <button
            type="button"
            className="activity-title"
            onClick={expandable ? onToggle : undefined}
            aria-expanded={expandable ? expanded : undefined}
            disabled={!expandable}
          >
            {expandable && (expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />)}
            <span>{activity.description}</span>
          </button>
          <div className="activity-meta">
            {isTerminal && typeof activity.exitCode === "number" && (
              <Badge tone={activity.exitCode === 0 ? "success" : "error"}>exit {activity.exitCode}</Badge>
            )}
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <time dateTime={activity.createdAt} title={new Date(activity.createdAt).toLocaleString()}>{timeOf(activity.createdAt)}</time>
          </div>
        </div>
        <div className="activity-sub">
          <span className="activity-type">{activity.type}</span>
          {activity.detail && !expanded && <span className="activity-preview">{activity.detail}</span>}
        </div>
        {isTerminal && terminalOutput && (
          <pre className={`activity-terminal${expanded ? " expanded" : ""}`}>{terminalOutput}</pre>
        )}
        {!isTerminal && expandable && expanded && (
          <pre className="activity-detail">{detail}</pre>
        )}
      </div>
    </li>
  );
});

interface ActivityListProps {
  activities: AgentActivity[];
  emptyTitle?: string;
  emptyMessage?: string;
}

export const ActivityList = memo(function ActivityList({ activities, emptyTitle = "No activity yet", emptyMessage = "Real engine activity will appear here as the agent works." }: ActivityListProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  if (activities.length === 0) {
    return (
      <div className="activity-empty">
        <strong>{emptyTitle}</strong>
        <span>{emptyMessage}</span>
      </div>
    );
  }
  return (
    <ol className="activity-list">
      {activities.map((activity) => (
        <ActivityRow
          key={activity.id}
          activity={activity}
          expanded={expanded.has(activity.id)}
          onToggle={() =>
            setExpanded((previous) => {
              const next = new Set(previous);
              if (next.has(activity.id)) next.delete(activity.id);
              else next.add(activity.id);
              return next;
            })
          }
        />
      ))}
    </ol>
  );
});
