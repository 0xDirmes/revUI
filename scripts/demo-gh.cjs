// Installed as `gh` only inside the disposable demo process's PATH.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const [command, endpoint, ...flags] = process.argv.slice(2);
const match = endpoint?.match(/^repos\/example\/demo\/pulls\/([12])(\/reviews\?per_page=100)?$/);
const expectedFlags = match?.[2] ? ["--paginate", "--slurp"] : [];
if (command !== "api" || !match || JSON.stringify(flags) !== JSON.stringify(expectedFlags)) {
  console.error("Only synthetic PR and draft-review reads are available in the demo.");
  process.exit(1);
}
const doc = JSON.parse(readFileSync(join(process.env.REVUI_DIR, "example", "demo", match[1], "findings.json"), "utf8"));
console.log(JSON.stringify(match[2] ? [] : { state: "open", draft: false, head: { sha: doc.headSha } }));
