// Run: node --test  (Node 24 strips the TS types natively)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseFindingsDoc } from "../../contract/index.ts";
import { reviewRunId, sameReviewRun, zRevuiConfig } from "./schema.ts";

// Synthetic legacy output covers every block type and off-diff evidence.
const fixture = fileURLToPath(new URL("../../fixtures/legacy.findings.json", import.meta.url));

test("the legacy fixture validates against the finding schema", () => {
  const doc = parseFindingsDoc(JSON.parse(readFileSync(fixture, "utf8")));
  assert.equal(doc.version, "0.1");
  assert.ok(doc.findings.length > 0);
});

test("a malformed document is rejected", () => {
  assert.throws(() => parseFindingsDoc({ version: "0.1", pr: {}, findings: [] }));
  assert.throws(() => parseFindingsDoc({ version: "0.1", findings: "nope" }));
});

test("a produced review carries immutable run and commit identity", () => {
  const legacy = JSON.parse(readFileSync(fixture, "utf8"));
  const doc = parseFindingsDoc({
    ...legacy,
    version: "0.2",
    runId: "run-123",
    baseSha: "a".repeat(40),
    headSha: "b".repeat(40),
  });
  assert.equal(doc.runId, "run-123");
  assert.equal(doc.baseSha, "a".repeat(40));
  assert.equal(doc.headSha, "b".repeat(40));
  assert.equal(reviewRunId(doc), "run-123");
  assert.equal(sameReviewRun(doc, "run-123"), true);
  assert.equal(sameReviewRun(doc, "old-run"), false);
});

test("v0.2 rejects missing or partial immutable identity", () => {
  const legacy = JSON.parse(readFileSync(fixture, "utf8"));
  assert.throws(() => parseFindingsDoc({ ...legacy, version: "0.2" }));
  assert.throws(() => parseFindingsDoc({ ...legacy, version: "0.2", runId: "run-123" }));
});

test("legacy findings use generatedAt as their run token", () => {
  const doc = parseFindingsDoc(JSON.parse(readFileSync(fixture, "utf8")));
  assert.equal(reviewRunId(doc), doc.generatedAt);
});

// ---- ~/.revui/config.json ----

test("config repo keys must be canonical owner/repo", () => {
  // The live config grew an empty key. Keys reach gh API paths, and a blank one
  // reads as "configured" while matching nothing, so reject the file outright.
  for (const key of ["", " ", "meter", "o/r/n", "../r", "o/.."]) {
    assert.throws(
      () => zRevuiConfig.parse({ repos: { [key]: { path: "/p" } } }),
      /owner\/repo/,
      `key ${JSON.stringify(key)}`,
    );
  }
  assert.doesNotThrow(() => zRevuiConfig.parse({ repos: { "example/demo": { path: "/p" } } }));
});

test("a config left over from server-launched reviews still parses for inbox scope", () => {
  // revUI no longer reads review/autoReview. Someone's config.json still has them,
  // and dropping the keys from the schema must not turn that file into a hard error
  // that takes the repos map (and inbox scope with it) down.
  const cfg = zRevuiConfig.parse({
    repos: { "example/demo": { path: "/p" } },
    review: { maxBudgetUsd: 5 },
    autoReview: { enabled: true, repos: ["example/demo"] },
  });
  assert.deepEqual(cfg.repos, { "example/demo": { path: "/p" } });
  assert.equal("autoReview" in cfg, false); // ignored, not carried
  assert.doesNotThrow(() => zRevuiConfig.parse({ repos: { "o/r": { path: "/p" } }, autoReview: "yes please" }));
});

test("finding anchors reject invalid lines and backwards ranges", () => {
  const doc = JSON.parse(readFileSync(fixture, "utf8"));
  for (const location of [
    { file: "a.ts", line: 0 },
    { file: "a.ts", line: 1.5 },
    { file: "a.ts", line: 10, endLine: 9 },
    { file: "a.ts", line: 10, endLine: 10.5 },
  ]) {
    doc.findings[0].location = location;
    assert.throws(() => parseFindingsDoc(doc));
  }
});

test("legacy implement flags are discarded without losing review decisions", async () => {
  const { zVerdictsMap } = await import("./schema.ts");
  assert.deepEqual(
    zVerdictsMap.parse({
      F1: { decision: "accept", implement: true },
      F2: { decision: "modify", finalComment: "Keep this edit", implement: false },
    }),
    {
      F1: { decision: "accept" },
      F2: { decision: "modify", finalComment: "Keep this edit" },
    },
  );
});
