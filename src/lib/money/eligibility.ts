import type { ISODate, Member } from "@/lib/types";

/** ISO dates compare lexicographically; both ends inclusive. */
export function isEligible(
  member: Pick<Member, "active_from" | "active_until">,
  expenseDate: ISODate,
): boolean {
  if (member.active_from > expenseDate) return false;
  return member.active_until === null || expenseDate <= member.active_until;
}

export function defaultParticipants(members: Member[], expenseDate: ISODate): Member[] {
  return members
    .filter((m) => isEligible(m, expenseDate))
    .sort((a, b) => a.seq - b.seq);
}
