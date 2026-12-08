"use client";

import { Users } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type Rows = [label: string, value: string][];

/** Shown when a save hits a newer version written by someone else. */
export function ConflictDialog({
  open,
  who,
  what,
  theirs,
  mine,
  onKeepMine,
  onUseTheirs,
}: {
  open: boolean;
  who: string;
  what: string;
  theirs: Rows;
  mine: Rows;
  onKeepMine: () => void;
  onUseTheirs: () => void;
}) {
  return (
    <AlertDialog open={open}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <Users className="size-5 text-brand" /> {who} changed {what}
          </AlertDialogTitle>
          <AlertDialogDescription>
            It was edited while you had it open. Nothing has been lost. Choose which version to keep.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid grid-cols-2 gap-3 text-sm">
          {(
            [
              ["Their version", theirs],
              ["Your version", mine],
            ] as const
          ).map(([heading, rows]) => (
            <div key={heading} className="rounded-xl border p-3">
              <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {heading}
              </p>
              <dl className="flex flex-col gap-1.5">
                {rows.map(([label, value], i) => {
                  const differs = theirs[i]?.[1] !== mine[i]?.[1];
                  return (
                    <div key={label}>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className={differs ? "font-semibold text-primary" : undefined}>{value || "—"}</dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          ))}
        </div>
        <AlertDialogFooter>
          <Button variant="outline" className="h-11" onClick={onUseTheirs}>
            Use theirs
          </Button>
          <Button className="h-11" onClick={onKeepMine}>
            Keep mine
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
