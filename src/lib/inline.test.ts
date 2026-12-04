import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { importTsx } from "./importTsx.ts";

const { renderInline } = await importTsx<typeof import("./inline.tsx")>(new URL("./inline.tsx", import.meta.url));
const html = (text: string) => renderToStaticMarkup(renderInline(text));

test("renderInline shows an image as a chip that never loads it", () => {
  const out = html("see ![c](https://evil.example.com/x.png) here");
  assert.doesNotMatch(out, /<img|!/);
  assert.match(out, /<a href="https:\/\/evil\.example\.com\/x\.png"[^>]*>image: c<\/a>/);
});

test("renderInline shows an image with an unsafe URL as plain text", () => {
  const out = html("![x](javascript:alert(1)) and ![](data:image/png;base64,AA)");
  assert.doesNotMatch(out, /<a |<img/);
  assert.match(out, /image: x/);
});

test("renderInline renders unsafe link schemes as plain text", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,hi", "/relative", "vbscript:x"]) {
    const out = html(`a [js link](${url}) b`);
    assert.equal(out, "<span>a </span><span>js link</span><span> b</span>", url);
  }
});

test("renderInline links http, https and mailto URLs", () => {
  for (const url of ["http://example.com/a", "https://example.com/b", "mailto:me@example.com"]) {
    assert.match(html(`[go](${url})`), new RegExp(`<a href="${url}"[^>]*>go</a>`));
  }
});

test("renderInline keeps markdown inside code spans verbatim", () => {
  const out = html("use `![c](https://x.test/y.png) [a](javascript:b)` literally");
  assert.match(out, /<code[^>]*>!\[c\]\(https:\/\/x\.test\/y\.png\) \[a\]\(javascript:b\)<\/code>/);
});
