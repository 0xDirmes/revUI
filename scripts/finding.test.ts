import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convertOffline } from "./ce-review.ts";
import { findByAnchor, fromFindingsFile, jsonReport, report, type Run } from "./finding.ts";

const demo = JSON.parse(readFileSync(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
const f1 = demo.findings[0];
const runAt = (headSha: string | undefined, line: number, dir: string): Run => ({
  dir,
  doc: { ...demo, headSha, findings: [{ ...f1, location: { ...f1.location, line, endLine: undefined } }] },
  verdicts: { [f1.id]: { decision: "accept" } },
  posted: {},
});
const comment = (sha: string, line: number) => ({
  path: f1.location.file,
  original_line: line,
  side: "RIGHT",
  original_commit_id: sha,
});

test("a comment without a run resolves to the review on its commit, not the current one", () => {
  // GIVEN: a re-review whose F1 sits elsewhere, and the earlier review's F1 on commit a.
  const current = runAt("b".repeat(40), 30, "current");
  const earlier = runAt("a".repeat(40), 10, "runs/earlier");
  // WHEN: a comment posted on commit a at line 10 is resolved, with or without the marker's id.
  const byAnchor = findByAnchor([current, earlier], comment("a".repeat(40), 10));
  const byMarkerId = findByAnchor([current, earlier], comment("a".repeat(40), 10), f1.id);
  // THEN: both find the earlier review's F1.
  assert.equal(byAnchor?.run.dir, "runs/earlier");
  assert.equal(byMarkerId?.run.dir, "runs/earlier");
});

test("no match when the id, the line or the commit differs, or the review has no commit", () => {
  const earlier = runAt("a".repeat(40), 10, "runs/earlier");
  assert.equal(findByAnchor([earlier], comment("a".repeat(40), 10), "F99"), null);
  assert.equal(findByAnchor([earlier], comment("a".repeat(40), 11)), null);
  assert.equal(findByAnchor([earlier], comment("c".repeat(40), 10)), null);
  // A 0.1 review records no head commit, so nothing pins it.
  assert.equal(findByAnchor([runAt(undefined, 10, "old")], comment("a".repeat(40), 10)), null);
});

test("--json names the run's directory runDir", async () => {
  // GIVEN: a finding resolved from an archived run, with no write-ups saved.
  const run = runAt("a".repeat(40), 10, "runs/earlier");
  const resolved = { run, finding: run.doc.findings[0], matchedBy: "run earlier", artifactsDir: null };
  // WHEN: it is reported as JSON.
  const out = await jsonReport(resolved);
  // THEN: the run's directory is under runDir, beside its decision.
  assert.equal(out.runDir, "runs/earlier");
  assert.deepEqual(out.decision, { decision: "accept" });
  assert.deepEqual(out.artifacts.files, []);
});

// ---- Compound Engineering runs ----

const FIXTURE = fileURLToPath(new URL("../fixtures/ce-run/", import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), "finding-ce-"));
// The offline output folder for the fixture run: findings.json beside artifacts/.
function ceOutput(): string {
  const out = tmp();
  const { problems } = convertOffline({
    runDir: join(FIXTURE, "run"),
    pr: join(FIXTURE, "pr.json"),
    prose: join(FIXTURE, "prose.json"),
    diff: join(FIXTURE, "pr.diff"),
    outDir: out,
    generatedAt: "2026-12-03T00:00:00Z",
  });
  assert.deepEqual(problems, []);
  return out;
}
const marked = (text: string) =>
  text
    .split("\n")
    .filter((line) => line.endsWith("← this finding's verifier, lens or review"))
    .map((line) => line.replace(/^- (\S+) .*$/, "$1"));

test("a Compound Engineering finding names its verifier's verdicts, its lenses and the review", async () => {
  // GIVEN: a offline output folder whose F2 was raised by the security and correctness lenses.
  const out = ceOutput();
  // WHEN: F2 is looked up from the findings document.
  const r = await fromFindingsFile(join(out, "findings.json"), "F2");
  const text = await report(r, false);
  // THEN: the upstream write-ups about F2 are marked, and other upstream files are only listed.
  assert.match(text, /^# F2: The amount is logged in plain text/);
  assert.deepEqual(marked(text), ["correctness.json", "review.json", "security.json", "validator-verdicts.json"]);
  assert.match(text, /- metadata\.json \(\d+ bytes\)\n/);
  assert.deepEqual((await jsonReport(r)).artifacts.relevant, [
    "validator-verdicts.json",
    "security.json",
    "correctness.json",
    "review.json",
  ]);
  // AND: --full inlines a lens's write-up.
  assert.match(await report(r, true), /### security\.json\n\n[\s\S]*Payment amounts reach the shared log\./);
});

test("other runs keep their verifier, lens and ledger write-ups", async () => {
  const dir = tmp();
  for (const name of ["verifier.md", "demo.md", "ledger.md", "patterns.md"]) writeFileSync(join(dir, name), name);
  const run = runAt("a".repeat(40), 10, "runs/earlier");
  const text = await report({ run, finding: run.doc.findings[0], matchedBy: "run earlier", artifactsDir: dir }, false);
  assert.deepEqual(
    text
      .split("\n")
      .filter((line) => line.endsWith("← this finding's verifier, lens or ledger"))
      .map((line) => line.split(" ")[1]),
    ["demo.md", "ledger.md", "verifier.md"],
  );
});

// Runs `pnpm finding <url>` against a store holding the fixture run as the host
// loads it, with a gh that records its arguments and returns the posted comment.
function lookUpComment(url: string) {
  const out = ceOutput();
  const store = tmp();
  const pr = join(store, "acme", "shop", "7");
  mkdirSync(join(pr, "artifacts"), { recursive: true });
  cpSync(join(out, "findings.json"), join(pr, "findings.json"));
  cpSync(join(out, "artifacts"), join(pr, "artifacts", "ce7-e2d6bc3"), { recursive: true });
  const bin = tmp();
  const ghArgs = join(bin, "gh-args");
  const comment = { body: "Should the amount reach the shared log?\n\n<!-- revui finding=F2 run=ce7-e2d6bc3 -->" };
  const fakeGh = `#!/bin/sh\necho "$@" > '${ghArgs}'\ncat <<'JSON'\n${JSON.stringify(comment)}\nJSON\n`;
  writeFileSync(join(bin, "gh"), fakeGh, { mode: 0o755 });
  const script = fileURLToPath(new URL("./finding.ts", import.meta.url));
  const result = spawnSync(process.execPath, [script, url], {
    encoding: "utf8",
    env: { ...process.env, REVUI_DIR: store, PATH: `${bin}:${process.env.PATH}` },
  });
  return { result, ghArgs: () => readFileSync(ghArgs, "utf8").trim() };
}

test("pnpm finding <comment-url> resolves a Compound Engineering run's comment from the store", () => {
  // GIVEN: a store holding the fixture run, and a gh that returns the posted comment.
  // WHEN: the comment's URL is looked up.
  const { result } = lookUpComment("https://github.com/acme/shop/pull/7#discussion_r42");
  // THEN: it prints the finding and names the run's write-ups about it.
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^# F2: The amount is logged in plain text/);
  assert.match(result.stdout, /hidden marker \(finding F2, run ce7-e2d6bc3\)/);
  assert.deepEqual(marked(result.stdout), [
    "correctness.json",
    "review.json",
    "security.json",
    "validator-verdicts.json",
  ]);
});

// docs/agents/revui-store.md tells the reader to copy an inline comment's permalink,
// which GitHub writes differently on the Conversation and Files changed tabs.
for (const url of [
  "https://github.com/acme/shop/pull/7#discussion_r42",
  "https://github.com/acme/shop/pull/7/files#r42",
]) {
  test(`pnpm finding reads comment 42 from the permalink ${url}`, () => {
    // GIVEN: a store holding the fixture run, and a gh that records what it is asked for.
    // WHEN: the permalink is looked up.
    const { result, ghArgs } = lookUpComment(url);
    // THEN: gh is asked for that comment, and its finding is printed.
    assert.equal(result.status, 0, result.stderr);
    assert.equal(ghArgs(), "api repos/acme/shop/pulls/comments/42");
    assert.match(result.stdout, /^# F2: The amount is logged in plain text/);
  });
}
