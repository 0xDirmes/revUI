import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePreference, resolveTheme, THEME_PREFERENCES } from "./theme.ts";

test("nothing stored, or an unknown value, is the dark default", () => {
  // GIVEN: no pick, an empty pick, or one from a future version.
  // THEN: the app keeps its shipped dark look.
  assert.equal(parsePreference(null), "dark");
  assert.equal(parsePreference(undefined), "dark");
  assert.equal(parsePreference(""), "dark");
  assert.equal(parsePreference("blue"), "dark");
  assert.equal(parsePreference("dark"), "dark");
});

test("light and system round-trip through storage", () => {
  for (const preference of THEME_PREFERENCES) assert.equal(parsePreference(preference), preference);
});

test("system follows the OS; dark and light ignore it", () => {
  assert.equal(resolveTheme("system", true), "light");
  assert.equal(resolveTheme("system", false), "dark");
  assert.equal(resolveTheme("dark", true), "dark");
  assert.equal(resolveTheme("light", false), "light");
});
