import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { checkHealth } from "../services/health.js";

/** True while the document is visible (used to pause polling on hidden tabs). */
function useDocumentVisible() {
  const [visible, setVisible] = useState(() => (typeof document === "undefined" ? true : !document.hidden));
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

export function useConnectionStatus() {
  const visible = useDocumentVisible();
  const query = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => checkHealth(signal),
    refetchInterval: visible ? 60_000 : false,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: 0,
  });

  const status = query.isLoading
    ? "connecting"
    : query.data?.status ?? (query.isError ? "disconnected" : "connecting");

  return {
    status, // connecting | connected | degraded | disconnected | auth-required
    responseTime: query.data?.responseTime ?? null,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}
