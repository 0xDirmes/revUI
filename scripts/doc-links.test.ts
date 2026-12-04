import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// AGENTS.md is a map of pointers into the repo; a renamed file must fail here,
// not leave an agent following a dead link.
test("relative links in tracked Markdown resolve to files", () => {
  const docs = execFileSync("git", ["ls-files", "*.md"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const broken: string[] = [];
  for (const doc of docs) {
    // Inline code can demonstrate link syntax, including paths supplied only at runtime.
    const prose = readFileSync(join(root, doc), "utf8").replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, "");
    for (const [, target] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^([a-z]+:|#|\/)/.test(target)) continue;
      const path = join(root, dirname(doc), target.split("#")[0]);
      if (!existsSync(path)) broken.push(`${doc}: ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});
