// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { omissionFeedback } from "./omissionFeedback.ts";

test("omissionFeedback shows feedback as written, keeping its line breaks", () => {
  assert.equal(omissionFeedback("Already handled by `validate()`"), "Already handled by `validate()`");
  assert.equal(omissionFeedback("one\ntwo"), "one\ntwo");
});

test("omissionFeedback drops a leading Proposed: in any case, with the whitespace after it", () => {
  assert.equal(omissionFeedback("Proposed: x"), "x");
  assert.equal(omissionFeedback("  PROPOSED:\n  x\ny"), "x\ny");
  assert.equal(omissionFeedback("proposed:x"), "x");
});

test("omissionFeedback keeps a Proposed: that does not lead", () => {
  assert.equal(omissionFeedback("Not Proposed: x"), "Not Proposed: x");
  assert.equal(omissionFeedback("x. Proposed: y"), "x. Proposed: y");
});

test("omissionFeedback is null when nothing is left to show", () => {
  assert.equal(omissionFeedback(undefined), null);
  assert.equal(omissionFeedback(""), null);
  assert.equal(omissionFeedback("  \n "), null);
  assert.equal(omissionFeedback("Proposed:"), null);
  assert.equal(omissionFeedback("proposed:   \n"), null);
});
