import "server-only";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { ZodType } from "zod";

export type AiFailure = "not_configured" | "unauthenticated" | "rate_limited" | "unavailable" | "bad_request";

const STATUS: Record<AiFailure, number> = {
  not_configured: 503,
  unauthenticated: 401,
  rate_limited: 429,
  unavailable: 502,
  bad_request: 400,
};

export function aiError(reason: AiFailure) {
  return NextResponse.json({ error: reason }, { status: STATUS[reason] });
}

/** Resolves the caller from the Supabase access token in the Authorization header. */
export async function requireUser(request: Request): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!url || !key || !token) return null;
  try {
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return null;
    return data.user.id;
  } catch {
    return null;
  }
}

// Best-effort per-user throttle (per server instance).
const hits = new Map<string, number[]>();
export function allow(userId: string, perMinute = 15): boolean {
  const now = Date.now();
  const list = (hits.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= perMinute) {
    hits.set(userId, list);
    return false;
  }
  list.push(now);
  hits.set(userId, list);
  if (hits.size > 2000) hits.clear();
  return true;
}

const FALLBACK_MODELS = ["gemini-2.5-flash", "gemini-flash-latest"];

async function callOnce(model: string, apiKey: string, system: string, user: string, schema: unknown) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    return await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: "application/json",
            responseSchema: schema,
          },
        }),
      },
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks Gemini for JSON matching `schema` (Gemini's OpenAPI-style schema) and
 * validates it with zod. Retries once on malformed output. The model is only
 * ever used for suggestions and text extraction, never for money maths.
 */
export async function geminiJson<T>(opts: {
  system: string;
  user: string;
  schema: unknown;
  validate: ZodType<T>;
}): Promise<{ ok: true; data: T } | { ok: false; reason: AiFailure }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { ok: false, reason: "not_configured" };
  const models = [process.env.GEMINI_MODEL, ...FALLBACK_MODELS].filter(
    (m, i, a): m is string => Boolean(m) && a.indexOf(m) === i,
  );

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await callOnce(model, apiKey, opts.system, opts.user, opts.schema);
      } catch {
        return { ok: false, reason: "unavailable" };
      }
      if (res.status === 429) return { ok: false, reason: "rate_limited" };
      if (res.status === 404 || res.status === 400) break; // unknown model: try the next one
      if (!res.ok) return { ok: false, reason: "unavailable" };
      try {
        const json = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        const parsed = opts.validate.safeParse(JSON.parse(text));
        if (parsed.success) return { ok: true, data: parsed.data };
      } catch {
        /* malformed: retry once */
      }
    }
  }
  return { ok: false, reason: "unavailable" };
}

export function clip(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}
