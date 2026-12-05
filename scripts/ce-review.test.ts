import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Finding } from "../contract/index.ts";
import { validateDoc } from "../contract/validate.ts";
import { badgeMarkdown, ceRunId, convert, convertOffline, parseDiff, rationales, type RunFiles } from "./ce-review.ts";

const DIFF = `diff --git a/src/pay.ts b/src/pay.ts
--- a/src/pay.ts
+++ b/src/pay.ts
@@ -10,3 +10,4 @@ export function pay() {
   const amount = read();
-  send(amount);
+  if (amount > 0) send(amount);
+  log(amount);
 }
`;
const SHA = "a".repeat(40);
const PR = { owner: "acme", repo: "shop", number: 7, url: "https://github.com/acme/shop/pull/7", title: "Guard pay" };
const upstream = (n: number, severity: string, line: number, extra: object = {}) => ({
  "#": n,
  title: `Finding ${n}`,
  severity,
  file: "src/pay.ts",
  line,
  confidence: 75,
  suggested_fix: "Use >= 0.",
  first_evidence: "src/pay.ts:11 if (amount > 0) send(amount);",
  reviewers: ["correctness"],
  ...extra,
});
const written = (extra: object = {}) => ({ body: [{ type: "prose", text: "Why." }], comment: "Please fix.", ...extra });
const overview = {
  lede: "Guards pay.",
  sections: [{ kind: "change", title: "Change", body: [{ type: "prose", text: "x" }] }],
};

function run(run: RunFiles, findings: Record<string, object>, notes?: string[]) {
  return convert({
    run,
    pr: { ...PR, runId: "r1", baseSha: SHA, headSha: SHA },
    prose: { overview, notes, findings: findings as never },
    diff: parseDiff(DIFF),
    generatedAt: "2026-12-03T00:00:00Z",
  });
}

test("parseDiff lists the lines each side can anchor to", () => {
  const lines = parseDiff(DIFF).get("src/pay.ts");
  assert.deepEqual([...(lines?.RIGHT ?? [])], [10, 11, 12, 13]);
  assert.deepEqual([...(lines?.LEFT ?? [])], [10, 11, 12]);
});

test("a full run maps severity, verification and upstream fields, and lists the rest as notes", () => {
  const review = {
    status: "complete",
    verdict: "Ready with fixes",
    reviewers: ["correctness", "security"],
    coverage: { depth: "full" },
    peer: { outcome: "folded", coverage: "Codex reviewed the change." },
    findings: [
      upstream(1, "P1", 11),
      upstream(2, "P2", 12, { validation_status: "unresolved", validation_reason: "Could not read the caller." }),
      upstream(4, "P3", 12),
    ],
    pre_existing_findings: [{ title: "Old race", file: "src/old.ts", line: 3 }],
    residual_risks: ["Refunds are untested."],
    testing_gaps: [],
    deployment_notes: [],
  };
  const verdicts = {
    verdicts: [
      { "#": 1, status: "confirmed", reason: "Line 11 skips zero amounts." },
      { "#": 3, status: "rejected", reason: "The caller already validates." },
    ],
  };
  const candidates = [{ primary: [{ "#": 3, title: "Missing validation", file: "src/pay.ts", line: 10 }] }];
  const { doc, problems } = run(
    { review, verdicts, candidates },
    { 1: written(), 2: written(), 4: written({ label: "question" }) },
  );
  assert.deepEqual(problems, []);
  assert.deepEqual(
    doc?.findings.map((f) => [f.id, f.severity, f.label, f.blocking, f.verification.verdict]),
    [
      ["F1", "must-fix", "issue", true, "confirmed"],
      ["F2", "should-consider", "issue", false, "inconclusive"],
      ["F4", "nit", "question", null, "unverified"],
    ],
  );
  const [first] = doc?.findings ?? [];
  assert.equal(first.verification.rationale, "Line 11 skips zero amounts.");
  assert.equal(first.suggestedComment.badgeMarkdown, badgeMarkdown("issue", true));
  assert.equal(first.source?.severity, "P1");
  assert.equal(first.source?.suggestedFix, "Use >= 0.");
  assert.deepEqual(first.source?.fields, review.findings[0]);
  assert.deepEqual(doc?.overview?.notes, [
    {
      kind: "run",
      text: "Verdict: Ready with fixes; depth: full; lenses: correctness, security; cross-model pass: folded (Codex reviewed the change.).",
    },
    { kind: "pre-existing", text: "Old race (`src/old.ts:3`)" },
    { kind: "residual-risk", text: "Refunds are untested." },
    { kind: "rejected", text: "Missing validation (`src/pay.ts:10`): The caller already validates." },
  ]);
});

