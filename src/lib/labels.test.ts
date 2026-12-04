import { test } from "node:test";
import assert from "node:assert/strict";
import { labelRank } from "./labels.ts";
import type { PullpoLabel } from "../types";

test("findings sort blocking issues first and praise last", () => {
  const shuffled: [PullpoLabel, boolean | null][] = [
    ["praise", null],
    ["nitpick", null],
    ["issue", false],
    ["todo", null],
    ["question", null],
    ["suggestion", null],
    ["issue", true],
  ];
  const sorted = shuffled.sort((a, b) => labelRank(...a) - labelRank(...b));
  assert.deepEqual(sorted, [
    ["issue", true],
    ["issue", false],
    ["suggestion", null],
    ["question", null],
    ["todo", null],
    ["nitpick", null],
    ["praise", null],
  ]);
});
