"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ChartPie,
  CircleHelp,
  Home,
  Lock,
  MapPinned,
  Plus,
  ReceiptText,
  Scale,
  Share2,
  UserX,
  Users,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, MemberAvatar } from "@/components/common";
import { TripProvider, useTrip } from "./TripProvider";
import { ExpenseSheetHost, useExpenseSheet } from "@/components/expenses/ExpenseSheetHost";
import { DemoTour, startTour } from "./DemoTour";
import { dateRange, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "route", label: "Route", icon: MapPinned },
  { key: "expenses", label: "Expenses", icon: ReceiptText },
  { key: "balances", label: "Balances", icon: Scale },
  { key: "members", label: "People", icon: Users },
  { key: "summary", label: "Summary", icon: ChartPie },
] as const;

export function TripShell({ children }: { children: React.ReactNode }) {
  const { tripId } = useParams<{ tripId: string }>();
  const pathname = usePathname();
  const bare = pathname.endsWith("/wrapped");

  return (
    <TripProvider
      tripId={tripId}
      fallback={(s) =>
        s.state === "loading" ? (
          <ShellSkeleton />
        ) : s.state === "error" ? (
          <CenterCard>
            <EmptyState
              icon={WifiOff}
              title="Couldn't load the trip"
              body={s.message}
              action={<Button onClick={s.retry}>Retry</Button>}
            />
          </CenterCard>
        ) : (
          <CenterCard>
            <EmptyState
              icon={UserX}
              title="You're not in this trip"
              body="Ask someone on the trip for the invite link or join code, then join from there."
              action={
                <Button render={<Link href="/" />}>
                  <Home /> Go to home
                </Button>
              }
            />
          </CenterCard>
        )
      }
    >
      {bare ? (
        children
      ) : (
        <ExpenseSheetHost>
          <ShellChrome>{children}</ShellChrome>
        </ExpenseSheetHost>
      )}
    </TripProvider>
  );
}

function CenterCard({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}

function ShellSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 p-4">
      <Skeleton className="h-14 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
    </div>
  );
}

function ShellChrome({ children }: { children: React.ReactNode }) {
  const t = useTrip();
  const pathname = usePathname();
  const router = useRouter();
  const { openNew } = useExpenseSheet();
  const active = TABS.find((x) => pathname.includes(`/${x.key}`))?.key ?? "route";
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const first = t.stops[0]?.name ?? t.trip.origin;
  const last = t.stops[t.stops.length - 1]?.name ?? t.trip.destination;
  const base = `/trip/${t.tripId}`;

  async function share() {
    const url = `${window.location.origin}/join/${t.trip.join_code}`;
    const text = `Join "${t.trip.name}" on TripSplit`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "TripSplit", text, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Invite link copied");
      }
    } catch {
      /* share sheet dismissed */
    }
  }

  const onlineMembers = t.online
    .map((id) => t.memberById.get(id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  return (
    <div className="flex min-h-dvh flex-1 flex-col lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r bg-card p-4 lg:flex">
        <Link href="/" className="mb-4 flex items-center gap-2 font-heading text-lg font-bold text-primary">
          <MapPinned className="size-5" /> TripSplit
        </Link>
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            href={`${base}/${tab.key}`}
            data-tour={`tab-${tab.key}`}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
              active === tab.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <tab.icon className="size-5" /> {tab.label}
          </Link>
        ))}
        {t.canWrite && (
          <Button className="mt-4 h-11 bg-brand text-brand-foreground hover:bg-brand/90" onClick={() => openNew()}>
            <Plus /> Add expense
          </Button>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
          <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 py-2.5">
            <Link href="/" aria-label="Home" className="text-muted-foreground lg:hidden">
              <Home className="size-5" />
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-2 truncate font-heading text-base leading-tight font-bold">
                <span className="truncate">{t.trip.name}</span>
                {t.isClosed && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <Lock className="size-3" /> Closed
                  </span>
                )}
              </h1>
              <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                <span
                  className={cn(
                    "inline-block size-2 shrink-0 rounded-full",
                    t.live === "live" ? "bg-success" : t.live === "connecting" ? "bg-brand" : "bg-destructive",
                  )}
                  title={t.live === "live" ? "Live" : t.live === "connecting" ? "Connecting…" : "Reconnecting…"}
                />
                <span className="truncate">
                  {first} → {last} · {dateRange(t.trip.start_date, t.trip.end_date)}
                </span>
              </p>
            </div>
            {onlineMembers.length > 1 && (
              <div className="hidden items-center sm:flex" title={`${onlineMembers.length} online`}>
                {onlineMembers.slice(0, 4).map((m) => (
                  <MemberAvatar key={m.id} member={m} size="sm" ring className="-ml-1.5 first:ml-0" />
                ))}
              </div>
            )}
            <Button variant="ghost" size="icon-lg" aria-label="How it works" onClick={() => startTour(t.tripId)}>
              <CircleHelp className="size-5" />
            </Button>
            <Button variant="outline" size="lg" onClick={share} data-tour="share">
              <Share2 /> <span className="hidden sm:inline">Invite</span>
            </Button>
          </div>
          {offline && (
            <div className="flex items-center justify-center gap-2 bg-destructive/10 px-4 py-1.5 text-xs font-medium text-destructive">
              <WifiOff className="size-3.5" /> You&apos;re offline. Changes will load when you reconnect.
            </div>
          )}
          {t.isClosed && active !== "summary" && (
            <button
              className="flex w-full items-center justify-center gap-2 bg-secondary px-4 py-1.5 text-xs font-medium text-secondary-foreground"
              onClick={() => router.push(`${base}/summary`)}
            >
              <Lock className="size-3.5" />
              Trip closed{t.trip.closed_at ? ` on ${shortDate(t.trip.closed_at.slice(0, 10))}` : ""} · View the final summary
            </button>
          )}
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-4 pb-28 lg:pb-10">{children}</main>

        {/* Mobile: floating add button + bottom tabs */}
        {t.canWrite && (
          <button
            data-tour="add-expense"
            onClick={() => openNew()}
            className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex h-14 items-center gap-2 rounded-full bg-brand px-5 font-semibold text-brand-foreground shadow-lg shadow-black/20 transition-transform active:scale-95 lg:hidden"
          >
            <Plus className="size-5" /> Expense
          </button>
        )}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
          <ul className="mx-auto grid max-w-lg grid-cols-5">
            {TABS.map((tab) => (
              <li key={tab.key}>
                <Link
                  href={`${base}/${tab.key}`}
                  data-tour={`tab-${tab.key}`}
                  aria-current={active === tab.key ? "page" : undefined}
                  className={cn(
                    "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium",
                    active === tab.key ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                      active === tab.key && "bg-secondary",
                    )}
                  >
                    <tab.icon className="size-5" />
                  </span>
                  {tab.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <DemoTour />
    </div>
  );
}
