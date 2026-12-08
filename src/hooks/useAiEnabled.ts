"use client";

import { useQuery } from "@tanstack/react-query";

/** True when the server has a Gemini key. AI-only UI hides otherwise. */
export function useAiEnabled(): boolean {
  const q = useQuery({
    queryKey: ["ai-status"],
    queryFn: async () => {
      const res = await fetch("/api/ai/status");
      const json = (await res.json()) as { enabled?: boolean };
      return Boolean(json.enabled);
    },
    staleTime: Infinity,
    retry: 0,
  });
  return q.data ?? false;
}
