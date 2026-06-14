import { StatusBadge } from "../ui/Badge.jsx";
import { RUN_STATUS, REVISION_STATUS } from "../../config/statuses.js";
import { cn } from "../../utils/cn.js";

export function RunStatusBadge({ status }) {
  return <StatusBadge map={RUN_STATUS} value={status} />;
}

export function RevisionBadge({ status, revisionNumber }) {
  return (
    <span className="row gap-1">
      {revisionNumber != null ? <span className="badge badge-neutral mono">r{revisionNumber}</span> : null}
      <StatusBadge map={REVISION_STATUS} value={status} dot={false} />
    </span>
  );
}

/** Small monospace node/element identity chips for inspectors and tables. */
export function NodeBadge({ number, code, className }) {
  return (
    <span className={cn("badge badge-accent mono", className)} style={{ borderRadius: "var(--radius-xs)" }}>
      N{number ?? "?"}{code ? `·${code}` : ""}
    </span>
  );
}

export function MemberBadge({ number, code, className }) {
  return (
    <span className={cn("badge badge-analysis mono", className)} style={{ borderRadius: "var(--radius-xs)" }}>
      M{number ?? "?"}{code ? `·${code}` : ""}
    </span>
  );
}
