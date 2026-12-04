// The store reads revUI answers for a caller outside the app, run as that caller
// runs them: the CLI, with REVUI_DIR naming an isolated store.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { findingMarker } from "../src/lib/findingMarker.ts";

const demo = JSON.parse(readFileSync(join(import.meta.dirname, "../fixtures/demo.findings.json"), "utf8"));
const finding = (id: string, title: string) => ({ ...demo.findings[0], id, title });
const docOf = (runId: string, findings: object[]) => ({
  ...demo,
  runId,
  pr: { ...demo.pr, owner: "o", repo: "r", number: 7 },
  findings,
});

// A store with PR o/r/7: the current run ce7-bbbbbbb, and ce7-aaaaaaa archived
// under runs/ with its write-ups.
function store(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "revui-store-read-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pr = join(root, "o", "r", "7");
  const write = (path: string, value: unknown) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
  };
  const archived = finding("F1", "Old retry bug");
  archived.verification = { ...archived.verification, reviewers: ["demo", "demo", "nested/lens"] };
  write(join(pr, "runs", "1-ce7-aaaaaaa", "findings.json"), docOf("ce7-aaaaaaa", [archived]));
  const old = join(pr, "artifacts", "ce7-aaaaaaa");
  write(join(old, "verifier.md"), "Verified: the retry loop never stops.");
  write(join(old, "demo.md"), "The demo lens raised it.");
  write(join(old, "other-lens.md"), "Unrelated.");
  write(join(old, "nested", "lens.md"), "The nested lens raised it too.");
  symlinkSync("demo.md", join(old, "ledger.md"));
  write(join(pr, "findings.json"), docOf("ce7-bbbbbbb", [finding("F1", "First"), finding("F2", "Second")]));
  const read = (args: string[], input = "") => {
    const child = spawnSync(process.execPath, [join(import.meta.dirname, "store-read.ts"), ...args], {
      env: { ...process.env, REVUI_DIR: root },
      input,
      encoding: "utf8",
    });
    return { status: child.status, stderr: child.stderr, json: child.status === 0 ? JSON.parse(child.stdout) : null };
  };
  return { pr, write, read };
}

test("a comment's marker finds its finding in an archived run, with the write-ups that speak to it", (t) => {
  const s = store(t);
  const bodies = [
    `Retries forever.\n\n${findingMarker("F1", "ce7-aaaaaaa")}`,
    "A comment a person wrote, with no marker.",
    `Before run ids.\n\n${findingMarker("F1")}`,
    `A run the store never held.\n\n${findingMarker("F1", "ce7-ccccccc")}`,
    `A finding the run does not have.\n\n${findingMarker("F9", "ce7-bbbbbbb")}`,
  ];
  const { status, json, stderr } = s.read(["findings", "o/r/7"], JSON.stringify(bodies));
  assert.equal(status, 0, stderr);
  assert.equal(json.length, bodies.length);
  const [archived, ...none] = json;
  assert.equal(archived.runId, "ce7-aaaaaaa");
  assert.equal(archived.finding.title, "Old retry bug");
  assert.deepEqual(archived.writeUps, [
    { name: "verifier.md", content: "Verified: the retry loop never stops." },
    { name: "demo.md", content: "The demo lens raised it." },
    { name: "nested/lens.md", content: "The nested lens raised it too." },
  ]);
  assert.deepEqual(none, [null, null, null, null]);
});

test("pending lists the expected run's findings no submit decided, and a saved decision is not a submitted one", (t) => {
  const s = store(t);
  s.write(join(s.pr, "proposed.json"), { F2: { decision: "omit", reason: "Product call." } });
  s.write(join(s.pr, "verdicts.json"), { F1: { decision: "accept" } });
  s.write(join(s.pr, "posted.json"), {
    url: "u1",
    count: 1,
    at: "t",
    submits: [{ url: "u1", count: 1, at: "t", decided: ["F1"] }],
  });
  const pending = () => s.read(["pending", "o/r/7", "--run", "ce7-bbbbbbb"]).json;
  assert.deepEqual(pending(), [
    { id: "F2", title: "Second", decision: null, proposed: { decision: "omit", reason: "Product call." } },
  ]);
  // The reviewer changes F2 to accept in revUI but has not submitted it.
  s.write(join(s.pr, "verdicts.json"), { F1: { decision: "accept" }, F2: { decision: "accept" } });
  assert.deepEqual(pending(), [
    { id: "F2", title: "Second", decision: "accept", proposed: { decision: "omit", reason: "Product call." } },
  ]);
  // Their second submit posts it.
  s.write(join(s.pr, "posted.json"), {
    url: "u2",
    count: 1,
    at: "t",
    submits: [
      { url: "u1", count: 1, at: "t", decided: ["F1"] },
      { url: "u2", count: 1, at: "t", decided: ["F2"] },
    ],
  });
  assert.deepEqual(pending(), []);
});

test("pending refuses when the store's current run is not the expected one, and the CLI refuses bad calls", (t) => {
  const s = store(t);
  const other = s.read(["pending", "o/r/7", "--run", "ce7-aaaaaaa"]);
  assert.equal(other.status, 1);
  assert.match(other.stderr, /current run of o\/r\/7 is ce7-bbbbbbb, not ce7-aaaaaaa/);
  assert.match(s.read(["pending", "o/r/7"]).stderr, /without --run/);
  assert.match(s.read(["findings", "o/r"], "[]").stderr, /usage/);
  assert.match(s.read(["findings", "o/r/7"], '{"body":1}').stderr, /JSON array of comment bodies/);
});

test("pending refuses the newly installed findings while the previous run's sidecars are still present", (t) => {
  const s = store(t);
  s.write(join(s.pr, "posted.json"), { url: "old", count: 1, at: "t", submits: [{ decided: ["F1"] }] });
  mkdirSync(join(s.pr, ".run-stage-in-progress"));
  const result = s.read(["pending", "o/r/7", "--run", "ce7-bbbbbbb"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /current run of o\/r\/7 was being replaced/);
});
