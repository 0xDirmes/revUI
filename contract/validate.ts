// Validate a findings.json against the contract, at produce-time — the same zod
// gate the app applies at read-time, run by the producer before it hands off.
// Shape-only: it does not check that each location.line falls on a diff line
// (that needs the PR, not just the file, and belongs in a separate command).
//
//   node contract/validate.ts <path/to/findings.json> [--head <sha>]
//
// --head checks a fresh producer run (offline conversion has no /api/run
// to reject old output): version 0.2, pinned to that head, with its PR story.
// Exit 0 on a valid document; exit 1 with one issue per line otherwise.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { zFindingsDoc } from "./index.ts";
import type { ZodIssue } from "zod";

// zod path -> "findings[3].suggestedComment.badgeMarkdown"
function formatPath(path: ReadonlyArray<string | number>): string {
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`;
    else out += out ? `.${seg}` : seg;
  }
  return out || "(root)";
}

export type ValidationResult = { ok: true; count: number } | { ok: false; issues: string[] };

// Pure: no I/O, no exit. `data` is already-parsed JSON.
export function validateDoc(data: unknown, expectHead?: string): ValidationResult {
  const parsed = zFindingsDoc.safeParse(data);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((i: ZodIssue) => `${formatPath(i.path)}: ${i.message}`) };
  }
  const doc = parsed.data;
  if (expectHead !== undefined) {
    const issues: string[] = [];
    if (doc.version !== "0.2") issues.push(`version: a pinned run must be "0.2", got "${doc.version}"`);
    else if (doc.headSha.toLowerCase() !== expectHead.toLowerCase()) {
      issues.push(`headSha: reviewed ${doc.headSha}, expected ${expectHead}`);
    }
    if (!doc.overview) issues.push("overview: Required");
    if (issues.length) return { ok: false, issues };
  }
  return { ok: true, count: doc.findings.length };
}

function parseCli(argv: string[]): { file: string; head?: string } | null {
  try {
    const { values, positionals } = parseArgs({
      args: argv.slice(2),
      options: { head: { type: "string" } },
      allowPositionals: true,
    });
    return positionals.length === 1 ? { file: positionals[0], head: values.head } : null;
  } catch {
    return null;
  }
}

function main(argv: string[]): number {
  const cli = parseCli(argv);
  if (!cli) {
    console.error("usage: node contract/validate.ts <findings.json> [--head <sha>]");
    return 1;
  }
  const { file, head } = cli;

  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (e: any) {
    console.error(`cannot read ${file}: ${e?.message ?? e}`);
    return 1;
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e: any) {
    console.error(`${file} is not valid JSON: ${e?.message ?? e}`);
    return 1;
  }

  const result = validateDoc(data, head);
  if (result.ok) {
    console.log(`✓ ${result.count} finding${result.count === 1 ? "" : "s"} valid`);
    return 0;
  }
  console.error(`✗ ${file} does not match the contract:`);
  for (const issue of result.issues) console.error(`  ${issue}`);
  return 1;
}

// Run only when invoked directly (not when imported by the test).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv));
}
