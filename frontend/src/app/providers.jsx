import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { queryClient } from "./queryClient.js";
import { AuthProvider } from "../features/auth/index.js";
import { TooltipProvider } from "../components/ui/Tooltip.jsx";
import { useThemeStore } from "../stores/themeStore.js";

export function AppProviders({ children }) {
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          {children}
          <Toaster
            position="bottom-right"
            theme={resolvedTheme}
            toastOptions={{
              style: {
                background: "var(--panel)",
                border: "1px solid var(--border-strong)",
                color: "var(--text)",
                fontSize: "var(--text-sm)",
              },
            }}
          />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
