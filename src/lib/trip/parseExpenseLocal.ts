import type { ExpenseCat, ISODate } from "@/lib/types";
import { addDays } from "./dates";
import type { ParsedExpense } from "./parsedExpense";

const CATEGORY_KEYWORDS: [ExpenseCat, RegExp][] = [
  ["food", /\b(dinner|lunch|breakfast|brunch|chai|tea|coffee|caf[eé]|snacks?|food|meal|restaurant|pizza|drinks?|beer|dhaba|thali)/i],
  ["transport", /\b(cab|taxi|auto|rickshaw|fuel|petrol|diesel|train|bus|flight|uber|ola|scooter|bike|metro|toll|parking|rental)/i],
  ["stay", /\b(hotel|hostel|airbnb|resort|homestay|room|lodge|stay)/i],
  ["activities", /\b(tickets?|entry|museum|safari|tour|guide|boat|ride|fort|show|trek)/i],
  ["shopping", /\b(souvenirs?|shopping|gifts?|market)/i],
];

const AMOUNT = String.raw`(\d[\d,]*(?:\.\d+)?)`;
const CURRENCY = String.raw`(?:₹|\brs\.?|\binr)?\s*`;
const SELF = /^(i|me|myself)$/i;
const ALL = /^(everyone|everybody|all|all of us|the group|the whole group|us all)$/i;

export function guessCategory(text: string): ExpenseCat | null {
  for (const [cat, re] of CATEGORY_KEYWORDS) if (re.test(text)) return cat;
  return null;
}

function cleanName(s: string): string {
  const t = s.trim();
  return SELF.test(t) ? "me" : t;
}

function cleanTitle(s: string): string | null {
  const t = s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(for|on)\s+/i, "")
    .replace(/\s+(for|on|and|split)$/i, "")
    .replace(/[.,;:!]+$/, "")
    .trim();
  return t === "" ? null : t;
}

/**
 * Deterministic free-text → expense fields (the no-Gemini fallback of spec
 * 11.6). Understands "<name|I> paid <amount> [for] <title>", an optional
 * "split with|between|among <names|everyone>" tail, "today" / "yesterday" /
 * "day N", and falls back to "<title> <amount>". Unknown parts stay null.
 */
export function parseExpenseLocal(
  text: string,
  opts: { today: ISODate; tripStart?: ISODate },
): ParsedExpense {
  let rest = text.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");

  // Date words.
  const found: { date: ISODate | null } = { date: null };
  const take = (re: RegExp, resolve: (m: RegExpMatchArray) => ISODate | null) => {
    if (found.date !== null) return;
    const m = rest.match(re);
    if (!m) return;
    const d = resolve(m);
    if (d === null) return;
    found.date = d;
    rest = rest.replace(re, " ").replace(/\s+/g, " ").trim();
  };
  take(/\b(?:the\s+)?day before yesterday\b/i, () => addDays(opts.today, -2));
  take(/\byesterday\b/i, () => addDays(opts.today, -1));
  take(/\b(?:today|tonight|this morning|this evening)\b/i, () => opts.today);
  take(/\b(?:on\s+)?day\s+(\d{1,2})\b/i, (m) =>
    opts.tripStart && Number(m[1]) >= 1 ? addDays(opts.tripStart, Number(m[1]) - 1) : null,
  );

  // Split tail.
  let participants: ParsedExpense["participants"] = null;
  let includePayer = false;
  const tail = rest.match(
    /\s*,?\s*\b(?:(?:split|shared?|divided)\s+(?:equally\s+)?(with|between|among|amongst)|(between|among|amongst))\s+(.+)$/i,
  );
  if (tail && tail.index !== undefined) {
    const who = tail[3].trim();
    if (ALL.test(who)) {
      participants = "all";
    } else if (!/\b(except|but not|without)\b/i.test(who)) {
      const names = who
        .split(/\s*(?:,|&|\band\b)\s*/i)
        .map(cleanName)
        .filter((n) => n !== "");
      if (names.length > 0) {
        participants = names;
        includePayer = (tail[1] ?? "").toLowerCase() === "with";
      }
    }
    rest = rest.slice(0, tail.index).trim();
  } else {
    const bare = rest.match(/\s*,?\s*\b(?:split|shared?)(?:\s+equally)?$/i);
    if (bare && bare.index !== undefined) {
      participants = "all";
      rest = rest.slice(0, bare.index).trim();
    }
  }

  // Payer, amount, title.
  let paid_by: string | null = null;
  let amount: string | null = null;
  let titleRaw = rest;
  const paid = rest.match(
    new RegExp(String.raw`^(.+?)\s+paid\s+${CURRENCY}${AMOUNT}\s*(?:(?:rupees|rs\.?|bucks)\s+)?(?:for\s+)?(.*)$`, "i"),
  );
  if (paid) {
    paid_by = cleanName(paid[1]);
    amount = paid[2];
    titleRaw = paid[3];
  } else {
    const any = rest.match(new RegExp(String.raw`${CURRENCY}${AMOUNT}(?:\s*(?:rupees|rs\.?|bucks)\b)?`, "i"));
    if (any && any.index !== undefined) {
      amount = any[1];
      titleRaw = `${rest.slice(0, any.index)} ${rest.slice(any.index + any[0].length)}`;
    }
  }
  if (amount !== null) amount = amount.replace(/,$/, "");

  if (Array.isArray(participants) && includePayer && paid_by !== null) {
    const lower = participants.map((n) => n.toLowerCase());
    if (!lower.includes(paid_by.toLowerCase())) participants = [paid_by, ...participants];
  }

  const title = cleanTitle(titleRaw);
  return {
    title,
    amount,
    category: title === null ? null : guessCategory(title),
    date: found.date,
    paid_by,
    participants,
    split: participants === null ? null : "equal",
    exact: null,
  };
}
