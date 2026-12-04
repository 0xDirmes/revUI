// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Point REVUI_DIR at a temp tree before store.ts is ever imported (dirOf captures
// REVUI_DIR at module load), then import dynamically inside the tests.
const TMP = join(tmpdir(), `revui-store-test-${process.pid}`);
process.env.REVUI_DIR = TMP;
const reset = () => rm(TMP, { recursive: true, force: true });

test("isReviewPending: pure predicate over findings/seen/produced", async () => {
  const { isReviewPending } = await import("./store.ts");
  assert.equal(isReviewPending(0, null, 100), false, "no findings -> never pending");
  assert.equal(isReviewPending(3, null, 100), true, "findings, never opened -> pending");
  assert.equal(isReviewPending(3, 200, 100), false, "opened after produced -> read");
  assert.equal(isReviewPending(3, 50, 100), true, "produced after last open -> pending again");
});

test("isPending: unopened review with findings is pending; markSeen clears it", async () => {
  await reset();
  const { markSeen, isPending } = await import("./store.ts");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const dir = join(TMP, "o", "r", "1");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "findings.json"), JSON.stringify({ findings: [1, 2] }));

  assert.equal(await isPending("o/r/1", 2), true, "never opened -> pending");
  await markSeen("o/r/1");
  assert.equal(await isPending("o/r/1", 2), false, "opened after produced -> read");
});

test("isPending: a re-review after opening flips back to pending", async () => {
  await reset();
  const { markSeen, isPending } = await import("./store.ts");
  const { mkdir, writeFile, utimes } = await import("node:fs/promises");
  const dir = join(TMP, "o", "r", "2");
  await mkdir(dir, { recursive: true });
  const findings = join(dir, "findings.json");
  await writeFile(findings, JSON.stringify({ findings: [1] }));
  await markSeen("o/r/2");
  assert.equal(await isPending("o/r/2", 1), false, "opened -> read");

  // Re-review rewrites findings.json. Force its mtime past the seen timestamp.
  const future = new Date(Date.now() + 60_000);
  await utimes(findings, future, future);
  assert.equal(await isPending("o/r/2", 1), true, "re-reviewed since open -> pending");
});

test("isPending: zero findings is never pending, even unopened", async () => {
  await reset();
  const { isPending } = await import("./store.ts");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const dir = join(TMP, "o", "r", "3");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "findings.json"), JSON.stringify({ findings: [] }));
  assert.equal(await isPending("o/r/3", 0), false);
});

test("replaceCurrentRun archives the previous run and clears finding-keyed state", async () => {
  await reset();
  const { replaceCurrentRun } = await import("./store.ts");
  const dir = join(TMP, "o", "r", "4");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "old-run", findings: [{ id: "F1" }] }));
  await writeFile(join(dir, "verdicts.json"), JSON.stringify({ F1: { decision: "accept" } }));
  await writeFile(join(dir, "posted.json"), JSON.stringify({ url: "https://example.com/review" }));
  await writeFile(join(dir, "implementations.json"), JSON.stringify({ F1: { status: "handled" } }));

  await replaceCurrentRun("o/r/4", "new-run", async () => {
    await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "new-run", findings: [{ id: "F1" }] }));
  });

  assert.equal(JSON.parse(await readFile(join(dir, "findings.json"), "utf8")).runId, "new-run");
  for (const name of ["verdicts.json", "posted.json", "implementations.json"]) {
    await assert.rejects(readFile(join(dir, name), "utf8"), { code: "ENOENT" });
  }
  const runs = await readdir(join(dir, "runs"));
  assert.equal(runs.length, 1);
  assert.equal(JSON.parse(await readFile(join(dir, "runs", runs[0], "findings.json"), "utf8")).runId, "old-run");
  assert.equal(JSON.parse(await readFile(join(dir, "runs", runs[0], "verdicts.json"), "utf8")).F1.decision, "accept");
});

