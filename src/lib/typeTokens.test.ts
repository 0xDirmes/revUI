import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import { test } from "node:test";

const src = fileURLToPath(new URL("../", import.meta.url));
// These dev-only routes retain their independent design experiments.
const excluded = new Set(["ApprovalPrototype.tsx", "LandingPrototype.tsx"]);

test("source uses type tokens instead of arbitrary pixel text sizes", () => {
  const violations: string[] = [];

  function walk(directory: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile() && !excluded.has(relative(src, path))) {
        const lines = readFileSync(path, "utf8").split("\n");
        lines.forEach((line, index) => {
          for (const match of line.matchAll(/text-\[\d+(?:\.\d+)?px\]/g)) {
            violations.push(`${relative(src, path)}:${index + 1}: ${match[0]}`);
          }
        });
      }
    }
  }

  walk(src);
  assert.deepEqual(violations, [], "Replace arbitrary pixel sizes with type tokens:\n" + violations.join("\n"));
});
