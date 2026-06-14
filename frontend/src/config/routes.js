/**
 * Centralised route paths + builders. Never hard-code paths in components.
 */
export const routes = {
  root: "/",
  login: "/login",
  signup: "/signup",
  dashboard: "/dashboard",

  organizations: "/organizations",
  organization: (id) => `/organizations/${id}`,

  projects: "/projects",
  projectNew: "/projects/new",
  project: (id) => `/projects/${id}`,
  projectOverview: (id) => `/projects/${id}/overview`,
  projectMembers: (id) => `/projects/${id}/members`,
  projectModules: (id) => `/projects/${id}/modules`,
  projectModels: (id) => `/projects/${id}/models`,
  projectAnalysis: (id) => `/projects/${id}/analysis`,
  projectDesignChecks: (id) => `/projects/${id}/design-checks`,
  projectReports: (id) => `/projects/${id}/reports`,
  projectFiles: (id) => `/projects/${id}/files`,
  projectSettings: (id) => `/projects/${id}/settings`,

  modules: "/modules",
  module: (slug) => `/modules/${slug}`,

  workspace: (projectId, instanceId) => `/workspace/${projectId}/${instanceId}`,
  workspaceRevision: (projectId, instanceId, revisionId) =>
    `/workspace/${projectId}/${instanceId}/revision/${revisionId}`,

  analysisRun: (id) => `/analysis-runs/${id}`,
  report: (id) => `/reports/${id}`,

  settings: "/settings",
  settingsProfile: "/settings/profile",
  settingsAppearance: "/settings/appearance",
  settingsConnection: "/settings/connection",

  authRequired: "/auth-required",
  notFound: "/not-found",
};
