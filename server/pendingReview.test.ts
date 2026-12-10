import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { commentBody } from "../src/lib/postReview.ts";

// Merging into a draft review over the real HTTP boundary, with an isolated store
// and a fake gh executable. Nothing in this test can reach GitHub.
test("draft review merge: detect, refuse stale or missing drafts, add only new threads", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "revui-draft-"));
  const previous = { path: process.env.PATH, dir: process.env.REVUI_DIR, dryRun: process.env.REVUI_DRY_RUN };
  process.env.REVUI_DIR = join(temp, "reviews");
  delete process.env.REVUI_DRY_RUN;
  process.env.PATH = `${temp}:${previous.path}`;
  let server;
  t.after(async () => {
    await server?.close();
    process.env.PATH = previous.path;
    for (const [key, value] of [
      ["REVUI_DIR", previous.dir],
      ["REVUI_DRY_RUN", previous.dryRun],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(temp, { recursive: true, force: true });
  });

  const demo = JSON.parse(await readFile(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
  const second = {
    ...demo.findings[0],
    id: "F2",
    suggestedComment: { ...demo.findings[0].suggestedComment, body: "Second comment." },
  };
  const doc = { ...demo, findings: [demo.findings[0], second, { ...second, id: "F3" }] };
  const prKey = "example/demo/1";
  const dir = join(process.env.REVUI_DIR, prKey);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "findings.json"), JSON.stringify(doc));
  const verdicts = { F1: { decision: "accept" as const }, F2: { decision: "accept" as const } };
  const draftUrl = "https://github.com/example/demo/pull/1#pullrequestreview-7";
  const draft = (commit_id: string) => ({ id: 7, node_id: "PRR_7", state: "PENDING", commit_id, html_url: draftUrl });

  const ghState = join(temp, "gh-state.json");
  const calls = join(temp, "calls.jsonl");
  const setState = (state: Record<string, unknown>) =>
    writeFile(ghState, JSON.stringify({ pr: { head: { sha: doc.headSha } }, ...state }));
  await writeFile(
    join(temp, "gh"),
    `#!${process.execPath}
const fs = require('node:fs');
const state = JSON.parse(fs.readFileSync(${JSON.stringify(ghState)}, 'utf8'));
const path = process.argv[3];
if (path === 'graphql') {
  const req = JSON.parse(fs.readFileSync(0, 'utf8'));
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(req) + '\\n');
  console.log(JSON.stringify(req.query.includes('submitPullRequestReview')
    ? { data: { submitPullRequestReview: { pullRequestReview: { url: ${JSON.stringify(draftUrl)} } } } }
    : { data: { addPullRequestReviewThread: { thread: { id: 'T' } } } }));
} else if (process.argv.includes('POST')) {
  fs.appendFileSync(${JSON.stringify(calls)}, '"rest post"\\n');
  console.log('{}');
} else if (path.endsWith('/pulls/1')) {
  if (!state.pr) process.exit(1);
  console.log(JSON.stringify(state.pr));
}
else if (path.includes('/reviews/7/comments')) console.log(JSON.stringify(state.comments));
else console.log(JSON.stringify(state.reviews));
`,
    { mode: 0o755 },
  );

  // A private dep cache and no dep discovery: a server closed mid-bundle leaves
  // a 50 MB deps_temp_* folder in the shared node_modules/.vite.
  server = await createServer({
    cacheDir: join(temp, "vite-cache"),
    optimizeDeps: { noDiscovery: true },
    server: { port: 0, host: "127.0.0.1", strictPort: false },
    logLevel: "silent",
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const preSubmit = async () => (await fetch(`${origin}/api/pending-review?pr=${prKey}`)).json();
  const pending = async () => (await preSubmit()).pending;
  const submit = async (decisions: object = verdicts) => {
    const response = await fetch(`${origin}/api/submit`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ prKey, runId: doc.runId, verdicts: decisions, event: "COMMENT", mergePending: true }),
    });
    return { status: response.status, body: await response.json() };
  };
  const readCalls = async () =>
    (await readFile(calls, "utf8").catch(() => ""))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));

  await setState({ reviews: [{ ...draft("a".repeat(40)), state: "COMMENTED" }], comments: [] });
  assert.equal(await pending(), null);
  assert.match((await submit()).body.error, /draft review on GitHub is gone/);

  // The dialog reports changed heads and the current one. Failed lookups are retried at submission.
  await setState({ reviews: [], pr: { head: { sha: "c".repeat(40) } } });
  assert.deepEqual(await preSubmit(), {
    pending: null,
    headChanged: true,
    headSha: "c".repeat(40),
    prDraft: false,
    ownPr: false,
  });
  await setState({ reviews: [], pr: { head: { sha: doc.headSha } } });
  assert.equal((await preSubmit()).headChanged, false);
  await setState({ reviews: [], pr: { head: { sha: doc.headSha }, draft: true } });
  assert.equal((await preSubmit()).prDraft, true);
  await setState({ reviews: [], pr: null });
  assert.equal((await preSubmit()).headChanged, false);
  const unavailable = await submit();
  assert.equal(unavailable.status, 502);
  assert.match(unavailable.body.error, /Could not verify the PR/);
  assert.deepEqual(await readCalls(), []);

  await setState({ reviews: [draft("a".repeat(40))], comments: [] });
  assert.match((await pending()).staleError, /older commit \(aaaaaaa\)/);
  const stale = await submit();
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /older commit/);
  assert.deepEqual(await readCalls(), []);

  // Refuse an oversized draft before adding threads, then submit the shortened draft.
  const withOmission = { ...verdicts, F3: { decision: "omit", reason: "Already handled." } };
  await setState({ reviews: [{ ...draft(doc.headSha), body: "x".repeat(65_536) }], comments: [] });
  assert.equal((await submit(withOmission)).status, 422);
  assert.deepEqual(await readCalls(), []);
  await setState({
    reviews: [{ ...draft(doc.headSha), body: "My existing draft." }],
    comments: [{ path: "src/retry.ts", body: commentBody(doc.findings[0], verdicts.F1, "", doc.runId) }],
  });
  assert.deepEqual(await pending(), { comments: 1, url: draftUrl, staleError: null });
  const merged = await submit(withOmission);
  assert.equal(merged.status, 200);
  assert.equal(merged.body.url, draftUrl);
  const [add, submitted, ...rest] = await readCalls();
  assert.deepEqual(add.variables.input, {
    pullRequestReviewId: "PRR_7",
    path: "src/retry.ts",
    body: commentBody(second, verdicts.F2, "", doc.runId),
    line: 2,
    side: "RIGHT",
  });
  assert.match(submitted.variables.body, /^My existing draft\.\n\nOmitted:/);
  assert.match(submitted.variables.body, /Already handled\./);
  await rm(join(dir, "posted.json"));
  await submit();
  const noOmissions = (await readCalls()).at(-1);
  assert.deepEqual(noOmissions.variables, { id: "PRR_7", event: "COMMENT" });
  assert.deepEqual(rest, []);
});