test("replaceCurrentRun restores the previous run when production fails", async () => {
  await reset();
  const { replaceCurrentRun } = await import("./store.ts");
  const dir = join(TMP, "o", "r", "5");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "old-run", findings: [{ id: "F1" }] }));
  await writeFile(join(dir, "verdicts.json"), JSON.stringify({ F1: { decision: "omit" } }));

  await assert.rejects(
    replaceCurrentRun("o/r/5", "failed-run", async () => {
      await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "failed-run", findings: [] }));
      throw new Error("producer failed");
    }),
    /producer failed/,
  );

  assert.equal(JSON.parse(await readFile(join(dir, "findings.json"), "utf8")).runId, "old-run");
  assert.equal(JSON.parse(await readFile(join(dir, "verdicts.json"), "utf8")).F1.decision, "omit");
  await assert.rejects(readdir(join(dir, "runs")), { code: "ENOENT" });
});

test("publishRun keeps the current run and its decisions when the same run is published again", async () => {
  await reset();
  const { publishRun } = await import("./store.ts");
  const dir = join(TMP, "o", "r", "8");
  const doc = { runId: "same-run", generatedAt: "2026-12-03T00:00:00Z", findings: [{ id: "F1" }] };

  assert.equal(await publishRun("o/r/8", doc), true);
  await writeFile(join(dir, "verdicts.json"), JSON.stringify({ F1: { decision: "accept" } }));
  assert.equal(await publishRun("o/r/8", { ...doc }), false);
  assert.equal(JSON.parse(await readFile(join(dir, "verdicts.json"), "utf8")).F1.decision, "accept");
  await assert.rejects(readdir(join(dir, "runs")), { code: "ENOENT" });

  // Any difference is a new run: the current one is archived and decisions start clean.
  assert.equal(await publishRun("o/r/8", { ...doc, generatedAt: "2026-12-03T00:00:01Z" }), true);
  await assert.rejects(readFile(join(dir, "verdicts.json"), "utf8"), { code: "ENOENT" });
  assert.equal((await readdir(join(dir, "runs"))).length, 1);
});

test("run replacement waits for an in-flight run-scoped action", async () => {
  await reset();
  const { replaceCurrentRun, withRunLock } = await import("./store.ts");
  const dir = join(TMP, "o", "r", "6");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "old-run", findings: [] }));

  let releaseAction!: () => void;
  const actionCanFinish = new Promise<void>((resolve) => {
    releaseAction = resolve;
  });
  let actionStarted!: () => void;
  const actionDidStart = new Promise<void>((resolve) => {
    actionStarted = resolve;
  });
  const action = withRunLock("o/r/6", async () => {
    actionStarted();
    await actionCanFinish;
    await writeFile(join(dir, "verdicts.json"), JSON.stringify({ runId: "old-run" }));
  });
  await actionDidStart;

  let replacementFinished = false;
  const replacement = replaceCurrentRun("o/r/6", "new-run", async () => {
    await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "new-run", findings: [] }));
  }).then(() => {
    replacementFinished = true;
  });
  await Promise.resolve();
  assert.equal(replacementFinished, false);

  releaseAction();
  await Promise.all([action, replacement]);
  assert.equal(JSON.parse(await readFile(join(dir, "findings.json"), "utf8")).runId, "new-run");
  await assert.rejects(readFile(join(dir, "verdicts.json"), "utf8"), { code: "ENOENT" });
});

test("a run-scoped read cannot combine new findings with old ordinal state", async () => {
  await reset();
  const { replaceCurrentRun, withRunLock } = await import("./store.ts");
  const dir = join(TMP, "o", "r", "7");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "old-run", findings: [] }));
  await writeFile(join(dir, "verdicts.json"), JSON.stringify({ F1: { decision: "accept" } }));

  let finishProducer!: () => void;
  const producerCanFinish = new Promise<void>((resolve) => {
    finishProducer = resolve;
  });
  let newFindingsWritten!: () => void;
  const producerReachedGap = new Promise<void>((resolve) => {
    newFindingsWritten = resolve;
  });
  const replacement = replaceCurrentRun("o/r/7", "new-run", async () => {
    await writeFile(join(dir, "findings.json"), JSON.stringify({ runId: "new-run", findings: [] }));
    newFindingsWritten();
    await producerCanFinish;
  });
  await producerReachedGap;

  const read = withRunLock("o/r/7", async () => {
    const findings = JSON.parse(await readFile(join(dir, "findings.json"), "utf8"));
    const verdicts = await readFile(join(dir, "verdicts.json"), "utf8").then(JSON.parse, () => ({}));
    return { findings, verdicts };
  });
  finishProducer();

  const state = await read;
  await replacement;
  assert.equal(state.findings.runId, "new-run");
  assert.deepEqual(state.verdicts, {});
});

