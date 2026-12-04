// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewState, sortRank, isReviewSettled } from "./inboxStatus.ts";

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
