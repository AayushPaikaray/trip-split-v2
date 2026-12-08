import { supabase } from "./supabase";

export class AiUnavailable extends Error {
  reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

/** POSTs to one of the app's Gemini routes with the user's access token. */
export async function aiPost<T>(path: string, body: unknown): Promise<T> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AiUnavailable("unauthenticated");
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiUnavailable("network");
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json || json.error) {
    throw new AiUnavailable(json?.error ?? "unavailable");
  }
  return json;
}
