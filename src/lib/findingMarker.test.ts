import { test } from "node:test";
import assert from "node:assert/strict";
import { findingMarker, parseFindingMarker } from "./findingMarker.ts";

test("a marker round-trips its finding and run", () => {
  // GIVEN: a finding id and run id.
  // WHEN: the marker is written into a comment and read back.
  const ref = parseFindingMarker(`Badge\n\nBody text.\n\n${findingMarker("F12", "demo-1-aaaaaaa")}`);
  // THEN: both ids come back.
  assert.deepEqual(ref, { findingId: "F12", runId: "demo-1-aaaaaaa" });
});

test("a marker without a run reads back without one", () => {
  assert.deepEqual(parseFindingMarker(findingMarker("F1")), { findingId: "F1" });
});

test("ids that could close the HTML comment are encoded", () => {
  // GIVEN: ids containing the comment terminator and spaces.
  const marker = findingMarker("F1 -->x", "run --!> y");
  // THEN: the marker is one HTML comment and the ids survive.
  assert.equal(marker.indexOf("-->"), marker.length - 3);
  assert.deepEqual(parseFindingMarker(marker), { findingId: "F1 -->x", runId: "run --!> y" });
});

test("the last marker wins and text without one has none", () => {
  // GIVEN: a reviewer quoted an older marker above revUI's own.
  const body = `> ${findingMarker("F9", "old")}\n\nReply.\n\n${findingMarker("F2", "new")}`;
  assert.deepEqual(parseFindingMarker(body), { findingId: "F2", runId: "new" });
  assert.equal(parseFindingMarker("No marker here. <!-- revui -->"), null);
  assert.equal(parseFindingMarker("<!-- revui finding=%E0%A4%A -->"), null);
});
