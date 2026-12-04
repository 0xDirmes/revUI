// Run: node --test  (Node 24 strips the TS types natively)
import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenizeMarkdown } from "./markdown.ts";

test("prose with no fence is one prose segment", () => {
  const segs = tokenizeMarkdown("just some `code` and text");
  assert.deepEqual(segs, [{ kind: "prose", text: "just some `code` and text" }]);
});

test("a suggestion fence splits into prose + code, keeping the language label", () => {
  const md = "before\n\n```suggestion\nline one\nline two\n```";
  const segs = tokenizeMarkdown(md);
  assert.equal(segs.length, 2);
  assert.deepEqual(segs[0], { kind: "prose", text: "before\n\n" });
  assert.deepEqual(segs[1], { kind: "code", lang: "suggestion", code: "line one\nline two" });
});

test("code segments preserve backticks verbatim (not sent to the inline renderer)", () => {
  const segs = tokenizeMarkdown("```ts\nconst x = `tpl`;\n```");
  assert.equal(segs[0].kind, "code");
  assert.match((segs[0] as { code: string }).code, /`tpl`/);
});

test("trailing prose after a fence is captured", () => {
  const segs = tokenizeMarkdown("```\ncode\n```\nafter");
  assert.equal(segs.length, 2);
  assert.deepEqual(segs[1], { kind: "prose", text: "\nafter" });
});
