"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchTripBundle, type TripBundle } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { errorMessage } from "@/lib/errors";
import { computeBalances, simplifyDebts } from "@/lib/money";
import type { Member, MemberBalance, Transfer } from "@/lib/types";
import { useSession } from "@/hooks/useSession";

export type LiveStatus = "connecting" | "live" | "offline";

interface TripCtx extends TripBundle {
  tripId: string;
  me: Member | null;
  isAdmin: boolean;
  /** Active member of an open trip: may add or edit things. */
  canWrite: boolean;
  isClosed: boolean;
  currency: string;
  memberById: Map<string, Member>;
  balances: MemberBalance[];
  transfers: Transfer[];
  live: LiveStatus;
  online: string[]; // member ids currently viewing
  refresh: () => Promise<void>;
  /** Runs a mutation, refreshes the trip, and toasts any error. Returns true on success. */
  act: (fn: () => Promise<unknown>, success?: string) => Promise<boolean>;
}

const Ctx = createContext<TripCtx | null>(null);

export function useTrip(): TripCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTrip must be used inside TripProvider");
  return v;
}

export type TripLoadState =
  | { state: "loading" }
  | { state: "error"; message: string; retry: () => void }
  | { state: "not-member" }
  | { state: "ready" };

const TABLES = [
  "trips",
  "members",
  "stops",
  "expenses",
  "expense_shares",
  "settlement_payments",
] as const;

export function TripProvider({
  tripId,
  children,
  fallback,
}: {
  tripId: string;
  children: React.ReactNode;
  fallback: (s: Exclude<TripLoadState, { state: "ready" }>) => React.ReactNode;
}) {
  const { user, loading: sessionLoading } = useSession();
  const qc = useQueryClient();
  const key = useMemo(() => ["trip", tripId] as const, [tripId]);
  const [live, setLive] = useState<LiveStatus>("connecting");
  const [online, setOnline] = useState<string[]>([]);

  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchTripBundle(tripId),
    enabled: !sessionLoading && Boolean(user),
    refetchInterval: () =>
      typeof document !== "undefined" && document.visibilityState === "visible"
        ? 20_000
        : false,
  });

  const data = query.data ?? null;
  const me = useMemo(
    () => data?.members.find((m) => m.user_id === user?.id) ?? null,
    [data, user],
  );

  // Realtime: any change to this trip's rows invalidates the cache (debounced).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const meId = me?.id;
  useEffect(() => {
    if (!user) return;
    const sb = supabase();
    const bump = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        qc.invalidateQueries({ queryKey: key });
        qc.invalidateQueries({ queryKey: ["activity", tripId] });
      }, 150);
    };
    let channel = sb.channel(`trip:${tripId}`, {
      config: { presence: { key: meId ?? user.id } },
    });
    for (const table of TABLES) {
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: table === "trips" ? `id=eq.${tripId}` : `trip_id=eq.${tripId}`,
        },
        bump,
      );
    }
    channel
      .on("presence", { event: "sync" }, () => {
        setOnline(Object.keys(channel.presenceState()));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLive("live");
          if (meId) channel.track({ member_id: meId });
          bump();
        } else if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setLive("offline");
        }
      });
    return () => {
      if (timer.current) clearTimeout(timer.current);
      sb.removeChannel(channel);
    };
  }, [tripId, user, meId, qc, key]);

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["activity", tripId] });
  }, [qc, key, tripId]);

  const act = useCallback(
    async (fn: () => Promise<unknown>, success?: string) => {
      try {
        await fn();
        await refresh();
        if (success) toast.success(success);
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        refresh();
        return false;
      }
    },
    [refresh],
  );

  const value = useMemo<TripCtx | null>(() => {
    if (!data) return null;
    const memberById = new Map(data.members.map((m) => [m.id, m]));
    const balances = computeBalances(
      data.members,
      data.expenses,
      data.shares,
      data.payments,
    );
    const transfers = simplifyDebts(
      balances.map((b) => ({
        memberId: b.memberId,
        seq: memberById.get(b.memberId)?.seq ?? 0,
        net: b.net,
      })),
    );
    const isClosed = data.trip.status === "closed";
    const active = Boolean(me && me.active_until == null);
    return {
      ...data,
      tripId,
      me,
      isAdmin: active && me?.role === "admin",
      canWrite: active && !isClosed,
      isClosed,
      currency: data.trip.base_currency,
      memberById,
      balances,
      transfers,
      live,
      online,
      refresh,
      act,
    };
  }, [data, me, tripId, live, online, refresh, act]);

  if (sessionLoading || (user && query.isLoading)) {
    return <>{fallback({ state: "loading" })}</>;
  }
  if (!user) return <>{fallback({ state: "not-member" })}</>;
  if (query.isError && !data) {
    return (
      <>
        {fallback({
          state: "error",
          message: errorMessage(query.error),
          retry: () => query.refetch(),
        })}
      </>
    );
  }
  if (!value || !value.me) return <>{fallback({ state: "not-member" })}</>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
