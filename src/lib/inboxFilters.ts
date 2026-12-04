import type { InboxRow } from "./api";
import type { InboxGroup } from "./inboxStacks";
import { isReviewSettled } from "./inboxStatus.ts";

export type InboxSort = "attention" | "number" | "lines" | "findings" | "created" | "updated";
export type InboxFilters = { author: string; text: string; sort: InboxSort; desc: boolean; hideSettled: boolean };

export const DEFAULT_FILTERS: InboxFilters = {
  author: "",
  text: "",
  sort: "attention",
  desc: true,
  hideSettled: false,
};

// Filter before grouping, so a stack shows only its matching members.
export function filterRows(rows: InboxRow[], f: InboxFilters): InboxRow[] {
  const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (f.author && r.author !== f.author) return false;
    if (f.hideSettled && isReviewSettled(r)) return false;
    const haystack = `${r.owner}/${r.repo} #${r.number} ${r.title} @${r.author} ${r.headRefName ?? ""}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

const KEYS: Record<Exclude<InboxSort, "attention">, (r: InboxRow) => number> = {
  number: (r) => r.number,
  findings: (r) => r.findings,
  updated: (r) => Date.parse(r.updatedAt) || 0,
  created: (r) => Date.parse(r.createdAt) || 0,
  lines: (r) => (r.additions ?? 0) + (r.deletions ?? 0),
};

// "attention" keeps groupInbox's order. Others rank a stack by its largest/newest
// member; ties fall back to the attention order (sort is stable).
export function sortGroups(groups: InboxGroup[], sort: InboxSort, desc = true): InboxGroup[] {
  if (sort === "attention") return groups;
  const key = KEYS[sort];
  const top = (g: InboxGroup) => Math.max(...g.rows.map(key));
  return [...groups].sort((a, b) => (desc ? top(b) - top(a) : top(a) - top(b)));
}
