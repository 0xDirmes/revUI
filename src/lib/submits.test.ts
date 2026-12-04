import assert from "node:assert/strict";
import { test } from "node:test";
import { decidedSince, submitHistory, submittedIds, unsubmitted } from "./submits.ts";

const doc = { findings: ["F1", "F2", "F3"].map((id) => ({ id })) };
const accept = { decision: "accept" as const };
const omit = { decision: "omit" as const, reason: "Dev-only." };

test("before any submit, every decided finding is new and nothing is submitted", () => {
  assert.deepEqual(decidedSince(doc, { F1: accept, F2: omit }, null), ["F1", "F2"]);
  assert.deepEqual(unsubmitted(doc, { F1: accept }, null), ["F1", "F2", "F3"]);
  assert.deepEqual(submitHistory(null), []);
});

test("after submits, only findings decided since them are new, and the rest of the run is unsubmitted", () => {
  const posted = {
    url: "u2",
    count: 1,
    at: "t2",
    submits: [
      { url: "u1", count: 1, at: "t1", decided: ["F1"] },
      { url: "u2", count: 0, at: "t2", decided: ["F2"] },
    ],
  };
  const verdicts = { F1: accept, F2: omit, F3: accept };
  assert.deepEqual([...submittedIds(posted, verdicts)], ["F1", "F2"]);
  assert.deepEqual(decidedSince(doc, verdicts, posted), ["F3"]);
  assert.deepEqual(unsubmitted(doc, { F1: accept, F2: omit }, posted), ["F3"]);
  assert.equal(submitHistory(posted).length, 2);
});

test("a run posted before submits were recorded counts as one submit of everything decided", () => {
  const legacy = { url: "u1", count: 1, at: "t1" };
  assert.deepEqual(submitHistory(legacy), [{ url: "u1", count: 1, at: "t1" }]);
  assert.deepEqual(decidedSince(doc, { F1: accept, F3: accept }, legacy), []);
  assert.deepEqual(unsubmitted(doc, { F1: accept }, legacy), ["F2", "F3"]);
});
