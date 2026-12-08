import { NextResponse } from "next/server";
import { z } from "zod";
import { aiError, allow, clip, geminiJson, requireUser } from "@/lib/server/gemini";

const MODES = ["car", "bus", "train", "flight", "bike", "walk"] as const;

const out = z.object({
  stops: z
    .array(
      z.object({
        name: z.string().min(1),
        region: z.string(),
        nights: z.number(),
        mode_from_prev: z.enum(MODES),
        note: z.string(),
      }),
    )
    .max(12),
});

const schema = {
  type: "OBJECT",
  properties: {
    stops: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          region: { type: "STRING" },
          nights: { type: "INTEGER" },
          mode_from_prev: { type: "STRING", enum: [...MODES] },
          note: { type: "STRING" },
        },
        required: ["name", "region", "nights", "mode_from_prev", "note"],
      },
    },
  },
  required: ["stops"],
};

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY) return aiError("not_configured");
  const user = await requireUser(request);
  if (!user) return aiError("unauthenticated");
  if (!allow(user, 8)) return aiError("rate_limited");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const origin = clip(body?.origin, 80);
  const destination = clip(body?.destination, 80);
  if (!origin || !destination) return aiError("bad_request");
  const existing = Array.isArray(body?.existingStops)
    ? body!.existingStops.slice(0, 30).map((s) => clip(s, 80))
    : [];

  const res = await geminiJson({
    system:
      "You plan the intermediate stops of a group trip. Return 1 to 6 real towns or cities that lie sensibly between the origin and the destination, in travel order. " +
      "Do not include the origin, the destination, or any stop already on the route. " +
      "'name' is the place name only; 'region' is its state or country; 'nights' fits the trip length; " +
      "'mode_from_prev' is the most practical way to arrive from the previous stop; 'note' is one short sentence on why to stop there. " +
      "Never mention prices or costs.",
    user: `Request: ${clip(body?.prompt, 300)}\nOrigin: ${origin}\nDestination: ${destination}\nDates: ${clip(body?.startDate, 10)} to ${clip(body?.endDate, 10)}\nAlready on the route: ${existing.join(", ") || "none"}`,
    schema,
    validate: out,
  });
  if (!res.ok) return aiError(res.reason);
  const skip = new Set(existing.map((s) => s.toLowerCase()));
  const stops = res.data.stops
    .filter((s) => !skip.has(s.name.trim().toLowerCase()))
    .slice(0, 8)
    .map((s) => ({ ...s, name: s.name.trim().slice(0, 80), nights: Math.max(0, Math.min(14, Math.round(s.nights))) }));
  return NextResponse.json({ stops });
}
