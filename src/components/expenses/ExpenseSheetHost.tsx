"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { Expense } from "@/lib/types";
import { ExpenseSheet } from "./ExpenseSheet";

interface Ctx {
  openNew: () => void;
  openEdit: (expense: Expense) => void;
}

const SheetCtx = createContext<Ctx>({ openNew: () => {}, openEdit: () => {} });

export const useExpenseSheet = () => useContext(SheetCtx);

/** Owns the add / edit expense sheet so any screen can open it. */
export function ExpenseSheetHost({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: boolean; expense: Expense | null; nonce: number }>({
    open: false,
    expense: null,
    nonce: 0,
  });

  const openNew = useCallback(
    () => setState((s) => ({ open: true, expense: null, nonce: s.nonce + 1 })),
    [],
  );
  const openEdit = useCallback(
    (expense: Expense) => setState((s) => ({ open: true, expense, nonce: s.nonce + 1 })),
    [],
  );
  const value = useMemo(() => ({ openNew, openEdit }), [openNew, openEdit]);

  return (
    <SheetCtx.Provider value={value}>
      {children}
      <ExpenseSheet
        key={state.nonce}
        open={state.open}
        expense={state.expense}
        onOpenChange={(open) => setState((s) => ({ ...s, open }))}
      />
    </SheetCtx.Provider>
  );
}
