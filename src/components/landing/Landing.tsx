"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowRight,
  ChevronRight,
  MapPinned,
  PlayCircle,
  Plus,
  ReceiptText,
  Scale,
  Users,
} from "lucide-react";
import { BusyButton, TextInput } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { CreateTripSheet } from "./CreateTripSheet";
import { InstallPrompt } from "@/components/trip/InstallPrompt";
import { createDemoTrip, myTrips } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { dateRange } from "@/lib/format";
import { isSupabaseConfigured } from "@/lib/supabase";
import { ensureSignedIn, recalledName, useSession } from "@/hooks/useSession";

const FEATURES = [
  {
    icon: MapPinned,
    title: "Plan the route together",
    body: "Any number of stops, a travel mode for every leg, and a live map everyone shares.",
  },
  {
    icon: ReceiptText,
    title: "Log expenses in seconds",
    body: "Type or say it. Late joiners and early leavers are only charged for their days.",
  },
  {
    icon: Scale,
    title: "Settle with the fewest payments",
    body: "Balances stay live through the trip; closing it gives a minimal, exact payment plan.",
  },
];

export function Landing() {
  const router = useRouter();
  const { user, loading } = useSession();
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState("");
  const [demoBusy, setDemoBusy] = useState(false);

  const trips = useQuery({
    queryKey: ["my-trips", user?.id],
    queryFn: myTrips,
    enabled: Boolean(user),
  });

  async function openDemo() {
    setDemoBusy(true);
    try {
      await ensureSignedIn();
      const id = await createDemoTrip(recalledName() || "Aman");
      router.push(`/trip/${id}/route`);
    } catch (e) {
      toast.error(errorMessage(e));
      setDemoBusy(false);
    }
  }

  const cleanCode = code.trim().toUpperCase();

  return (
    <main className="flex-1">
      <section className="brand-gradient text-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-10 pb-14 sm:pt-16 sm:pb-20">
          <div className="flex items-center gap-2 font-heading text-lg font-bold">
            <span className="flex size-8 items-center justify-center rounded-lg bg-white/15">
              <MapPinned className="size-5" />
            </span>
            TripSplit
          </div>
          <h1 className="max-w-2xl font-heading text-4xl leading-tight font-extrabold tracking-tight sm:text-5xl">
            Plan the trip together.
            <br />
            <span className="text-[#ffc078]">Split it fairly.</span>
          </h1>
          <p className="max-w-xl text-base text-white/85 sm:text-lg">
            One shared place for your group&apos;s route, expenses and balances, with a
            settlement that needs the fewest payments possible.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <BusyButton
              className="h-12 bg-brand px-5 text-base font-semibold text-brand-foreground hover:bg-brand/90"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-5" /> Create a trip
            </BusyButton>
            <BusyButton
              busy={demoBusy}
              variant="outline"
              className="h-12 border-white/40 bg-white/10 px-5 text-base text-white hover:bg-white/20 hover:text-white dark:border-white/40 dark:bg-white/10"
              onClick={openDemo}
            >
              <PlayCircle className="size-5" /> Try the demo trip
            </BusyButton>
          </div>
          <form
            className="flex max-w-sm gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (cleanCode.length >= 4) router.push(`/join/${cleanCode}`);
            }}
          >
            <TextInput
              aria-label="Join code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Have a join code?"
              maxLength={8}
              className="border-white/30 bg-white/10 tracking-widest text-white uppercase placeholder:tracking-normal placeholder:text-white/60 placeholder:normal-case dark:bg-white/10"
            />
            <BusyButton
              type="submit"
              disabled={cleanCode.length < 4}
              className="bg-white text-[#1e1b6b] hover:bg-white/90"
            >
              Join <ArrowRight className="size-4" />
            </BusyButton>
          </form>
        </div>
      </section>

      <div className="mx-auto -mt-8 flex max-w-5xl flex-col gap-8 px-4 pb-16">
        {!isSupabaseConfigured && (
          <div className="rounded-xl border border-destructive/40 bg-card p-4 text-sm">
            <p className="font-semibold text-destructive">Database not connected</p>
            <p className="text-muted-foreground">
              Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, then
              restart the app.
            </p>
          </div>
        )}

        {(loading || trips.isLoading || (trips.data?.length ?? 0) > 0) && (
          <section className="rounded-2xl border bg-card p-4 shadow-sm">
            <h2 className="mb-3 font-heading text-base font-semibold">Your trips</h2>
            {loading || trips.isLoading ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
              </div>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {trips.data!.map((t) => (
                  <li key={t.id}>
                    <Link
                      href={`/trip/${t.id}/${t.status === "closed" ? "summary" : "route"}`}
                      className="flex items-center gap-3 rounded-xl border p-3 transition-colors hover:bg-muted"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{t.name}</span>
                        <span className="flex items-center gap-2 text-xs text-muted-foreground">
                          {dateRange(t.start_date, t.end_date)}
                          <span className="inline-flex items-center gap-1">
                            <Users className="size-3" /> {t.member_count}
                          </span>
                        </span>
                      </span>
                      {t.status === "closed" ? (
                        <Badge variant="secondary">Closed</Badge>
                      ) : t.my_role === "admin" ? (
                        <Badge variant="outline">Admin</Badge>
                      ) : null}
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="grid gap-3 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border bg-card p-5 shadow-sm">
              <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-secondary text-primary">
                <f.icon className="size-5" />
              </span>
              <h3 className="font-heading font-semibold">{f.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </section>

        <div className="flex flex-col items-center gap-2 text-center text-xs text-muted-foreground">
          <InstallPrompt />
          <p>No sign-up needed. Open an invite link, enter your name, and you&apos;re in.</p>
        </div>
      </div>

      <CreateTripSheet open={createOpen} onOpenChange={setCreateOpen} />
    </main>
  );
}
