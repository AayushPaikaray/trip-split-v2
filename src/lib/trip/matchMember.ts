import type { Member } from "@/lib/types";

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

const SELF = new Set(["me", "i", "myself"]);

/**
 * Resolve a spoken/typed name to a member: "me"/"I" → current member, then
 * case-insensitive exact → unique prefix → unique Levenshtein distance ≤ 1.
 * Ambiguous or unknown names return null.
 */
export function matchMember(
  name: string,
  members: Member[],
  currentMemberId?: string,
): Member | null {
  const q = name.trim().toLowerCase();
  if (q === "") return null;
  if (SELF.has(q)) return members.find((m) => m.id === currentMemberId) ?? null;
  const norm = (m: Member) => m.display_name.trim().toLowerCase();
  const unique = (list: Member[]) => (list.length === 1 ? list[0] : null);

  const exact = members.filter((m) => norm(m) === q);
  if (exact.length > 0) return unique(exact);
  const prefix = members.filter((m) => norm(m).startsWith(q));
  if (prefix.length > 0) return unique(prefix);
  return unique(members.filter((m) => levenshtein(norm(m), q) <= 1));
}
