// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildToneDeltas } from "./toneDeltas.ts";

function finding(over = {}) {
  return {
    id: "F1",
    title: "t",
    label: "issue",
    blocking: true,
    severity: "must-fix",
    location: { file: "pkg/a.ts", line: 42, side: "RIGHT" },
    body: [],
    supportingEvidence: [],
    verification: { verdict: "confirmed", rationale: "", reviewers: [] },
    suggestedComment: {
      label: "issue",
      blocking: true,
      badgeMarkdown: "[![issue](b)](u)",
      body: "Producer wrote this.",
    },
    ...over,
  };
}
const doc = (findings) => ({
  version: "0.1",
  pr: { owner: "o", repo: "r", number: 1, url: "", title: "" },
  generatedAt: "",
  findings,
});
const AT = "2026-06-29T12:00:00.000Z";

test("a real modify becomes a delta carrying original -> final", () => {
  const d = doc([finding()]);
  const deltas = buildToneDeltas(
    d,
    { F1: { decision: "modify", finalComment: "Reviewer rewrite.", original: "Producer wrote this." } },
    AT,
  );
  assert.deepEqual(deltas, [
    {
      findingId: "F1",
      label: "issue",
      file: "pkg/a.ts",
      line: 42,
      original: "Producer wrote this.",
      final: "Reviewer rewrite.",
      at: AT,
    },
  ]);
});

test("accept, omit, and pending produce no deltas", () => {
  const d = doc([finding({ id: "F1" }), finding({ id: "F2" }), finding({ id: "F3" })]);
  const deltas = buildToneDeltas(d, { F1: { decision: "accept" }, F2: { decision: "omit", reason: "x" } }, AT);
  assert.equal(deltas.length, 0); // F3 pending
});

test("whitespace-only edit is skipped (normalized final === original)", () => {
  const d = doc([finding()]);
  const deltas = buildToneDeltas(
    d,
    { F1: { decision: "modify", finalComment: "  Producer wrote this.\n\n", original: "Producer wrote this." } },
    AT,
  );
  assert.equal(deltas.length, 0);
});

test("final is normalized to what actually ships (CRLF + outer trim)", () => {
  const d = doc([finding()]);
  const [delta] = buildToneDeltas(
    d,
    { F1: { decision: "modify", finalComment: "\r\n  Shipped text.  \r\n", original: "Producer wrote this." } },
    AT,
  );
  assert.equal(delta.final, "Shipped text.");
});

test("falls back to the producer body when the verdict lacks an original snapshot", () => {
  const d = doc([finding()]);
  // legacy/edge verdict with no `original` — original defaults to suggestedComment.body
  const [delta] = buildToneDeltas(d, { F1: { decision: "modify", finalComment: "Different now." } }, AT);
  assert.equal(delta.original, "Producer wrote this.");
  assert.equal(delta.final, "Different now.");
});

test("only modified findings are captured among a mixed set", () => {
  const d = doc([finding({ id: "F1" }), finding({ id: "F2" }), finding({ id: "F3" })]);
  const deltas = buildToneDeltas(
    d,
    {
      F1: { decision: "accept" },
      F2: { decision: "modify", finalComment: "edited two", original: "Producer wrote this." },
      F3: { decision: "modify", finalComment: "edited three", original: "Producer wrote this." },
    },
    AT,
  );
  assert.deepEqual(
    deltas.map((x) => x.findingId),
    ["F2", "F3"],
  );
});

test("metadata-only edits do not teach tone; text edits record effective classification", () => {
  const d = doc([finding()]);
  const v = { decision: "modify", commentLabel: "question", commentBlocking: null };
  assert.deepEqual(buildToneDeltas(d, { F1: v }, AT), []);
  assert.equal(buildToneDeltas(d, { F1: { ...v, finalComment: "Could we simplify?" } }, AT)[0].label, "question");
});
