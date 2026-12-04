import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSidebarCollapsed, storedSidebar } from "./sidebar.ts";

test("only a stored collapsed reads as the collapsed sidebar", () => {
  assert.equal(parseSidebarCollapsed("collapsed"), true);
});

test("nothing stored, or an unknown value, is the expanded sidebar", () => {
  // GIVEN: no choice yet, an empty value, or one from another version.
  // THEN: the reviewer sees the full sidebar.
  assert.equal(parseSidebarCollapsed(null), false);
  assert.equal(parseSidebarCollapsed(undefined), false);
  assert.equal(parseSidebarCollapsed(""), false);
  assert.equal(parseSidebarCollapsed("expanded"), false);
  assert.equal(parseSidebarCollapsed("Collapsed"), false);
});

test("collapsed is stored and expanded removes the key, and both read back", () => {
  assert.equal(storedSidebar(true), "collapsed");
  assert.equal(storedSidebar(false), null);
  for (const collapsed of [true, false]) assert.equal(parseSidebarCollapsed(storedSidebar(collapsed)), collapsed);
});
