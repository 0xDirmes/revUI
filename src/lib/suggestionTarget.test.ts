import { test } from "node:test";
import assert from "node:assert/strict";
import { findTargetLines } from "./suggestionTarget.ts";
import type { Block, Excerpt } from "../types.ts";

const code: Block = { type: "code", file: "a.ts", startLine: 8, endLine: 10, lang: "ts", code: "first\nold\nlast" };
const excerpt: Excerpt = { ...code, symbol: "example", kind: "definition" };
for (const [name, body, evidence, endLine, expected] of [
  ["code range", [code], [], 10, "old\nlast"],
  ["concept detail", [{ type: "concept", term: "Example", body: [code] }], [], 9, "old"],
  ["excerpt", [], [excerpt], 9, "old"],
  ["beforeAfter", [{ type: "beforeAfter", lang: "ts", before: "old", after: "new\n" }], [], 9, "old"],
  ["miss", [], [], 9, null],
  ["partial range", [code], [], 11, null],
  ["wrong file", [{ ...code, file: "b.ts" }], [], 9, null],
] as [string, Block[], Excerpt[], number, string | null][]) {
  test(`find target lines: ${name}`, () => {
    // GIVEN: evidence and a suggestion for a target range.
    const finding = { body, supportingEvidence: evidence };
    // WHEN: the complete target range is requested.
    const actual = findTargetLines(finding, { file: "a.ts", line: 9, endLine }, "new");
    // THEN: only matching evidence supplies original lines.
    assert.equal(actual, expected);
  });
}
