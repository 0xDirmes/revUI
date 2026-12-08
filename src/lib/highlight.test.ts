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

const prismaModel = `model User {
  id    Int     @id @default(autoincrement())
  email String  @unique
  posts Post[]
}`;

function tokenColors(html: string) {
  return new Set([...html.matchAll(/style="color:(#[0-9A-Fa-f]{3,8})/g)].map((m) => m[1].toLowerCase()));
}

test("prisma code is highlighted in the dark and light themes", async () => {
  // GIVEN: a short Prisma model.
  // WHEN: it is highlighted as prisma.
  const html = await highlight(prismaModel, "prisma");
  // THEN: its tokens carry several distinct dark colors and light colors.
  assert.ok(tokenColors(html).size >= 3, `expected several dark token colors in ${html}`);
  const lightColors = new Set([...html.matchAll(/--shiki-light:(#[0-9A-Fa-f]{3,8})/g)].map((m) => m[1].toLowerCase()));
  assert.ok(lightColors.size >= 3, `expected several light token colors in ${html}`);
});

test("code in an unknown language stays plain text", async () => {
  // GIVEN: the same Prisma model.
  // WHEN: it is highlighted as text, or as a language revUI does not load.
  for (const lang of ["text", "not-a-language"]) {
    const html = await highlight(prismaModel, lang);
    // THEN: no token is colored apart from the block's default color.
    assert.ok(tokenColors(html).size <= 1, `expected uncolored tokens for ${lang} in ${html}`);
  }
});
