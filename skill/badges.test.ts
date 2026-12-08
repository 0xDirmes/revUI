import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { badgeMarkdown } from "../src/lib/effectiveComment.ts";
import type { PullpoLabel } from "../src/types.ts";

test("the skill badge table matches the badges revUI generates", () => {
  const skill = readFileSync(new URL("./SKILL.md", import.meta.url), "utf8");
  const rows = [...skill.matchAll(/^\| (\w+)(?: \(non-blocking\)| \(blocking\))? \| `(.+)` \|$/gm)];
  const variants: Record<PullpoLabel, (boolean | null)[]> = {
    praise: [null],
    nitpick: [null],
    suggestion: [null],
    todo: [null],
    issue: [true, false],
    question: [null],
  };
  const expected = (Object.keys(variants) as PullpoLabel[]).flatMap((label) =>
    variants[label].map((blocking) => badgeMarkdown(label, blocking)),
  );
  assert.deepEqual(rows.map((row) => row[2]).sort(), expected.sort());
});
