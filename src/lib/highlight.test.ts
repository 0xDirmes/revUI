import { test } from "node:test";
import assert from "node:assert/strict";
import { highlight } from "./highlight.ts";

for (const [source, width] of [
  ["        nested()", 8],
  ["\tnested()", 4],
  ["topLevel()", 0],
] as const) {
  test(`code indentation is ${width}ch`, async () => {
    // GIVEN: source text with known leading whitespace.
    // WHEN: the source is highlighted as a marked line.
    const html = await highlight(source, "text", { startLine: 85, highlightLines: [85] });
    // THEN: the gutter parent retains the highlight and the inner span preserves the source.
    assert.match(html, new RegExp(`class="line hl" style="--indent: ${width}ch"`));
    assert.ok(html.includes(`<span class="code-text"><span>${source}</span></span>`));
  });
}
