import { z } from "zod";

/** Shape returned by both the Gemini parse route and the local fallback (spec 11.6). */
export const parsedExpenseSchema = z.object({
  title: z.string().nullable(),
  /** Decimal string exactly as stated. */
  amount: z.string().nullable(),
  category: z.enum(["stay", "food", "transport", "activities", "shopping", "other"]).nullable(),
  /** ISO date. */
  date: z.string().nullable(),
  /** A member name, or "me". */
  paid_by: z.string().nullable(),
  participants: z.union([z.literal("all"), z.array(z.string())]).nullable(),
  split: z.enum(["equal", "exact"]).nullable(),
  exact: z.array(z.object({ name: z.string(), amount: z.string() })).nullable(),
});

export type ParsedExpense = z.infer<typeof parsedExpenseSchema>;
