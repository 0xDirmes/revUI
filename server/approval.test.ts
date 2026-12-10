import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

// Exercise the real HTTP boundary with an isolated store and a fake gh executable.
// Nothing in this test can submit a review to GitHub.
test("approval HTTP flow: current commit, retries, failures, and mutually exclusive delivery", async (t) => {
  // GIVEN: an isolated store and a fake GitHub API.
  const temp = await mkdtemp(join(tmpdir(), "revui-approval-"));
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
  const sha = "a".repeat(40);
  const dir = join(process.env.REVUI_DIR, "o/r/1");
  await mkdir(dir, { recursive: true });
  const doc = {
    version: "0.2",
    runId: "test-run",
    baseSha: "b".repeat(40),
    generatedAt: "2026-09-22T00:00:00Z",
    headSha: sha,
    pr: { owner: "o", repo: "r", number: 1, title: "Test PR", url: "https://github.com/o/r/pull/1" },
    overview: {
      lede: "Explain the PR without posting this story.",
      sections: [{ kind: "change", title: "Change", body: [{ type: "prose", text: "A review with no findings." }] }],
    },
    findings: [],
  };
  await writeFile(join(dir, "findings.json"), JSON.stringify(doc));
  const posted = { hash: "prior-comments", url: "https://github.com/o/r/pull/1#review-1", comments: { F1: 123 } };
  const ghState = join(temp, "gh-state.json");
  const calls = join(temp, "calls.jsonl");
  const setState = (over = {}) =>
    writeFile(ghState, JSON.stringify({ state: "open", draft: false, head: { sha }, ...over }));
  await setState();
  await writeFile(
    join(temp, "gh"),
    `#!${process.execPath}
const fs = require('node:fs');
const state = JSON.parse(fs.readFileSync(${JSON.stringify(ghState)}, 'utf8'));
if (process.argv.includes('POST')) {
  const body = fs.readFileSync(0, 'utf8');
  if (state.error) {
    // Real gh: a generic line on stderr, GitHub's body (with the reason) on stdout.
    console.log(JSON.stringify({ message: 'Unprocessable Entity', errors: [state.error], status: '422' }));
    console.error('gh: Unprocessable Entity (HTTP 422)');
    process.exit(1);
  }
  fs.appendFileSync(${JSON.stringify(calls)}, body + '\\n');
  console.log(JSON.stringify({id: 42, html_url: 'https://github.com/o/r/pull/1#pullrequestreview-42'}));
} else if (process.argv[3] === 'user') {
  if (state.loginError) { console.error('gh: HTTP 502'); process.exit(1); }
  console.log('reviewer'); // gh api user --jq .login: the signed-in user
} else if (process.argv.some(arg => arg.endsWith('/reviews?per_page=100'))) {
  console.log('[[]]'); // no draft review
} else if (process.argv.some(arg => arg.includes('/reviews/42/comments'))) {
  // GitHub's per-review endpoint omits line and side, so only the marker identifies the finding.
  console.log(JSON.stringify([[{ path: 'src/retry.ts', line: null, side: null, body: '…\\n\\n<!-- revui finding=F1 run=next-run -->', html_url: 'https://github.com/o/r/pull/1#discussion_r1' }]]));
} else if (state.readError) {
  console.error('gh: HTTP 502');
  process.exit(1);
} else console.log(JSON.stringify(state));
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
  const address = server.httpServer.address();
  const origin = `http://127.0.0.1:${address.port}`;
  const submit = async (over = {}) => {
    const response = await fetch(`${origin}/api/submit`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ prKey: "o/r/1", runId: doc.runId, verdicts: {}, event: "APPROVE", ...over }),
    });
    return { status: response.status, body: await response.json() };
  };

  // Retired routes cannot launch agents or push commits, including from stale clients.
  for (const route of ["/api/implement/retry", "/api/implement/approve"]) {
    const response = await fetch(`${origin}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ prKey: "o/r/1", runId: doc.runId, findingId: "F1" }),
    });
    assert.equal(response.status, 404);
  }
  // The run's write-ups are copied into the store by run id; bad input is refused.
  const saveArtifacts = async (body: object) => {
    const response = await fetch(`${origin}/api/run-artifacts`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const producer = join(dir, "..", "producer-artifacts");
  await mkdir(producer, { recursive: true });
  await writeFile(join(producer, "verifier.md"), "F1 confirmed");
  const saved = await saveArtifacts({ prKey: "o/r/1", runId: doc.runId, dir: producer });
  assert.equal(saved.status, 200);
  assert.equal(await readFile(join(saved.body.path, "verifier.md"), "utf8"), "F1 confirmed");
  assert.equal((await saveArtifacts({ prKey: "../x", runId: doc.runId, dir: producer })).status, 400);
  assert.equal((await saveArtifacts({ prKey: "o/r/1", runId: "../x", dir: producer })).status, 422);
  assert.equal((await saveArtifacts({ prKey: "o/r/1", runId: doc.runId, dir: "relative" })).status, 422);

  // A producer publishes a run; the next run archives it under runs/. Only v0.2 is accepted.
  const publish = async (body: object) => {
    const response = await fetch(`${origin}/api/run`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const otherPr = { ...doc.pr, number: 3, url: "https://github.com/o/r/pull/3" };
  const otherDir = join(process.env.REVUI_DIR, "o/r/3");
  assert.deepEqual((await publish({ ...doc, pr: otherPr, runId: "first-run" })).body, {
    ok: true,
    prKey: "o/r/3",
    runId: "first-run",
  });
  assert.equal((await publish({ ...doc, pr: otherPr, runId: "second-run" })).status, 200);
  assert.equal(JSON.parse(await readFile(join(otherDir, "findings.json"), "utf8")).runId, "second-run");
  const [archived] = await readdir(join(otherDir, "runs"));
  assert.match(archived, /^second-run-replaced-/);
  assert.equal(
    JSON.parse(await readFile(join(otherDir, "runs", archived, "findings.json"), "utf8")).runId,
    "first-run",
  );
  const v01 = JSON.parse(await readFile(new URL("../fixtures/legacy.findings.json", import.meta.url), "utf8"));
  const refused = await publish(v01);
  assert.equal(refused.status, 422);
  assert.match(refused.body.error, /Only v0\.2 runs can be published/);

  assert.equal((await submit({ event: "INVALID" })).status, 400);
  // With nothing to post, a comment submit is a body-only review (server/submit.test.ts).
  assert.deepEqual((await submit({ event: "COMMENT", dryRun: true })).body.payload.comments, []);
  assert.equal((await submit({ runId: "old-run" })).status, 409);
  // GitHub never lets you approve your own PR. If the signed-in user can't be looked
  // up, nothing is blocked. (The login is cached once known, so this runs first.)
  const preSubmit = async () => (await fetch(`${origin}/api/pending-review?pr=o/r/1`)).json();
  await setState({ user: { login: "reviewer" }, loginError: true });
  assert.equal((await submit({ dryRun: true })).status, 200);
  assert.equal((await preSubmit()).ownPr, false);
  // A newer head does not block approval. The review stays pinned to the reviewed commit.
  await setState({ head: { sha: "b".repeat(40) } });
  const newerHead = await submit({ dryRun: true });
  assert.equal(newerHead.status, 200);
  assert.equal(newerHead.body.payload.commit_id, sha);
  await setState({ state: "closed" });
  assert.equal((await submit()).status, 409);
  // Drafts warn in the dialog but are not blocked.
  await setState({ draft: true });
  assert.equal((await submit({ dryRun: true })).status, 200);
  // On your own PR the dialog's pre-check says so, and the server refuses before
  // posting. GitHub logins are case-insensitive.
  await setState({ user: { login: "Reviewer" } });
  assert.equal((await preSubmit()).ownPr, true);
  for (const dryRun of [false, true]) {
    const own = await submit({ dryRun });
    assert.equal(own.status, 409);
    assert.match(own.body.error, /can't approve your own PR/);
  }
  await setState({ user: { login: "someone-else" } });
  assert.equal((await preSubmit()).ownPr, false);
  // A failed PR read leaves the dialog's warnings and gates off; the server still checks.
  await setState({ user: { login: "reviewer" }, draft: true, readError: true });
  assert.deepEqual(await preSubmit(), {
    pending: null,
    headChanged: false,
    headSha: null,
    prDraft: false,
    ownPr: false,
  });
  // When GitHub rejects anyway, its reason (on gh's stdout) reaches the reviewer.
  await setState({ error: "Review Can not approve your own pull request" });
  const rejected = await submit();
  assert.equal(rejected.status, 502);
  assert.equal(rejected.body.error, "gh review submission failed");
  assert.equal(
    rejected.body.detail,
    "Review Can not approve your own pull request — gh: Unprocessable Entity (HTTP 422)",
  );
  await setState();
  const dryRun = await submit({ dryRun: true });
  assert.equal(dryRun.body.dryRun, true);
  await assert.rejects(readFile(calls), { code: "ENOENT" });
  const result = await submit();
  assert.equal(result.status, 200);
  assert.equal(result.body.event, "APPROVE");
  assert.equal(result.body.posted, 0);
  assert.equal(result.body.url, "https://github.com/o/r/pull/1#pullrequestreview-42");
  assert.equal((await submit()).body.idempotent, true);
  const payloads = (await readFile(calls, "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].event, "APPROVE");
  assert.equal(payloads[0].commit_id, sha);
  assert.deepEqual(payloads[0].comments, []);
  assert.equal(JSON.parse(await readFile(join(dir, "posted.json"), "utf8")).event, "APPROVE");
  await assert.rejects(readFile(join(dir, "implementations.json")), { code: "ENOENT" });
  await assert.rejects(readFile(join(dir, "tone-deltas.json")), { code: "ENOENT" });

  // Start a fresh run fixture, with no delivery record.
  await rm(join(dir, "posted.json"));
  doc.runId = "next-run";

  // The live client verdicts must accompany approval even before autosave lands.
  const fixture = JSON.parse(await readFile(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
  const finding = fixture.findings[0];
  doc.findings = ["F1", "F2", "F3", "F4"].map((id) => ({ ...finding, id }));
  await writeFile(join(dir, "findings.json"), JSON.stringify(doc));
  const verdicts = {
    F1: { decision: "accept" },
    F2: { decision: "modify", finalComment: "Updated inline comment" },
    F3: { decision: "omit" },
  };
  const preview = await submit({ verdicts, dryRun: true });
  assert.equal(preview.body.posted, 2);
  assert.equal(
    preview.body.payload.comments[1].body,
    `${finding.suggestedComment.badgeMarkdown}\n\nUpdated inline comment\n\n<!-- revui finding=F2 run=next-run -->`,
  );
  // WHEN: accepted and modified findings are posted.
  const withComments = await submit({ verdicts });
  // THEN: delivery records individual comment URLs without changing the payload.
  assert.equal(
    JSON.parse(await readFile(join(dir, "posted.json"), "utf8")).comments.F1,
    "https://github.com/o/r/pull/1#discussion_r1",
  );
  assert.equal(withComments.status, 200);
  assert.equal(withComments.body.posted, 2);
  assert.equal((await submit({ verdicts })).body.idempotent, true);
  const allPayloads = (await readFile(calls, "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(allPayloads.length, 2);
  assert.equal(allPayloads[1].event, "APPROVE");
  assert.equal(allPayloads[1].commit_id, sha);
  assert.deepEqual(allPayloads[1].comments, preview.body.payload.comments);
  assert.equal(
    allPayloads[1].comments[0].body,
    `${finding.suggestedComment.badgeMarkdown}\n\n${finding.suggestedComment.body}\n\n<!-- revui finding=F1 run=next-run -->`,
  );
  assert.equal(JSON.parse(await readFile(join(dir, "posted.json"), "utf8")).count, 2);

  const afterApproval = await submit({ event: "COMMENT", verdicts });
  assert.equal(afterApproval.body.idempotent, true);
  assert.equal(afterApproval.body.event, "APPROVE");
  const loaded = await (await fetch(`${origin}/api/findings?pr=o/r/1`)).json();
  assert.equal(loaded.posted.event, "APPROVE");
  assert.equal(loaded.posted.comments.F1, "https://github.com/o/r/pull/1#discussion_r1");

  // Competing tabs: COMMENT wins, APPROVE returns the original delivery.
  await rm(join(dir, "posted.json"));
  // A rebase after the dialog opened must not post stale inline locations or
  // consume the run, including when merging into a pending draft.
  await setState({ head: { sha: "c".repeat(40) } });
  for (const mergePending of [false, true]) {
    const stale = await submit({ event: "COMMENT", verdicts, mergePending });
    assert.equal(stale.status, 409);
    assert.match(stale.body.error, /Regenerate the review/);
  }
  assert.equal((await readFile(calls, "utf8")).trim().split("\n").length, 2);
  await assert.rejects(readFile(join(dir, "posted.json")), { code: "ENOENT" });
  // Commenting on your own PR is fine; only approving it is refused.
  await setState({ user: { login: "reviewer" }, head: { sha: "c".repeat(40) } });
  const commented = await submit({ event: "COMMENT", verdicts, reviewedHead: sha });
  assert.equal(commented.body.event, "COMMENT");
  const commentPayload = (await readFile(calls, "utf8")).trim().split("\n").map(JSON.parse)[2];
  assert.equal(commentPayload.commit_id, sha);
  const afterComment = await submit({ verdicts });
  assert.equal(afterComment.body.idempotent, true);
  assert.equal(afterComment.body.event, "COMMENT");
  assert.equal((await readFile(calls, "utf8")).trim().split("\n").length, 3);

  await rm(join(dir, "posted.json"));
  await setState();
  const racing = await Promise.all([submit({ event: "COMMENT", verdicts }), submit({ verdicts })]);
  assert.equal(racing.filter((r) => r.body.idempotent).length, 1);
  assert.equal(racing[0].body.event, racing[1].body.event);
  assert.equal((await readFile(calls, "utf8")).trim().split("\n").length, 4);

  // Old separate delivery records also consume the run after upgrade.
  await rm(join(dir, "posted.json"));
  await writeFile(join(dir, "approved.json"), JSON.stringify({ ...posted, count: 2 }));
  assert.equal((await submit({ event: "COMMENT", verdicts })).body.event, "APPROVE");
  await rm(join(dir, "approved.json"));
  await writeFile(join(dir, "posted.json"), JSON.stringify(posted));
  assert.equal((await submit({ verdicts })).body.event, "COMMENT");
  assert.equal((await readFile(calls, "utf8")).trim().split("\n").length, 4);

  await rm(join(dir, "posted.json"));
  // A stale client or saved verdict may still flag Implement. It must remain a
  // normal comment submission, with no local agent or git activity.
  const demo = JSON.parse(await readFile(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
  doc.findings = demo.findings;
  await writeFile(join(dir, "findings.json"), JSON.stringify(doc));
  const agentCalls = join(temp, "agent-calls");
  for (const executable of ["claude", "git"]) {
    await writeFile(
      join(temp, executable),
      `#!${process.execPath}
require('node:fs').writeFileSync(${JSON.stringify(agentCalls)}, 'unexpected execution');
process.exit(1);
`,
      { mode: 0o755 },
    );
  }
  // Supply the old clone configuration too: a disconnected queue must not be
  // mistaken for a queue merely skipped because the repo is unconfigured.
  await writeFile(join(process.env.REVUI_DIR, "config.json"), JSON.stringify({ repos: { "o/r": { path: temp } } }));
  const legacyVerdicts = Object.fromEntries(doc.findings.map((f) => [f.id, { decision: "accept", implement: true }]));
  const comments = await submit({ event: "COMMENT", verdicts: legacyVerdicts });
  assert.equal(comments.status, 200);
  assert.equal(comments.body.posted, doc.findings.length);
  assert.equal("implementing" in comments.body, false);
  assert.equal("implementConfig" in comments.body, false);
  assert.equal((await submit({ event: "COMMENT", verdicts: legacyVerdicts })).body.idempotent, true);
  const legacyPayloads = (await readFile(calls, "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(legacyPayloads.length, 5);
  assert.equal(legacyPayloads[4].event, "COMMENT");
  assert.equal(legacyPayloads[4].comments.length, doc.findings.length);
  await assert.rejects(readFile(agentCalls), { code: "ENOENT" });
  await assert.rejects(readFile(join(dir, "implementations.json")), { code: "ENOENT" });

  // A verdict save for a PR with no findings.json is an error response, not a crashed server.
  const orphan = await fetch(`${origin}/api/verdict`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ prKey: "o/r/2", runId: "none", verdicts: {} }),
  });
  assert.equal(orphan.status, 500);
  assert.equal((await fetch(`${origin}/api/me`)).ok, true);
});
