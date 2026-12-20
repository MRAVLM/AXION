import { STATUS_LABEL } from "../theme";
import type { AgentStatus } from "../types";
import { cx } from "./ui";

export function AgentStatusBadge({ status, compact = false }: { status: AgentStatus; compact?: boolean }) {
  const pulse = status === "starting" || status === "thinking";
  return (
    <span className={cx("agent-status", `status-${status}`, pulse && "is-thinking", compact && "compact")} data-status={status} title={`Agent state: ${STATUS_LABEL[status]}`}>
      <span className="agent-status-dot" aria-hidden />
      {!compact && <span>{STATUS_LABEL[status]}</span>}
    </span>
  );
}
