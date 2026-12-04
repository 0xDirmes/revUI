import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FILTERS, filterRows, sortGroups } from "./inboxFilters.ts";
import { groupInbox } from "./inboxStacks.ts";
import type { InboxRow } from "./api";

function row(number: number, over: Partial<InboxRow> = {}): InboxRow {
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
    baseRefName: "main",
    headRefName: `branch-${number}`,
    headRepository: "o/r",
    reviewed: true,
    pending: false,
    commitsSinceReview: 0,
    findings: 1,
    accepted: 0,
    omitted: 0,
    ...over,
  };
}

test("filters by author, every search word, and settled state", () => {
  const rows = [
    row(1, { title: "Fix vault deposit" }),
    row(2, { author: "bob", title: "Vault fees" }),
    row(3, { accepted: 1 }),
  ];
  const nums = (f: Partial<typeof DEFAULT_FILTERS>) =>
    filterRows(rows, { ...DEFAULT_FILTERS, ...f }).map((r) => r.number);
  assert.deepEqual(nums({ author: "bob" }), [2]);
  assert.deepEqual(nums({ text: "VAULT deposit" }), [1]);
  assert.deepEqual(nums({ text: "@bob" }), [2]);
  assert.deepEqual(nums({ text: "#3" }), [3]);
  assert.deepEqual(nums({ hideSettled: true }), [1, 2]);
});

test("sorts stacks by their newest or largest member", () => {
  const groups = groupInbox([
    row(1, { additions: 5, createdAt: "2026-03-01" }),
    row(2, { baseRefName: "branch-1", deletions: 50 }),
    row(3, { additions: 20, createdAt: "2026-02-01" }),
  ]);
  assert.deepEqual(
    sortGroups(groups, "lines").map((g) => g.rows[0].number),
    [1, 3],
  );
  assert.deepEqual(
    sortGroups(groups, "created").map((g) => g.rows[0].number),
    [1, 3],
  );
  assert.deepEqual(
    sortGroups(groups, "lines", false).map((g) => g.rows[0].number),
    [3, 1],
  );
  assert.deepEqual(
    sortGroups(groups, "number").map((g) => g.rows[0].number),
    [3, 1],
  );
  assert.deepEqual(
    sortGroups(groups.slice().reverse(), "attention").map((g) => g.rows[0].number),
    [3, 1],
  );
});