test("a lite run has no verifier, so its findings are unverified and quote their evidence", () => {
  const review = {
    status: "complete",
    verdict: "Ready with fixes",
    reviewers: ["correctness"],
    coverage: { depth: "lite" },
    findings: [upstream(1, "P2", 11)],
  };
  const { doc } = run({ review }, { 1: written() });
  assert.equal(doc?.findings[0].verification.verdict, "unverified");
  assert.match(doc?.findings[0].verification.rationale ?? "", /src\/pay\.ts:11 if \(amount > 0\)/);
});

test("problems name a finding with no prose and an anchor outside the diff", () => {
  const review = { status: "complete", findings: [upstream(1, "P1", 40), upstream(2, "P1", 11)] };
  const { doc, problems } = run({ review }, { 1: written() });
  assert.equal(doc, undefined);
  assert.match(problems.join("\n"), /finding #1 anchors to src\/pay\.ts:40 \(RIGHT\)/);
  assert.match(problems.join("\n"), /prose\.findings\["2"\] is missing/);
});

test("the writer can move an anchor onto a diff line", () => {
  const review = { status: "complete", findings: [upstream(1, "P1", 40)] };
  const { doc } = run({ review }, { 1: written({ location: { file: "src/pay.ts", line: 11, side: "LEFT" } }) });
  assert.deepEqual(doc?.findings[0].location, { file: "src/pay.ts", line: 11, side: "LEFT" });
});

test("a run that did not complete is reported, not converted", () => {
  const { problems } = run({ review: { status: "skipped", reason: "Lock-file bump." } }, {});
  assert.deepEqual(problems, ['review.json status is "skipped": Lock-file bump.']);
});

test("the writer's backticks are kept on a note, and a reworded note is ignored", () => {
  const review = {
    status: "complete",
    verdict: "Ready to merge",
    findings: [],
    residual_risks: ["loadConfig leaves an empty config/settings.json.", "Refunds are untested."],
  };
  const { doc } = run({ review }, {}, ["`loadConfig` leaves an empty `config/settings.json`.", "Refunds are fine."]);
  assert.deepEqual(
    doc?.overview?.notes?.slice(1).map((note) => note.text),
    ["`loadConfig` leaves an empty `config/settings.json`.", "Refunds are untested."],
  );
});

test("the writer's backticks are kept on a verification rationale, and a reworded one is ignored", () => {
  const review = {
    status: "complete",
    findings: [
      upstream(1, "P1", 11, { validation_status: "confirmed", validation_reason: "settings.ts:12 checks enabledAt." }),
      upstream(2, "P2", 12, { validation_status: "confirmed", validation_reason: "settings.ts:20 reads retryLimit." }),
      upstream(3, "P3", 12),
    ],
  };
  const unverified = "No verifier checked this finding; it rests on the lens's evidence: ";
  const { doc, problems } = run(
    { review },
    {
      1: written({ rationale: "`settings.ts:12` checks `enabledAt`." }),
      2: written({ rationale: "`settings.ts:20` ignores `retryLimit`." }),
      3: written({ rationale: `${unverified}\`src/pay.ts:11\` \`if (amount > 0) send(amount);\`` }),
    },
  );
  assert.deepEqual(problems, []);
  assert.deepEqual(
    doc?.findings.map((f) => f.verification.rationale),
    [
      "`settings.ts:12` checks `enabledAt`.",
      "settings.ts:20 reads retryLimit.",
      `${unverified}\`src/pay.ts:11\` \`if (amount > 0) send(amount);\``,
    ],
  );
});

test("rationales lists the verification rationale the converter generates for each finding", () => {
  const review = {
    status: "complete",
    findings: [upstream(1, "P1", 11), upstream(2, "P2", 12, { validation_status: "unresolved" })],
  };
  const verdicts = { verdicts: [{ "#": 1, status: "confirmed", reason: "settings.ts:12 checks enabledAt." }] };
  assert.deepEqual(rationales({ review, verdicts }), {
    1: "settings.ts:12 checks enabledAt.",
    2: "The verifier could neither prove nor refute it.",
  });
});

// ---- offline mode: no gh, no server; the converter validates and writes the output folder ----

const FIXTURE = fileURLToPath(new URL("../fixtures/ce-run/", import.meta.url));
const fixture = (name: string) => join(FIXTURE, name);
const tmp = () => mkdtempSync(join(tmpdir(), "ce-offline-"));
const files = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();
const offline = (outDir: string, over: { runDir?: string; pr?: string; prose?: string } = {}) =>
  convertOffline({
    runDir: over.runDir ?? fixture("run"),
    pr: over.pr ?? fixture("pr.json"),
    prose: over.prose ?? fixture("prose.json"),
    diff: fixture("pr.diff"),
    outDir,
    generatedAt: "2026-12-03T00:00:00Z",
  });
const withRun = (review: object) => {
  const dir = tmp();
  cpSync(fixture("run"), dir, { recursive: true });
  writeFileSync(join(dir, "review.json"), JSON.stringify(review));
  return dir;
};
const withPr = (change: object) => {
  const path = join(tmp(), "pr.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(fixture("pr.json"), "utf8")), ...change }));
  return path;
};

test("offline mode writes a pinned, valid findings document and every upstream file", () => {
  const out = tmp();
  const result = offline(out);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(files(out), [...files(fixture("run")).map((f) => join("artifacts", f)), "findings.json"].sort());
  const doc = JSON.parse(readFileSync(join(out, "findings.json"), "utf8"));
  assert.deepEqual(validateDoc(doc, doc.headSha), { ok: true, count: 2 });
  assert.equal(doc.runId, "ce7-e2d6bc3");
  assert.deepEqual(
    doc.findings.map((f: Finding) => [f.id, f.verification.verdict, f.verification.reviewers]),
    [
      ["F1", "confirmed", ["correctness"]],
      ["F2", "unverified", ["security", "correctness"]],
    ],
  );
  assert.deepEqual(
    doc.findings.map((f: Finding) => f.verification.rationale),
    [
      "Line 11 returns without sending when `amount` is `0`, and the caller reports success.",
      "No verifier checked this finding; it rests on the lens's evidence: `src/pay.ts:12` `log(amount);`",
    ],
  );
});

test("offline mode validates the document itself and writes nothing when it fails the contract", () => {
  const out = tmp();
  const prose = join(tmp(), "prose.json");
  const { overview: _, ...noOverview } = JSON.parse(readFileSync(fixture("prose.json"), "utf8"));
  writeFileSync(prose, JSON.stringify(noOverview));
  assert.deepEqual(offline(out, { prose }).problems, ["overview.lede: Required", "overview.sections: Required"]);
  assert.deepEqual(files(out), []);
});

test("the run ID keeps the skill's form: derived when absent, refused when different", () => {
  assert.equal(ceRunId(7, "e2d6bc3a9f0c4b1d8e7f6a5b4c3d2e1f0a9b8c7d"), "ce7-e2d6bc3");
  const derived = tmp();
  assert.deepEqual(offline(derived, { pr: withPr({ runId: undefined }) }).problems, []);
  assert.equal(JSON.parse(readFileSync(join(derived, "findings.json"), "utf8")).runId, "ce7-e2d6bc3");
  const refused = tmp();
  assert.deepEqual(offline(refused, { pr: withPr({ runId: "r1" }) }).problems, [
    'pr.json runId is "r1", expected "ce7-e2d6bc3" (ce<number>-<first 7 of headSha>)',
  ]);
  assert.deepEqual(files(refused), []);
});

for (const status of ["skipped", "failed", "degraded"]) {
  test(`an upstream ${status} result ends the run with its reason and no findings document`, () => {
    const out = tmp();
    writeFileSync(join(out, "findings.json"), "{}"); // a stale document from an earlier attempt
    const runDir = withRun({ status, reason: "Every reviewer timed out." });
    const result = convertOffline({ runDir, outDir: out, generatedAt: "2026-12-03T00:00:00Z" });
    const reason = `review.json status is "${status}": Every reviewer timed out.`;
    assert.deepEqual(result.problems, [reason]);
    assert.equal(readFileSync(join(out, "failure_reason.txt"), "utf8"), `${reason}\n`);
    assert.equal(existsSync(join(out, "findings.json")), false);
    assert.ok(files(out).includes(join("artifacts", "review.json")));
  });
}

test("the command line runs offline mode with --out-dir and exits 1 on an upstream failure", () => {
  const script = fileURLToPath(new URL("./ce-review.ts", import.meta.url));
  const args = ["--run-dir", fixture("run"), "--pr", fixture("pr.json"), "--prose", fixture("prose.json")];
  const ok = spawnSync(process.execPath, [script, ...args, "--diff", fixture("pr.diff"), "--out-dir", tmp()], {
    encoding: "utf8",
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /2 findings/);
  const failedRun = withRun({ status: "failed", reason: "No diff." });
  const failed = spawnSync(process.execPath, [script, "--run-dir", failedRun, "--out-dir", tmp()], {
    encoding: "utf8",
  });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /status is "failed": No diff\./);
});
