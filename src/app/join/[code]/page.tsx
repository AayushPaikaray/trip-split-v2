"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, MapPinned, SearchX, Users } from "lucide-react";
import { BusyButton, Chip, EmptyState, Field, TextInput } from "@/components/common";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { getTripPreview, joinTrip } from "@/lib/api";
import { errorMessage, toAppError } from "@/lib/errors";
import { dateRange } from "@/lib/format";
import { ensureSignedIn, recalledName, rememberName, useSession } from "@/hooks/useSession";

export default function JoinPage() {
  const { code: raw } = useParams<{ code: string }>();
  const code = decodeURIComponent(raw ?? "").trim().toUpperCase();
  const router = useRouter();
  const { signInWithGoogle } = useSession();
  const [ready, setReady] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [claim, setClaim] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The preview is only readable by a signed-in (guest) user.
  useEffect(() => {
    setName(recalledName());
    ensureSignedIn()
      .then(() => setReady(true))
      .catch((e) => setSignInError(errorMessage(e)));
  }, []);

  const preview = useQuery({
    queryKey: ["preview", code],
    queryFn: () => getTripPreview(code),
    enabled: ready,
    retry: (n, e) => toAppError(e).code !== "TS404" && n < 1,
  });

  const p = preview.data;
  useEffect(() => {
    if (p?.already_member) router.replace(`/trip/${p.trip_id}/route`);
  }, [p, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      rememberName(name.trim());
      const id = await joinTrip(code, name.trim(), claim);
      router.replace(`/trip/${id}/route`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  const notFound = preview.isError && toAppError(preview.error).code === "TS404";

  return (
    <main className="brand-gradient flex flex-1 items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-card p-5 shadow-xl">
        <div className="mb-4 flex items-center gap-2 font-heading font-bold text-primary">
          <MapPinned className="size-5" /> TripSplit
        </div>

        {signInError ? (
          <EmptyState
            icon={SearchX}
            title="Couldn't start a session"
            body={signInError}
            action={<Button onClick={() => window.location.reload()}>Try again</Button>}
          />
        ) : notFound ? (
          <EmptyState
            icon={SearchX}
            title="We couldn't find that trip"
            body={`No trip uses the code “${code}”. Check it with whoever invited you.`}
            action={
              <Button variant="outline" render={<Link href="/" />}>
                Back to home
              </Button>
            }
          />
        ) : preview.isError ? (
          <EmptyState
            icon={SearchX}
            title="Something went wrong"
            body={errorMessage(preview.error)}
            action={<Button onClick={() => preview.refetch()}>Retry</Button>}
          />
        ) : !p || p.already_member ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-7 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="mt-4 h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <div>
              <p className="text-sm text-muted-foreground">You&apos;re invited to</p>
              <h1 className="font-heading text-2xl font-bold">{p.name}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="size-4" /> {dateRange(p.start_date, p.end_date)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="size-4" /> {p.member_count}{" "}
                  {p.member_count === 1 ? "person" : "people"}
                </span>
              </p>
              {p.status === "closed" && (
                <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-sm">
                  This trip has ended. You can still join to view it.
                </p>
              )}
            </div>

            {p.placeholders.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Are you one of these?</p>
                <div className="flex flex-wrap gap-2">
                  {p.placeholders.map((ph) => (
                    <Chip
                      key={ph.id}
                      selected={claim === ph.id}
                      onClick={() => {
                        const next = claim === ph.id ? null : ph.id;
                        setClaim(next);
                        if (next) setName(ph.display_name);
                      }}
                    >
                      {ph.display_name}
                    </Chip>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Pick your name to take the seat the admin already set up for you.
                </p>
              </div>
            )}

            <Field label="Your name">
              <TextInput
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="How the group knows you"
                maxLength={40}
                autoFocus
                required
              />
            </Field>
            <BusyButton busy={busy} type="submit" disabled={!name.trim()}>
              Join trip
            </BusyButton>
            {process.env.NEXT_PUBLIC_ENABLE_GOOGLE_AUTH === "true" && (
              <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => signInWithGoogle().catch((e) => toast.error(errorMessage(e)))}
              >
                Continue with Google
              </Button>
            )}
          </form>
        )}
      </div>
    </main>
  );
}
