// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { decisionSignal, reviewState, sortRank, isReviewSettled } from "./inboxStatus.ts";

function row(over = {}) {
  return { reviewed: true, pending: false, commitsSinceReview: 0, findings: 5, accepted: 0, omitted: 0, ...over };
}

test("unreviewed short-circuits before the reviewed states", () => {
  assert.equal(reviewState(row({ reviewed: false })).state, "unreviewed");
  // No findings.json means nothing to be stale against, whatever the head sha is.
  assert.equal(reviewState(row({ reviewed: false, commitsSinceReview: 9 })).stale, false);
});

test("zero findings is clean, not done", () => {
  assert.equal(reviewState(row({ findings: 0 })).state, "clean");
});

test("pending reads as unread even with decisions absent", () => {
  assert.equal(reviewState(row({ pending: true, accepted: 0 })).state, "unread");
});

test("done = every finding decided, including all-omitted", () => {
  assert.equal(reviewState(row({ findings: 7, accepted: 3, omitted: 4 })).state, "done");
  assert.equal(reviewState(row({ findings: 4, accepted: 4, omitted: 0 })).state, "done");
  assert.equal(reviewState(row({ findings: 5, accepted: 0, omitted: 5 })).state, "done");
});

test("partially decided is still triaging", () => {
  assert.equal(reviewState(row({ findings: 5, accepted: 2, omitted: 1 })).state, "triaging");
});

test("stale (commits since review) flags regardless of decision progress", () => {
  const r = row({ findings: 7, accepted: 3, omitted: 4, commitsSinceReview: 2 });
  assert.equal(reviewState(r).stale, true);
  assert.equal(sortRank(r), 0); // floats to the top
  assert.equal(isReviewSettled(r), false); // stale is never "done and dusted"
});

test("settled = done or clean, and sorts below every active state", () => {
  const done = row({ findings: 4, accepted: 4 });
  const clean = row({ findings: 0 });
  const triaging = row({ findings: 5, accepted: 2 });
  assert.equal(isReviewSettled(done), true);
  assert.equal(isReviewSettled(clean), true);
  assert.equal(isReviewSettled(triaging), false);
  assert.ok(sortRank(triaging) < sortRank(done));
  assert.ok(sortRank(done) < sortRank(clean));
});

test("decision signal: no run keeps 'not reviewed'", () => {
  assert.deepEqual(decisionSignal(row({ reviewed: false, findings: 0 })), {
    kind: "unreviewed",
    label: "not reviewed",
  });
});

test("decision signal: a clean run says 'No findings'", () => {
  assert.deepEqual(decisionSignal(row({ findings: 0 })), { kind: "clean", label: "No findings" });
});

test("decision signal: unread and in-progress runs show the remaining count", () => {
  assert.deepEqual(decisionSignal(row({ pending: true, findings: 5 })), { kind: "unread", label: "Unread" });
  assert.deepEqual(decisionSignal(row({ findings: 6, accepted: 2, omitted: 1 })), {
    kind: "triaging",
    label: "3 pending",
  });
});

test("decision signal: fully decided counts accepted and omitted, including zeros", () => {
  assert.deepEqual(decisionSignal(row({ findings: 3, omitted: 3 })), {
    kind: "done",
    label: "All decided",
    detail: "0 accepted · 3 omitted",
  });
  assert.deepEqual(decisionSignal(row({ findings: 4, accepted: 4 })), {
    kind: "done",
    label: "All decided",
    detail: "4 accepted · 0 omitted",
  });
  assert.deepEqual(decisionSignal(row({ findings: 7, accepted: 4, omitted: 3 })), {
    kind: "done",
    label: "All decided",
    detail: "4 accepted · 3 omitted",
  });
});

test("decision signal: a stale run takes precedence and counts new commits", () => {
  assert.deepEqual(decisionSignal(row({ findings: 4, accepted: 1, commitsSinceReview: 1 })), {
    kind: "stale",
    label: "1 new commit",
    detail: "Since this run · 3 pending",
  });
  // Fully decided, but the new commits still need attention.
  assert.deepEqual(decisionSignal(row({ findings: 3, accepted: 2, omitted: 1, commitsSinceReview: 4 })), {
    kind: "stale",
    label: "4 new commits",
    detail: "Since this run · 0 pending",
  });
  assert.equal(decisionSignal(row({ pending: true, commitsSinceReview: 2 })).kind, "stale");
  assert.equal(decisionSignal(row({ findings: 0, commitsSinceReview: 2 })).kind, "stale");
});

test("decision signal: an unread run whose findings are all decided shows completion", () => {
  const r = row({ pending: true, findings: 2, accepted: 1, omitted: 1 });
  assert.deepEqual(decisionSignal(r), { kind: "done", label: "All decided", detail: "1 accepted · 1 omitted" });
  // Only the label changes: it still sorts as unread and Hide done keeps it.
  assert.equal(reviewState(r).state, "unread");
  assert.equal(sortRank(r), 1);
  assert.equal(isReviewSettled(r), false);
});
