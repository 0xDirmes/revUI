// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { swipeAxis, swipeIntent, SWIPE_THRESHOLD } from "./swipe.ts";

test("a drag has no axis until it moves 10px", () => {
  assert.equal(swipeAxis(5, 3), null);
});

test("a mostly horizontal drag is a swipe; anything steeper is a scroll", () => {
  assert.equal(swipeAxis(30, 10), "x");
  assert.equal(swipeAxis(-30, 10), "x");
  assert.equal(swipeAxis(15, 12), "y");
  assert.equal(swipeAxis(2, 40), "y");
});

test("right past the threshold accepts, left omits, short drags do nothing", () => {
  assert.equal(swipeIntent(SWIPE_THRESHOLD), "accept");
  assert.equal(swipeIntent(-SWIPE_THRESHOLD), "omit");
  assert.equal(swipeIntent(SWIPE_THRESHOLD - 1), null);
  assert.equal(swipeIntent(0), null);
});
