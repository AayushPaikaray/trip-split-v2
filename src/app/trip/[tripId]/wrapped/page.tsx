"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toPng } from "html-to-image";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download, Share2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MODE_ICON } from "@/components/common";
import { useTrip } from "@/components/trip/TripProvider";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { CATEGORY_LABEL, MODE_LABEL, dateRange, weekdayDate } from "@/lib/format";
import { formatDistance } from "@/lib/geo/estimate";
import { buildWrapped, type WrappedCard } from "@/lib/trip/wrapped";
import { totalDistanceKm, useLegEstimates } from "@/hooks/useLegEstimates";
import { cn } from "@/lib/utils";

const BACKGROUNDS = [
  "linear-gradient(150deg,#1e1b6b 0%,#3b2fb5 60%,#f58a1f 140%)",
  "linear-gradient(150deg,#f58a1f 0%,#d9480f 100%)",
  "linear-gradient(150deg,#0f766e 0%,#1e1b6b 100%)",
  "linear-gradient(150deg,#3b2fb5 0%,#a21caf 100%)",
  "linear-gradient(150deg,#1e1b6b 0%,#0e7490 100%)",
];

export default function WrappedPage() {
  const t = useTrip();
  const legs = useLegEstimates(t.stops);
  const km = totalDistanceKm(legs);
  const cards = useMemo(
    () =>
      buildWrapped({
        trip: t.trip,
        members: t.members,
        stops: t.stops,
        expenses: t.expenses,
        shares: t.shares,
        payments: t.payments,
        totalDistanceKm: km,
      }),
    [t.trip, t.members, t.stops, t.expenses, t.shares, t.payments, km],
  );
  const [i, setI] = useState(0);
  const index = Math.min(i, cards.length - 1);
  const ref = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);

  const go = useCallback(
    (d: number) => setI((v) => Math.max(0, Math.min(cards.length - 1, v + d))),
    [cards.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  async function share() {
    if (!ref.current) return;
    setBusy(true);
    try {
      const dataUrl = await toPng(ref.current, { pixelRatio: 2, cacheBust: true });
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], `tripsplit-${cards[index].kind}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: t.trip.name });
      } else {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = file.name;
        a.click();
        toast.success("Image saved");
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") toast.error("Couldn't create the image. Try a screenshot instead.");
    } finally {
      setBusy(false);
    }
  }

  const card = cards[index];
  const money = (n: number) => formatMoney(n, t.currency);

  return (
    <main className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center gap-2 px-3 pt-3">
        <div className="flex flex-1 gap-1" aria-hidden>
          {cards.map((c, n) => (
            <span key={c.kind} className={cn("h-1 flex-1 rounded-full", n <= index ? "bg-white" : "bg-white/30")} />
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon-lg"
          className="text-white hover:bg-white/15 hover:text-white"
          aria-label="Close"
          nativeButton={false}
          render={<Link href={`/trip/${t.tripId}/summary`} />}
        >
          <X className="size-5" />
        </Button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center p-3"
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touch.current == null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
          touch.current = null;
        }}
      >
        <button className="absolute inset-y-0 left-0 z-10 w-1/4" aria-label="Previous card" onClick={() => go(-1)} />
        <button className="absolute inset-y-0 right-0 z-10 w-1/4" aria-label="Next card" onClick={() => go(1)} />
        <div
          ref={ref}
          className="flex aspect-[9/16] max-h-full w-full max-w-sm flex-col justify-between overflow-hidden rounded-3xl p-7 shadow-2xl"
          style={{ background: BACKGROUNDS[index % BACKGROUNDS.length] }}
          aria-live="polite"
        >
          <p className="text-sm font-semibold tracking-widest text-white/75 uppercase">
            {t.trip.name} {t.isClosed ? "" : "· so far"}
          </p>
          <div className="flex flex-col gap-3">
            <CardBody card={card} money={money} compact={(n) => formatMoneyCompact(n, t.currency)} />
          </div>
          <p className="font-heading text-sm font-bold text-white/80">TripSplit · Trip Wrapped</p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button variant="ghost" className="h-11 text-white hover:bg-white/15 hover:text-white" disabled={index === 0} onClick={() => go(-1)}>
          <ChevronLeft /> Back
        </Button>
        <Button className="h-11 bg-white px-5 text-black hover:bg-white/90" disabled={busy} onClick={share}>
          {typeof navigator !== "undefined" && "share" in navigator ? <Share2 /> : <Download />} Share card
        </Button>
        <Button
          variant="ghost"
          className="h-11 text-white hover:bg-white/15 hover:text-white"
          disabled={index === cards.length - 1}
          onClick={() => go(1)}
        >
          Next <ChevronRight />
        </Button>
      </div>
    </main>
  );
}

function Big({ children }: { children: React.ReactNode }) {
  return <p className="money font-heading text-5xl leading-none font-extrabold break-words">{children}</p>;
}
function Lead({ children }: { children: React.ReactNode }) {
  return <p className="text-lg font-medium text-white/85">{children}</p>;
}
function Sub({ children }: { children: React.ReactNode }) {
  return <p className="text-base text-white/80">{children}</p>;
}

function CardBody({
  card,
  money,
  compact,
}: {
  card: WrappedCard;
  money: (n: number) => string;
  compact: (n: number) => string;
}) {
  switch (card.kind) {
    case "cover":
      return (
        <>
          <Lead>{dateRange(card.startDate, card.endDate)}</Lead>
          <p className="font-heading text-5xl leading-tight font-extrabold">{card.tripName}</p>
          <Sub>
            {card.stopCount} stops · {card.travellerCount} travellers · {card.dayCount} days
          </Sub>
        </>
      );
    case "total":
      return (
        <>
          <Lead>Together you spent</Lead>
          <Big>{compact(card.totalMinor)}</Big>
          <Sub>
            across {card.expenseCount} expenses. That&apos;s {money(card.perPersonPerDayMinor)} per person per day.
          </Sub>
        </>
      );
    case "distance":
      return (
        <>
          <Lead>You covered</Lead>
          <Big>{formatDistance(card.totalKm)}</Big>
          <div className="flex flex-wrap gap-2">
            {card.modes.map((m) => {
              const Icon = MODE_ICON[m];
              return (
                <span key={m} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm">
                  <Icon className="size-4" /> {MODE_LABEL[m]}
                </span>
              );
            })}
          </div>
          <Sub>The whole trip cost {money(card.costPerKmMinor)} per km travelled.</Sub>
        </>
      );
    case "biggestDay":
      return (
        <>
          <Lead>The biggest day</Lead>
          <Big>Day {card.dayNumber}</Big>
          <Sub>
            {weekdayDate(card.date)} · {money(card.amountMinor)} spent, led by “{card.topExpenseTitle}” at{" "}
            {money(card.topExpenseAmountMinor)}.
          </Sub>
        </>
      );
    case "topCategory":
      return (
        <>
          <Lead>Most of the money went on</Lead>
          <Big>{CATEGORY_LABEL[card.category]}</Big>
          <Sub>
            {money(card.amountMinor)}, which is {card.pct}% of everything.
          </Sub>
        </>
      );
    case "priciestStop":
      return (
        <>
          <Lead>The priciest stop</Lead>
          <Big>{card.name}</Big>
          <Sub>{money(card.amountMinor)} spent there.</Sub>
        </>
      );
    case "banker":
      return (
        <>
          <Lead>The banker</Lead>
          <Big>{card.name}</Big>
          <Sub>Paid {money(card.paidMinor)} up front for the group.</Sub>
        </>
      );
    case "feather":
      return (
        <>
          <Lead>Lightest footprint</Lead>
          <Big>{card.name}</Big>
          <Sub>
            {money(card.perDayMinor)} a day over {card.activeDays} {card.activeDays === 1 ? "day" : "days"}.
          </Sub>
        </>
      );
    case "biggestExpense":
      return (
        <>
          <Lead>The single biggest expense</Lead>
          <Big>{compact(card.amountMinor)}</Big>
          <Sub>
            “{card.title}”, paid by {card.paidByName} on {weekdayDate(card.date)}.
          </Sub>
        </>
      );
    case "settled":
      return (
        <>
          <Lead>Everything settles in</Lead>
          <Big>
            {card.paymentCount} {card.paymentCount === 1 ? "payment" : "payments"}
          </Big>
          <Sub>
            {card.rawDebtCount > card.paymentCount
              ? `instead of ${card.rawDebtCount} separate debts. `
              : ""}
            {card.remaining.length === 0 ? "All paid. Nobody owes anybody." : `${card.paidCount} done, ${card.remaining.length} to go.`}
          </Sub>
        </>
      );
  }
}
