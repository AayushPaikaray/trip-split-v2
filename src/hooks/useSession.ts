"use client";

import { useCallback, useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { AppError, toAppError } from "@/lib/errors";

const NAME_KEY = "tripsplit:name";

export function rememberName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {}
}
export function recalledName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Signs in anonymously when there is no session yet. */
export async function ensureSignedIn(): Promise<User> {
  if (!isSupabaseConfigured) {
    throw new AppError(
      "UNKNOWN",
      "The app isn't connected to its database yet (missing Supabase settings).",
    );
  }
  const sb = supabase();
  const { data } = await sb.auth.getSession();
  if (data.session?.user) return data.session.user;
  const res = await sb.auth.signInAnonymously();
  if (res.error || !res.data.user) {
    throw toAppError(res.error ?? new Error("Sign-in failed"));
  }
  return res.data.user;
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    const sb = supabase();
    let alive = true;
    sb.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      setLoading(false);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const sb = supabase();
    const redirectTo = window.location.href;
    const { data } = await sb.auth.getSession();
    if (data.session?.user?.is_anonymous) {
      // Keep the guest's seats by attaching Google to the same user.
      const linked = await sb.auth.linkIdentity({
        provider: "google",
        options: { redirectTo },
      });
      if (!linked.error) return;
    }
    const res = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (res.error) throw toAppError(res.error);
  }, []);

  return {
    session,
    user: session?.user ?? null,
    loading,
    isGuest: Boolean(session?.user?.is_anonymous),
    signInWithGoogle,
  };
}
