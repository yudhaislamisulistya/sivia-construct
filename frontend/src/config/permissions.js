/**
 * Client-side permission helpers. These drive UX affordances ONLY — Row-Level
 * Security in PostgreSQL remains the authoritative gate. The UI must still handle
 * 403 responses from the server.
 *
 * A permission context (ctx):
 *   { mode, isAuthenticated, orgRole, projectRole, flags }
 *   flags ⊆ { can_edit, can_run_analysis, can_review, can_approve, can_export }
 */

const ORG_EDIT_ROLES = [
  "owner",
  "admin",
  "project_manager",
  "structural_engineer",
  "bridge_engineer",
  "steel_engineer",
  "concrete_engineer",
  "drafter",
];
const ORG_APPROVE_ROLES = ["owner", "admin", "project_manager", "reviewer"];
const ORG_ADMIN_ROLES = ["owner", "admin"];

function authed(ctx) {
  // In demo mode we permit affordances so the UI can be explored.
  if (ctx?.mode === "demo") return true;
  return Boolean(ctx?.isAuthenticated);
}

function orgHas(ctx, roles) {
  return ctx?.orgRole ? roles.includes(ctx.orgRole) : false;
}
function flag(ctx, name) {
  return Boolean(ctx?.flags?.[name]);
}

export function canCreateProject(ctx) {
  return authed(ctx) && (orgHas(ctx, ORG_ADMIN_ROLES.concat("project_manager")) || ctx?.mode === "demo");
}
export function canEditProject(ctx) {
  return authed(ctx) && (orgHas(ctx, ORG_EDIT_ROLES) || flag(ctx, "can_edit"));
}
export function canManageMembers(ctx) {
  return authed(ctx) && orgHas(ctx, ORG_ADMIN_ROLES.concat("project_manager"));
}
export function canCreateModel(ctx) {
  return canEditProject(ctx);
}
export function canEditModel(ctx) {
  return canEditProject(ctx);
}
export function canRunAnalysis(ctx) {
  return authed(ctx) && (orgHas(ctx, ORG_EDIT_ROLES) || flag(ctx, "can_run_analysis"));
}
export function canReview(ctx) {
  return authed(ctx) && (orgHas(ctx, ORG_APPROVE_ROLES) || flag(ctx, "can_review"));
}
export function canApprove(ctx) {
  return authed(ctx) && (orgHas(ctx, ORG_APPROVE_ROLES) || flag(ctx, "can_approve"));
}
export function canExport(ctx) {
  return authed(ctx) && (orgHas(ctx, ORG_EDIT_ROLES) || flag(ctx, "can_export"));
}

export const PERMISSIONS = {
  canCreateProject,
  canEditProject,
  canManageMembers,
  canCreateModel,
  canEditModel,
  canRunAnalysis,
  canReview,
  canApprove,
  canExport,
};
