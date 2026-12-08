import { NextResponse } from "next/server";
import { z } from "zod";
import { aiError, allow, clip, geminiJson, requireUser } from "@/lib/server/gemini";

const out = z.object({
  places: z.array(z.object({ name: z.string(), why: z.string() })).max(8),
  food: z.array(z.object({ name: z.string(), what: z.string() })).max(8),
  tips: z.array(z.string()).max(6),
});

const schema = {
  type: "OBJECT",
  properties: {
    places: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: { type: "STRING" }, why: { type: "STRING" } },
        required: ["name", "why"],
      },
    },
    food: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: { type: "STRING" }, what: { type: "STRING" } },
        required: ["name", "what"],
      },
    },
    tips: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["places", "food", "tips"],
};

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY) return aiError("not_configured");
  const user = await requireUser(request);
  if (!user) return aiError("unauthenticated");
  if (!allow(user)) return aiError("rate_limited");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const stop = clip(body?.stopName, 80);
  if (!stop) return aiError("bad_request");

  const res = await geminiJson({
    system:
      "You are a concise local travel guide. Suggest real, well-known places and dishes only. " +
      "Give at most 5 places to visit, 4 local foods and 3 practical tips. Each 'why'/'what' is one short phrase (max 12 words). " +
      "Never mention prices, costs or money.",
    user: `Stop: ${stop}\nTrip: ${clip(body?.tripName, 80)}\nMonth: ${clip(body?.month, 20)}\nLength of stay (minutes): ${clip(body?.stayMinutes, 8) || "unknown"}`,
    schema,
    validate: out,
  });
  if (!res.ok) return aiError(res.reason);
  return NextResponse.json({
    suggestions: {
      places: res.data.places.slice(0, 5),
      food: res.data.food.slice(0, 4),
      tips: res.data.tips.slice(0, 3),
    },
  });
}
