// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffLines, changedWords } from "./linediff.ts";

test("identical input is all context", () => {
  assert.deepEqual(diffLines("a\nb", "a\nb"), [
    { op: " ", text: "a" },
    { op: " ", text: "b" },
  ]);
});

test("a changed middle line shows - then +, common lines stay context", () => {
  assert.deepEqual(diffLines("a\nb\nc", "a\nB\nc"), [
    { op: " ", text: "a" },
    { op: "-", text: "b" },
    { op: "+", text: "B" },
    { op: " ", text: "c" },
  ]);
});

test("pure addition", () => {
  assert.deepEqual(diffLines("a", "a\nb"), [
    { op: " ", text: "a" },
    { op: "+", text: "b" },
  ]);
});

test("pure deletion", () => {
  assert.deepEqual(diffLines("a\nb", "a"), [
    { op: " ", text: "a" },
    { op: "-", text: "b" },
  ]);
});

test("full replace of a single line", () => {
  assert.deepEqual(diffLines("x", "y"), [
    { op: "-", text: "x" },
    { op: "+", text: "y" },
  ]);
});

test("two-line comment where only the second line changes", () => {
  const before = "// shared shape;\n// the cast is safe.";
  const after = "// shared shape;\n// type-checks (no cast).";
  assert.deepEqual(diffLines(before, after), [
    { op: " ", text: "// shared shape;" },
    { op: "-", text: "// the cast is safe." },
    { op: "+", text: "// type-checks (no cast)." },
  ]);
});

test("word highlights preserve common words and all whitespace", () => {
  // GIVEN: one removed and added line with shared indentation and suffix.
  const before = "  transfers are enabled and an authorization";
  const after = "  an authorization";
  // WHEN: the changed middle is located by words.
  const parts = changedWords(before, after);
  // THEN: the unchanged suffix stays outside the tint and both lines reconstruct exactly.
  assert.deepEqual(parts, [
    ["  ", "transfers are enabled and ", "an authorization"],
    ["  ", "", "an authorization"],
  ]);
  assert.equal(parts[0].join(""), before);
  assert.equal(parts[1].join(""), after);
});
