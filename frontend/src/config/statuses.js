/**
 * UI status maps mirroring the CHECK constraints in database/init.sql.
 * Each entry: { label, tone }. tone ∈ neutral|accent|analysis|success|warning|danger.
 */

export const PROJECT_STATUS = {
  planning: { label: "Planning", tone: "neutral" },
  active: { label: "Active", tone: "accent" },
  on_hold: { label: "On Hold", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  archived: { label: "Archived", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const INSTANCE_STATUS = {
  draft: { label: "Draft", tone: "neutral" },
  modeling: { label: "Modeling", tone: "accent" },
  ready_for_analysis: { label: "Ready", tone: "accent" },
  analyzing: { label: "Analyzing", tone: "analysis" },
  analyzed: { label: "Analyzed", tone: "analysis" },
  under_review: { label: "Under Review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  archived: { label: "Archived", tone: "neutral" },
};

export const REVISION_STATUS = {
  draft: { label: "Draft", tone: "neutral" },
  submitted: { label: "Submitted", tone: "accent" },
  under_review: { label: "Under Review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  superseded: { label: "Superseded", tone: "neutral" },
};

export const RUN_STATUS = {
  queued: { label: "Queued", tone: "neutral" },
  preparing: { label: "Preparing", tone: "accent" },
  running: { label: "Running", tone: "analysis" },
  completed: { label: "Completed", tone: "success" },
  completed_with_warnings: { label: "Completed · Warnings", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const EXPORT_STATUS = {
  queued: { label: "Queued", tone: "neutral" },
  processing: { label: "Processing", tone: "analysis" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const REPORT_STATUS = {
  draft: { label: "Draft", tone: "neutral" },
  generating: { label: "Generating", tone: "analysis" },
  generated: { label: "Generated", tone: "accent" },
  approved: { label: "Approved", tone: "success" },
  archived: { label: "Archived", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
};

export const DESIGN_CHECK_SET_STATUS = {
  draft: { label: "Draft", tone: "neutral" },
  running: { label: "Running", tone: "analysis" },
  completed: { label: "Completed", tone: "accent" },
  reviewed: { label: "Reviewed", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};

export function lookupStatus(map, value, fallbackTone = "neutral") {
  return map[value] || { label: value ? String(value) : "—", tone: fallbackTone };
}
