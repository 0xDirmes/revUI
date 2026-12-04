// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { emojify } from "./emoji.ts";

test("emojify renders GitHub shortcodes and leaves unknown ones as typed", () => {
  assert.equal(emojify(":robot: hi :+1:"), "🤖 hi 👍");
  assert.equal(emojify(":not_an_emoji: 10:30:00"), ":not_an_emoji: 10:30:00");
});
