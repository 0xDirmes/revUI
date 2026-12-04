// Run: node --test  (Node 24 strips the TS types natively)
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateDoc } from "./validate.ts";

const script = fileURLToPath(new URL("./validate.ts", import.meta.url));
const good = fileURLToPath(new URL("../fixtures/legacy.findings.json", import.meta.url));
const broken = fileURLToPath(new URL("../fixtures/broken.findings.json", import.meta.url));
const story = fileURLToPath(new URL("../fixtures/demo-story.findings.json", import.meta.url));
const noStory = fileURLToPath(new URL("../fixtures/demo.findings.json", import.meta.url));
const storyHead = JSON.parse(readFileSync(story, "utf8")).headSha;

// Runs the CLI as the producer would, returning { code, stdout, stderr }.
function run(...args: string[]) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], { encoding: "utf8" });
    return { code: 0, stdout, stderr: "" };
  } catch (e: any) {
    return { code: e.status as number, stdout: String(e.stdout ?? ""), stderr: String(e.stderr ?? "") };
  }
}

test("a valid findings.json exits 0", () => {
  const { code, stdout } = run(good);
  assert.equal(code, 0);
  assert.match(stdout, /findings valid/);
});

test("a malformed findings.json exits 1 with path-anchored issues", () => {
  const { code, stderr } = run(broken);
  assert.equal(code, 1);
  // the bad enum and the missing suggestedComment both surface, anchored to the finding
  assert.match(stderr, /findings\[0\]\.label/);
  assert.match(stderr, /findings\[0\]\.suggestedComment/);
});

test("a missing file exits 1 without a stack trace", () => {
  const { code, stderr } = run("does-not-exist.json");
  assert.equal(code, 1);
  assert.match(stderr, /cannot read/);
});

test("no argument exits 1 with usage", () => {
  const { code, stderr } = run();
  assert.equal(code, 1);
  assert.match(stderr, /usage:/);
});

// SETUP.md points producers at these fixtures as worked examples.
test("every fixture except broken.findings.json matches the contract", () => {
  const dir = new URL("../fixtures/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".findings.json") && f !== "broken.findings.json");
  assert.ok(files.includes("demo-story.findings.json"));
  for (const f of files) {
    assert.equal(validateDoc(JSON.parse(readFileSync(new URL(f, dir), "utf8"))).ok, true, f);
  }
});

test("validateDoc is pure and reports the finding count", () => {
  const doc = JSON.parse(readFileSync(good, "utf8"));
  assert.deepEqual(validateDoc(doc), { ok: true, count: doc.findings.length });

  const bad = validateDoc({ version: "0.1", pr: {}, findings: [] });
  assert.equal(bad.ok, false);
  assert.ok(bad.ok === false && bad.issues.length > 0);
});

test("--head accepts a v0.2 run with a story pinned to that head", () => {
  const { code, stdout } = run(story, "--head", storyHead.toUpperCase());
  assert.equal(code, 0);
  assert.match(stdout, /3 findings valid/);
});

test("--head rejects a run of another head", () => {
  const { code, stderr } = run(story, "--head", "c".repeat(40));
  assert.equal(code, 1);
  assert.match(stderr, /headSha: reviewed b{40}, expected c{40}/);
});

test("--head rejects legacy and story-less documents the parser alone accepts", () => {
  assert.equal(run(good).code, 0);
  assert.match(run(good, "--head", storyHead).stderr, /version: a pinned run must be "0.2"/);
  assert.equal(run(noStory).code, 0);
  assert.match(run(noStory, "--head", storyHead).stderr, /overview: Required/);
});

test("an unknown flag or extra path exits 1 with usage", () => {
  assert.match(run(story, "--heads", storyHead).stderr, /usage:/);
  assert.match(run(story, noStory).stderr, /usage:/);
});
