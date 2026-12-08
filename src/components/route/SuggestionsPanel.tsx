"use client";

import { useState } from "react";
import { Landmark, Lightbulb, RefreshCw, Sparkles, Utensils } from "lucide-react";
import { BusyButton } from "@/components/common";
import { useTrip } from "@/components/trip/TripProvider";
import { aiPost } from "@/lib/aiClient";
import { updateStop } from "@/lib/api";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import type { Stop, StopSuggestions } from "@/lib/types";

/** AI ideas for a stop (places, food, tips). Cached on the stop for the whole group. */
export function SuggestionsPanel({ stop }: { stop: Stop }) {
  const t = useTrip();
  const ai = useAiEnabled();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const cached = stop.ai_suggestions && stop.ai_for_name === stop.name ? stop.ai_suggestions : null;
  const [fresh, setFresh] = useState<StopSuggestions | null>(null);
  const data = fresh ?? cached;

  if (!ai && !data) return null;

  async function load() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await aiPost<{ suggestions: StopSuggestions }>("/api/suggest", {
        stopName: stop.name,
        tripName: t.trip.name,
        month: new Date(stop.arrive_at ?? t.trip.start_date).toLocaleString("en", { month: "long" }),
        stayMinutes: stop.stay_minutes,
      });
      setFresh(res.suggestions);
      if (t.canWrite) {
        // Share with the group; ignore failures (it's only a cache).
        updateStop(stop.id, { ai_suggestions: res.suggestions, ai_for_name: stop.name }, null)
          .then(() => t.refresh())
          .catch(() => {});
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-brand/40 bg-brand/5 p-3" data-tour="suggestions">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="size-4 text-brand" /> Ideas for {stop.name}
        </h3>
        {ai && (
          <BusyButton busy={busy} variant="outline" className="h-9" onClick={load}>
            {data ? (
              <>
                <RefreshCw className="size-3.5" /> Refresh
              </>
            ) : (
              "Get ideas"
            )}
          </BusyButton>
        )}
      </div>
      {failed && (
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          Suggestions are unavailable right now. Everything else works as usual; try again in a bit.
        </p>
      )}
      {data ? (
        <div className="mt-3 flex flex-col gap-3 text-sm">
          {data.places.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Landmark className="size-3.5" /> Places to visit
              </p>
              <ul className="flex flex-col gap-1">
                {data.places.map((p) => (
                  <li key={p.name}>
                    <span className="font-medium">{p.name}</span>
                    <span className="text-muted-foreground"> · {p.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.food.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Utensils className="size-3.5" /> Local food
              </p>
              <ul className="flex flex-col gap-1">
                {data.food.map((f) => (
                  <li key={f.name}>
                    <span className="font-medium">{f.name}</span>
                    <span className="text-muted-foreground"> · {f.what}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.tips.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Lightbulb className="size-3.5" /> Tips
              </p>
              <ul className="flex list-disc flex-col gap-1 pl-5">
                {data.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">AI-generated suggestions. Check details before you go.</p>
        </div>
      ) : (
        !failed && (
          <p className="mt-1 text-xs text-muted-foreground">
            Places to see, what to eat and local tips, shared with the whole group.
          </p>
        )
      )}
    </section>
  );
}