test.after(reset);

for (const url of ["https://github.com/o/r/pull/1#pullrequestreview-7", null]) {
  test(`readReviewDelivery loads legacy posted records with url ${url}`, async () => {
    // GIVEN: a legacy posted record without comment URLs.
    await reset();
    const { readReviewDelivery } = await import("./store.ts");
    const dir = join(TMP, "o", "r", "8");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "posted.json"), JSON.stringify({ url }));
    // WHEN: delivery is loaded.
    const delivery = await readReviewDelivery(dir);
    // THEN: the legacy URL and default event survive.
    assert.deepEqual(delivery, { url, event: "COMMENT" });
  });
}

test("readReviewDelivery preserves comment URLs", async () => {
  // GIVEN: a posted record with a per-finding URL.
  await reset();
  const { readReviewDelivery } = await import("./store.ts");
  const dir = join(TMP, "o", "r", "9");
  await mkdir(dir, { recursive: true });
  const record = { url: null, comments: { F1: "https://github.com/o/r/pull/1#discussion_r1" } };
  await writeFile(join(dir, "posted.json"), JSON.stringify(record));
  // WHEN: delivery is loaded.
  const delivery = await readReviewDelivery(dir);
  // THEN: comment URLs pass through.
  assert.deepEqual(delivery, { ...record, event: "COMMENT" });
});

test("saveRunArtifacts keeps a run's write-ups by run id, without symlinks", async () => {
  await reset();
  const { saveRunArtifacts, runArtifactsDir } = await import("./store.ts");
  const { symlink } = await import("node:fs/promises");
  // GIVEN: a producer artifact folder with a lens write-up, a nested tool log and a symlink.
  const src = join(TMP, "producer", "findings");
  await mkdir(join(src, "tools"), { recursive: true });
  await writeFile(join(src, "verifier.md"), "F1 confirmed: quoted code");
  await writeFile(join(src, "tools", "typecheck.log"), "ok");
  await symlink("/etc/hosts", join(src, "hosts"));
  // WHEN: it is saved twice for the same run, the second time with new content.
  await saveRunArtifacts("o/r/1", "jr-1-abc", src);
  await writeFile(join(src, "verifier.md"), "F1 confirmed again");
  const dest = await saveRunArtifacts("o/r/1", "jr-1-abc", src);
  // THEN: the latest copy lives under artifacts/<runId>, the symlink is left out,
  // and no temp folder is left behind.
  assert.equal(dest, join(TMP, "o", "r", "1", "artifacts", "jr-1-abc"));
  assert.equal(await readFile(join(dest, "verifier.md"), "utf8"), "F1 confirmed again");
  assert.equal(await readFile(join(dest, "tools", "typecheck.log"), "utf8"), "ok");
  assert.deepEqual((await readdir(dest)).sort(), ["tools", "verifier.md"]);
  assert.deepEqual(await readdir(join(TMP, "o", "r", "1", "artifacts")), ["jr-1-abc"]);
  // AND: unsafe run ids, relative paths and files are refused.
  assert.throws(() => runArtifactsDir("o/r/1", "../x"), /unsafe runId/);
  await assert.rejects(saveRunArtifacts("o/r/1", "jr-1-abc", "relative/dir"), /absolute path/);
  await assert.rejects(saveRunArtifacts("o/r/1", "jr-1-abc", join(src, "verifier.md")), /not a real directory/);
  // AND: a symlinked folder is refused before the earlier copy is touched.
  const linked = join(TMP, "producer", "linked");
  await symlink(src, linked);
  await assert.rejects(saveRunArtifacts("o/r/1", "jr-1-abc", linked), /not a real directory/);
  assert.equal(await readFile(join(dest, "verifier.md"), "utf8"), "F1 confirmed again");
});
