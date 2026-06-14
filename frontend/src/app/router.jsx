/* eslint-disable react-refresh/only-export-components -- this is the route config module, not a component file */
import { Suspense, lazy } from "react";
import { createBrowserRouter } from "react-router-dom";
import { AppShell } from "../components/construct/AppShell.jsx";
import { LoadingState } from "../components/ui/States.jsx";
import NotFound from "../pages/NotFound.jsx";
import AuthRequired from "../pages/AuthRequired.jsx";
import Placeholder from "../pages/Placeholder.jsx";

const LandingPage = lazy(() => import("../features/auth/pages/LandingPage.jsx"));
const LoginPage = lazy(() => import("../features/auth/pages/LoginPage.jsx"));
const SignupPage = lazy(() => import("../features/auth/pages/SignupPage.jsx"));

const DashboardPage = lazy(() => import("../features/dashboard/pages/DashboardPage.jsx"));
const ProjectListPage = lazy(() => import("../features/projects/pages/ProjectListPage.jsx"));
const ProjectCreatePage = lazy(() => import("../features/projects/pages/ProjectCreatePage.jsx"));
const ProjectDetailPage = lazy(() => import("../features/projects/pages/ProjectDetailPage.jsx"));
const ModuleCatalogPage = lazy(() => import("../features/modules/pages/ModuleCatalogPage.jsx"));
const ModuleDetailPage = lazy(() => import("../features/modules/pages/ModuleDetailPage.jsx"));
const SettingsPage = lazy(() => import("../features/settings/pages/SettingsPage.jsx"));
const WorkspacePage = lazy(() => import("../features/workspace/pages/WorkspacePage.jsx"));
const AnalysisRunDetailPage = lazy(() => import("../features/analysis/pages/AnalysisRunDetailPage.jsx"));
const ReportDetailPage = lazy(() => import("../features/reports/pages/ReportDetailPage.jsx"));

function S({ children }) {
  return <Suspense fallback={<div className="app-content-inner"><LoadingState /></div>}>{children}</Suspense>;
}

export const router = createBrowserRouter([
  // Public (no app shell)
  { path: "/", element: <S><LandingPage /></S> },
  { path: "/login", element: <S><LoginPage /></S> },
  { path: "/signup", element: <S><SignupPage /></S> },

  // Application (with shell)
  {
    element: <AppShell />,
    children: [
      { path: "dashboard", element: <S><DashboardPage /></S> },

      { path: "projects", element: <S><ProjectListPage /></S> },
      { path: "projects/new", element: <S><ProjectCreatePage /></S> },
      { path: "projects/:projectId", element: <S><ProjectDetailPage /></S> },
      { path: "projects/:projectId/:tab", element: <S><ProjectDetailPage /></S> },

      { path: "modules", element: <S><ModuleCatalogPage /></S> },
      { path: "modules/:slug", element: <S><ModuleDetailPage /></S> },

      { path: "organizations", element: <Placeholder title="Organizations" /> },
      { path: "organizations/:organizationId", element: <Placeholder title="Organization" /> },

      { path: "workspace/:projectId/:moduleInstanceId", element: <S><WorkspacePage /></S> },
      { path: "workspace/:projectId/:moduleInstanceId/revision/:revisionId", element: <S><WorkspacePage /></S> },

      { path: "analysis-runs/:analysisRunId", element: <S><AnalysisRunDetailPage /></S> },
      { path: "reports/:reportId", element: <S><ReportDetailPage /></S> },

      { path: "settings", element: <S><SettingsPage /></S> },
      { path: "settings/:section", element: <S><SettingsPage /></S> },

      { path: "auth-required", element: <AuthRequired /> },
      { path: "not-found", element: <NotFound /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
