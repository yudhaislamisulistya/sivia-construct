import { RouterProvider } from "react-router-dom";
import { isEnvironmentValid } from "./environment.js";
import { AppProviders } from "./providers.jsx";
import { ErrorBoundary } from "./ErrorBoundary.jsx";
import { router } from "./router.jsx";
import EnvironmentError from "../pages/EnvironmentError.jsx";

export default function App() {
  if (!isEnvironmentValid) {
    return <EnvironmentError />;
  }
  return (
    <ErrorBoundary>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </ErrorBoundary>
  );
}
