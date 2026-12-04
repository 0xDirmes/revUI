// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { commentsToAdd, findPending, staleDraftError, threadInput, type GhReview } from "./pendingReview.ts";

const review = (over: Partial<GhReview> = {}): GhReview => ({
  id: 1,
  node_id: "PRR_1",
  state: "COMMENTED",
  commit_id: "a".repeat(40),
  html_url: "u",
  ...over,
});

test("findPending picks the PENDING review, or none", () => {
  assert.equal(findPending([review(), review({ id: 2, state: "APPROVED" })]), null);
  assert.equal(findPending([review(), review({ id: 2, state: "PENDING" })])?.id, 2);
});

test("staleDraftError allows a draft on the reviewed commit and refuses any other", () => {
  const draft = review({ state: "PENDING" });
  assert.equal(staleDraftError(draft, "a".repeat(40)), null);
  assert.match(staleDraftError(draft, "b".repeat(40))!, /older commit \(aaaaaaa\).*\(bbbbbbb\)/);
  assert.match(staleDraftError(draft, undefined)!, /no commit identity/);
});

test("commentsToAdd skips comments already in the draft", () => {
  const a = { path: "x.ts", line: 1, side: "RIGHT" as const, body: "A" };
  const b = { path: "x.ts", line: 2, side: "RIGHT" as const, body: "B" };
  const elsewhere = { ...b, path: "y.ts" };
  assert.deepEqual(commentsToAdd([a, b, elsewhere], [{ path: "x.ts", body: "B" }]), [a, elsewhere]);
});

test("threadInput maps single lines and ranges to GraphQL fields", () => {
  assert.deepEqual(threadInput("R", { path: "x.ts", line: 3, side: "RIGHT", body: "b" }), {
    pullRequestReviewId: "R",
    path: "x.ts",
    body: "b",
    line: 3,
    side: "RIGHT",
  });
  assert.deepEqual(
    threadInput("R", { path: "x.ts", line: 5, side: "LEFT", start_line: 2, start_side: "LEFT", body: "b" }),
    { pullRequestReviewId: "R", path: "x.ts", body: "b", line: 5, side: "LEFT", startLine: 2, startSide: "LEFT" },
  );
});
