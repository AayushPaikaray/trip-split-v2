"use client";

import * as React from "react";
import {
  BedDouble,
  Bike,
  Bus,
  Car,
  Footprints,
  Loader2,
  Plane,
  Receipt,
  ShoppingBag,
  Ticket,
  TrainFront,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/currency";
import { CATEGORY_COLOR, initials } from "@/lib/format";
import type { ExpenseCat, Member, TravelMode } from "@/lib/types";

export const CATEGORY_ICON: Record<ExpenseCat, LucideIcon> = {
  stay: BedDouble,
  food: Utensils,
  transport: Car,
  activities: Ticket,
  shopping: ShoppingBag,
  other: Receipt,
};

export const MODE_ICON: Record<TravelMode, LucideIcon> = {
  car: Car,
  bus: Bus,
  train: TrainFront,
  flight: Plane,
  bike: Bike,
  walk: Footprints,
};

export function CategoryBadge({ cat, className }: { cat: ExpenseCat; className?: string }) {
  const Icon = CATEGORY_ICON[cat];
  return (
    <span
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-white",
        className,
      )}
      style={{ background: CATEGORY_COLOR[cat] }}
      aria-hidden
    >
      <Icon className="size-5" />
    </span>
  );
}

export function MemberAvatar({
  member,
  size = "md",
  className,
  ring,
}: {
  member: Pick<Member, "display_name" | "color"> | null | undefined;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
  ring?: boolean;
}) {
  const dims = { xs: "size-5 text-[9px]", sm: "size-7 text-[11px]", md: "size-9 text-xs", lg: "size-12 text-base" }[size];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none",
        dims,
        ring && "ring-2 ring-background",
        className,
      )}
      style={{ background: member?.color ?? "#94a3b8" }}
      title={member?.display_name}
      aria-hidden
    >
      {initials(member?.display_name ?? "?")}
    </span>
  );
}

export function Money({
  minor,
  currency,
  className,
}: {
  minor: number;
  currency: string;
  className?: string;
}) {
  return <span className={cn("money", className)}>{formatMoney(minor, currency)}</span>;
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/50 px-6 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-secondary text-primary">
        <Icon className="size-7" />
      </span>
      <div>
        <p className="font-heading text-base font-semibold">{title}</p>
        {body && <p className="mt-1 text-sm text-muted-foreground">{body}</p>}
      </div>
      {action}
    </div>
  );
}

/** Bottom sheet on phones, centred dialog on larger screens. */
export function AppSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "flex max-h-[92dvh] flex-col gap-0 p-0",
          "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none",
          wide ? "sm:max-w-2xl" : "sm:max-w-lg",
        )}
      >
        <DialogHeader className="border-b px-4 py-3 pr-12">
          <DialogTitle className="font-heading text-base">{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer && (
          <div className="flex gap-2 border-t bg-muted/40 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-sm", className)}>
      <span className="font-medium">{label}</span>
      {children}
      {error ? (
        <span className="text-xs text-destructive" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="text-xs text-muted-foreground">{hint}</span>
      ) : null}
    </label>
  );
}

export const inputClass =
  "h-11 w-full rounded-lg border border-input bg-background px-3 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50 dark:bg-input/30";

export function TextInput(props: React.ComponentProps<"input">) {
  return <input {...props} className={cn(inputClass, props.className)} />;
}

export function NativeSelect(props: React.ComponentProps<"select">) {
  return <select {...props} className={cn(inputClass, "pr-8", props.className)} />;
}

export function BusyButton({
  busy,
  children,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { busy?: boolean }) {
  return (
    <Button
      {...props}
      disabled={busy || props.disabled}
      className={cn("h-11 px-4 text-sm", className)}
    >
      {busy && <Loader2 className="size-4 animate-spin" />}
      {children}
    </Button>
  );
}

/** Pill-shaped choice chip. */
export function Chip({
  selected,
  children,
  className,
  ...props
}: React.ComponentProps<"button"> & { selected?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      {...props}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-45",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card hover:bg-muted",
        className,
      )}
    >
      {children}
    </button>
  );
}
