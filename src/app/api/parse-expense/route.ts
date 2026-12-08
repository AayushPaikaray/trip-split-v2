import { NextResponse } from "next/server";
import { z } from "zod";
import { aiError, allow, clip, geminiJson, requireUser } from "@/lib/server/gemini";
import { parsedExpenseSchema } from "@/lib/trip/parsedExpense";

const nullable = (type: string, extra: Record<string, unknown> = {}) => ({ type, nullable: true, ...extra });

const schema = {
  type: "OBJECT",
  properties: {
    title: nullable("STRING"),
    amount: nullable("STRING"),
    category: nullable("STRING", { enum: ["stay", "food", "transport", "activities", "shopping", "other"] }),
    date: nullable("STRING"),
    paid_by: nullable("STRING"),
    everyone: { type: "BOOLEAN" },
    participants: nullable("ARRAY", { items: { type: "STRING" } }),
    split: nullable("STRING", { enum: ["equal", "exact"] }),
    exact: nullable("ARRAY", {
      items: {
        type: "OBJECT",
        properties: { name: { type: "STRING" }, amount: { type: "STRING" } },
        required: ["name", "amount"],
      },
    }),
  },
  required: ["title", "amount", "category", "date", "paid_by", "everyone", "participants", "split", "exact"],
};

// The model reports "everyone" as a flag; the app turns it into the people who
// were actually on the trip that day.
const modelOut = parsedExpenseSchema.omit({ participants: true }).extend({
  everyone: z.boolean(),
  participants: z.array(z.string()).nullable(),
});

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY) return aiError("not_configured");
  const user = await requireUser(request);
  if (!user) return aiError("unauthenticated");
  if (!allow(user, 30)) return aiError("rate_limited");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const text = clip(body?.text, 300);
  if (!text) return aiError("bad_request");
  const members = Array.isArray(body?.members) ? body!.members.slice(0, 40).map((m) => clip(m, 40)) : [];

  const res = await geminiJson({
    system:
      "You extract the fields of one shared trip expense from a short sentence. " +
      "Copy the amount exactly as the person stated it, as a plain decimal string without currency symbols; never calculate, convert or split amounts yourself. " +
      "Use null for anything not stated. 'paid_by' and names must be copied from the member list when they match, or \"me\" when the speaker means themselves. " +
      "Set 'everyone' true when the split is among the whole group ('everyone', 'all of us'); for 'everyone except X' list the remaining member names in 'participants'. " +
      "Use split 'exact' with 'exact' rows only when specific per-person amounts are stated; otherwise 'equal' if a split is mentioned. " +
      "Resolve relative dates ('yesterday', 'day 2', 'on the 4th') to an ISO date (YYYY-MM-DD) using the given today and trip dates. " +
      "The title is a short label for what was bought (2-5 words), not the whole sentence.",
    user: `Sentence: ${text}\nSpeaker: ${clip(body?.me, 40)}\nMembers: ${members.join(", ")}\nToday: ${clip(body?.today, 10)}\nTrip: ${clip(body?.tripStart, 10)} to ${clip(body?.tripEnd, 10)} (day 1 is the first date)\nCurrency: ${clip(body?.currency, 3)}`,
    schema,
    validate: modelOut,
  });
  if (!res.ok) return aiError(res.reason);
  const { everyone, participants, ...rest } = res.data;
  return NextResponse.json({
    parsed: {
      ...rest,
      participants: participants && participants.length > 0 ? participants : everyone ? "all" : null,
    },
  });
}
