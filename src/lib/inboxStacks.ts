import type { InboxRow } from "./api";
import { isReviewSettled, sortRank } from "./inboxStatus.ts";

export type StackIdentity = { baseRefName?: string; headRefName?: string; headRepository?: string };
export type InboxGroup = { rows: InboxRow[]; attention: number; settled: boolean; rank: number };

const needsAttention = (row: InboxRow) => !isReviewSettled(row);
const dependencyOrder = (a: InboxRow, b: InboxRow) => a.number - b.number || a.prKey.localeCompare(b.prKey);

// Only visible, unambiguous branch relationships in the base repository count.
// Fork heads cannot parent a base branch from another repository.
export function groupInbox(rows: InboxRow[]): InboxGroup[] {
  const parents = new Map<string, string>();
  for (const child of rows) {
    if (!child.baseRefName) continue;
    const baseRepo = `${child.owner}/${child.repo}`.toLowerCase();
    const candidates = rows.filter(
      (parent) =>
        parent.headRefName === child.baseRefName &&
        parent.headRepository?.toLowerCase() === baseRepo &&
        `${parent.owner}/${parent.repo}`.toLowerCase() === baseRepo,
    );
    if (candidates.length === 1 && candidates[0].prKey !== child.prKey) parents.set(child.prKey, candidates[0].prKey);
  }
  // Invalid cycles become standalone roots. Descendants can still attach to them.
  for (const row of rows) {
    const path: string[] = [];
    let key: string | undefined = row.prKey;
    while (key && !path.includes(key)) {
      path.push(key);
      key = parents.get(key);
    }
    if (key) for (const cyclic of path.slice(path.indexOf(key))) parents.delete(cyclic);
  }
  const children = new Map<string, InboxRow[]>();
  for (const row of rows) {
    const parent = parents.get(row.prKey);
    if (parent) children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  const descendants = (root: InboxRow): InboxRow[] => [
    root,
    ...(children.get(root.prKey) ?? []).sort(dependencyOrder).flatMap(descendants),
  ];
  return rows
    .filter((row) => !parents.has(row.prKey))
    .map((root) => {
      const members = descendants(root);
      return {
        rows: members,
        attention: members.filter(needsAttention).length,
        settled: members.every((row) => !needsAttention(row)),
        rank: Math.min(...members.map(sortRank)),
      };
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Math.max(...b.rows.map((row) => Date.parse(row.updatedAt) || 0)) -
          Math.max(...a.rows.map((row) => Date.parse(row.updatedAt) || 0)) ||
        a.rows[0].prKey.localeCompare(b.rows[0].prKey),
    );
}
