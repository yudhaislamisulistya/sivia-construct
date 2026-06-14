import { QueryClient } from "@tanstack/react-query";
import { PostgrestError } from "../lib/postgrest/index.js";

/**
 * Shared TanStack Query client. Retries are limited and never applied to
 * permission/validation errors (those are not transient).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (error instanceof PostgrestError) {
          if (error.isPermission || error.isValidation || error.isNotFound) return false;
        }
        return failureCount < 2;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    },
    mutations: {
      retry: false,
    },
  },
});
