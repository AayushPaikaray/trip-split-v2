"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ArrowRight, Check, PartyPopper, Smartphone, Undo2 } from "lucide-react";
import { AppSheet, BusyButton, MemberAvatar } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTrip } from "@/components/trip/TripProvider";
import { deletePayment, recordPayment } from "@/lib/api";
import { formatMoney } from "@/lib/currency";
import { relativeTime } from "@/lib/format";
import { buildUpiUri } from "@/lib/upi";
import type { Transfer } from "@/lib/types";

/** Outstanding transfers (minimised) with UPI and mark-paid actions, then recorded payments. */
export function SettlementList({ showPaid = true }: { showPaid?: boolean }) {
  const t = useTrip();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [upi, setUpi] = useState<Transfer | null>(null);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    setMobile(/android|iphone|ipad|ipod/i.test(navigator.userAgent));
  }, []);

  const name = (id: string) =>
    id === t.me?.id ? "You" : (t.memberById.get(id)?.display_name ?? "Someone");

  const canMark = (tr: Transfer) =>
    t.isAdmin || tr.from === t.me?.id || tr.to === t.me?.id;

  async function mark(tr: Transfer) {
    const key = `${tr.from}-${tr.to}`;
    setBusyKey(key);
    await t.act(() => recordPayment(t.tripId, tr.from, tr.to, tr.amount), "Marked as paid");
    setBusyKey(null);
  }

  const nothingSpent = t.expenses.length === 0;
  const payee = upi ? t.memberById.get(upi.to) : null;
  const upiUri =
    upi && payee?.upi_id
      ? buildUpiUri({
          vpa: payee.upi_id,
          payeeName: payee.display_name,
          amountMinor: upi.amount,
          note: `TripSplit ${t.trip.name}`,
        })
      : null;

  return (
    <div className="flex flex-col gap-3">
      {t.transfers.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl bg-success/10 p-4 text-sm">
          <PartyPopper className="size-6 shrink-0 text-success" />
          <div>
            <p className="font-semibold">{nothingSpent ? "Nothing to settle yet" : "All settled"}</p>
            <p className="text-muted-foreground">
              {nothingSpent
                ? "Add expenses and the payment plan appears here."
                : "Nobody owes anybody anything."}
            </p>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {t.transfers.map((tr) => {
            const from = t.memberById.get(tr.from);
            const to = t.memberById.get(tr.to);
            const key = `${tr.from}-${tr.to}`;
            const upiOk = t.currency === "INR" && Boolean(to?.upi_id) && tr.from === t.me?.id;
            return (
              <li key={key} className="rounded-xl border bg-card p-3">
                <div className="flex items-center gap-2">
                  <MemberAvatar member={from} size="sm" />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-semibold">{name(tr.from)}</span>{" "}
                    <span className="text-muted-foreground">{tr.from === t.me?.id ? "pay" : "pays"}</span>{" "}
                    <span className="font-semibold">{name(tr.to) === "You" ? "you" : name(tr.to)}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  <MemberAvatar member={to} size="sm" />
                  <span className="money shrink-0 font-heading text-base font-bold">
                    {formatMoney(tr.amount, t.currency)}
                  </span>
                </div>
                {(canMark(tr) || upiOk) && (
                  <div className="mt-2.5 flex gap-2">
                    {upiOk && (
                      <Button variant="outline" className="h-10 flex-1" onClick={() => setUpi(tr)}>
                        <Smartphone /> Pay via UPI
                      </Button>
                    )}
                    {canMark(tr) && (
                      <BusyButton
                        busy={busyKey === key}
                        variant="secondary"
                        className="h-10 flex-1"
                        onClick={() => mark(tr)}
                      >
                        <Check className="size-4" /> Mark paid
                      </BusyButton>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {showPaid && t.payments.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Recorded payments
          </p>
          <ul className="divide-y rounded-xl border">
            {t.payments.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <Check className="size-4 shrink-0 text-success" />
                <span className="min-w-0 flex-1">
                  <span className="text-muted-foreground line-through decoration-muted-foreground/50">
                    {name(p.from_member)} → {name(p.to_member)}
                  </span>
                  <span className="block text-xs text-muted-foreground">{relativeTime(p.paid_at)}</span>
                </span>
                <span className="money font-medium">{formatMoney(p.amount_minor, t.currency)}</span>
                {(t.isAdmin || p.created_by === t.me?.id) && (
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    aria-label="Undo this payment"
                    onClick={() => t.act(() => deletePayment(p.id), "Payment removed")}
                  >
                    <Undo2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <AppSheet
        open={Boolean(upi)}
        onOpenChange={(o) => !o && setUpi(null)}
        title={`Pay ${payee?.display_name ?? ""}`}
        description={upi ? `${formatMoney(upi.amount, t.currency)} to ${payee?.upi_id ?? ""}` : undefined}
        footer={
          upi ? (
            <BusyButton
              className="flex-1"
              onClick={async () => {
                const tr = upi;
                setUpi(null);
                await mark(tr);
              }}
            >
              <Check className="size-4" /> I&apos;ve paid, mark it
            </BusyButton>
          ) : undefined
        }
      >
        {upiUri && (
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-2xl bg-white p-4">
              <QRCodeSVG value={upiUri} size={200} />
            </div>
            <p className="text-center text-sm text-muted-foreground">
              Scan with any UPI app, or open your UPI app directly on this phone.
            </p>
            {mobile && (
              <Button className="h-11 w-full" render={<a href={upiUri} />} nativeButton={false}>
                <Smartphone /> Open UPI app
              </Button>
            )}
          </div>
        )}
      </AppSheet>
    </div>
  );
}
