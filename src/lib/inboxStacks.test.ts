import { test } from "node:test";
import assert from "node:assert/strict";
import { groupInbox } from "./inboxStacks.ts";
import type { InboxRow } from "./api";

function row(number: number, baseRefName = "main", over: Partial<InboxRow> = {}): InboxRow {
  return {
    prKey: `o/r/${number}`,
    owner: "o",
    repo: "r",
    number,
    title: `PR ${number}`,
    url: "",
    author: "me",
    updatedAt: "2026-01-01",
    createdAt: "2026-01-01",
    additions: 0,
    deletions: 0,
    baseRefName,
    headRefName: `branch-${number}`,
    headRepository: "o/r",
    reviewed: true,
    pending: false,
    commitsSinceReview: 0,
    findings: 1,
    accepted: 1,
    omitted: 0,
    ...over,
  };
}

test("chains and forks stay with the root and sort by the most urgent member", () => {
  const groups = groupInbox([
    row(4, "branch-1"),
    row(3, "branch-2", { pending: true }),
    row(2, "branch-1"),
    row(1),
    row(5),
  ]);
  assert.deepEqual(
    groups.map((g) => g.rows.map((r) => r.number)),
    [[1, 2, 3, 4], [5]],
  );
  assert.equal(groups[0].attention, 1);
  assert.equal(groups[0].settled, false);
  assert.equal(groups[1].settled, true);
});

test("repository identity, missing and ambiguous parents never merge unrelated PRs", () => {
  const rows = [
    row(1),
    row(2, "branch-1", { owner: "other", prKey: "other/r/2" }),
    row(3, "missing"),
    row(4, "branch-5"),
    row(5, "main", { headRepository: "fork/r" }),
    row(6, "duplicate"),
    row(7, "main", { headRefName: "duplicate" }),
    row(8, "main", { headRefName: "duplicate" }),
    row(9, "branch-1", { headRefName: undefined, headRepository: undefined }),
  ];
  const groups = groupInbox(rows);
  assert.deepEqual(
    groups.find((g) => g.rows[0].number === 1)?.rows.map((r) => r.number),
    [1, 9],
  );
  assert.equal(groups.length, 8);
  assert.equal(new Set(groups.flatMap((g) => g.rows.map((r) => r.prKey))).size, rows.length);
});

test("cycles and self references do not hide or duplicate rows", () => {
  const rows = [row(1, "branch-2"), row(2, "branch-1"), row(3, "branch-3"), row(4, "branch-2")];
  const groups = groupInbox(rows);
  assert.deepEqual(groups.flatMap((g) => g.rows.map((r) => r.number)).sort(), [1, 2, 3, 4]);
  assert.deepEqual(groupInbox([...rows].reverse()), groups);
});

test("stale and unread children keep completed roots active; counts are PRs", () => {
  const groups = groupInbox([
    row(1),
    row(2, "branch-1", { pending: true }),
    row(3, "branch-1", { commitsSinceReview: 1 }),
    row(4, "main", { pending: true }),
  ]);
  assert.equal(groups[0].rows[0].number, 1);
  assert.equal(groups[0].attention, 2);
  assert.equal(groups[0].settled, false);
  assert.equal(groupInbox([row(1), row(2, "branch-1")])[0].settled, true);
});
