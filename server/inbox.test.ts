// Run: node --test
// The inbox against a temporary store and a GitHub whose reads the test holds and
// releases one by one, so each repository's listing settles when the test says.
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "vite";

// store.ts reads REVUI_DIR when it loads, so point it at the temp store first. The
// server modules resolve imports the way the app's Vite server does.
const TMP = join(tmpdir(), `revui-inbox-test-${process.pid}`);
process.env.REVUI_DIR = TMP;
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
after(async () => {
  await vite.close();
  await rm(TMP, { recursive: true, force: true });
});
const { createInbox } = (await vite.ssrLoadModule("/server/inbox.ts")) as typeof import("./inbox.ts");
const { dirOf } = (await vite.ssrLoadModule("/server/store.ts")) as typeof import("./store.ts");
const { loadDocAndVerdicts } = (await vite.ssrLoadModule("/server/http.ts")) as typeof import("./http.ts");

type Inbox = ReturnType<typeof createInbox>;
type Snapshot = Awaited<ReturnType<Inbox["read"]>>;

const REVIEWED = "a".repeat(40);
const LATER = "c".repeat(40);
const TTL = 45_000;

beforeEach(() => rm(TMP, { recursive: true, force: true }));

// A local run for prKey with `findings` findings on `headSha`, and optional decisions.
async function review(prKey: string, findings = 2, decisions: Record<string, string> = {}, headSha = REVIEWED) {
  const dir = dirOf(prKey);
  await mkdir(dir, { recursive: true });
  const list = Array.from({ length: findings }, (_, i) => ({ id: `F${i + 1}` }));
  await writeFile(join(dir, "findings.json"), JSON.stringify({ version: "0.1", headSha, findings: list }));
  await decide(prKey, decisions);
}
const decide = (prKey: string, decisions: Record<string, string>) =>
  writeFile(
    join(dirOf(prKey), "verdicts.json"),
    JSON.stringify(Object.fromEntries(Object.entries(decisions).map(([id, decision]) => [id, { decision }]))),
  );

const pr = (number: number, head = REVIEWED) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/x/y/pull/${number}`,
  updatedAt: `2026-12-0${number}T00:00:00Z`,
  createdAt: "2026-12-01T00:00:00Z",
  additions: 1,
  deletions: 1,
  author: { login: "someone" },
  headRefOid: head,
  baseRefName: "main",
  headRefName: `branch-${number}`,
  headRepository: { nameWithOwner: "me/fork" },
});
const ghFailure = (stderr: string) => Object.assign(new Error("gh exited 1"), { stderr });

// Every listing and comparison waits until the test releases it. `me` owns every
// repository, so each open PR is eligible.
function heldGitHub() {
  const held = new Map<string, Array<{ resolve: (s: string) => void; reject: (e: Error) => void }>>();
  const calls: string[] = [];
  const gh = (args: string[]) => {
    if (args[0] === "api" && args[1] === "user") return Promise.resolve("me\n");
    const key = args[0] === "pr" ? args[args.indexOf("--repo") + 1] : args[1];
    calls.push(key);
    return new Promise<string>((resolve, reject) => {
      if (!held.has(key)) held.set(key, []);
      held.get(key)!.push({ resolve, reject });
    });
  };
  return {
    gh,
    calls,
    waiting: (key: string) => held.get(key)?.length ?? 0,
    // A listing starts once the login lookup settles, a few ticks after the read
    // that started it, so give it those ticks to arrive.
    async release(key: string, result: object[] | string | Error) {
      for (let tick = 0; tick < 50 && !held.get(key)?.length; tick++) await new Promise(setImmediate);
      const read = held.get(key)?.shift();
      assert.ok(read, `no held read for ${key}`);
      if (result instanceof Error) read.reject(result);
      else read.resolve(typeof result === "string" ? result : JSON.stringify(result));
    },
  };
}

function setup() {
  const github = heldGitHub();
  let clock = 1_000_000;
  const inbox = createInbox({ gh: github.gh, now: () => clock, ttlMs: TTL, waitMs: 2_000 });
  return { github, inbox, later: () => (clock += TTL) };
}

// The next response after `prev`, waiting for a completion if none has landed yet.
const next = (inbox: Inbox, prev: Snapshot) => inbox.read({ since: prev.version });
const keys = (s: Snapshot) => s.rows.map((r) => r.prKey);
const state = (s: Snapshot) => Object.fromEntries(s.repos.map((r) => [r.repo, r.state]));
const row = (s: Snapshot, prKey: string) => s.rows.find((r) => r.prKey === prKey);
const checking = (s: Snapshot) => s.repos.some((r) => r.state === "checking");
// Follow completions from `s` until `done` holds, as the browser does.
async function until(inbox: Inbox, s: Snapshot, done: (s: Snapshot) => boolean) {
  while (!done(s)) s = await next(inbox, s);
  return s;
}
const settle = (inbox: Inbox, s: Snapshot) => until(inbox, s, (x) => !checking(x));

// Both repositories hold one reviewed PR and have listed successfully once.
async function loaded() {
  const t = setup();
  await review("me/a/1");
  await review("me/b/2");
  const first = await t.inbox.read();
  await t.github.release("me/a", [pr(1)]);
  await t.github.release("me/b", [pr(2)]);
  const s = await settle(t.inbox, first);
  assert.deepEqual(keys(s), ["me/b/2", "me/a/1"]);
  return { ...t, loaded: s };
}

test("first load answers at once with every repository checking, then each completion as it lands", async () => {
  const { github, inbox } = setup();
  await review("me/a/1");
  await review("me/b/2");

  const first = await inbox.read();
  assert.deepEqual(first.rows, []);
  assert.deepEqual(first.repos, [
    { repo: "me/a", state: "checking", checkedAt: null },
    { repo: "me/b", state: "checking", checkedAt: null },
  ]);
  assert.equal(first.scopedRepos, 2);
  assert.equal(first.stale, false);

  await github.release("me/a", [pr(1)]);
  const afterA = await next(inbox, first);
  assert.deepEqual(keys(afterA), ["me/a/1"]);
  assert.deepEqual(state(afterA), { "me/a": "available", "me/b": "checking" });
  assert.equal(afterA.repos[0].checkedAt, new Date(1_000_000).toISOString());
  assert.ok(afterA.version > first.version);

  await github.release("me/b", [pr(2)]);
  const afterB = await next(inbox, afterA);
  assert.deepEqual(keys(afterB), ["me/b/2", "me/a/1"]);
  assert.deepEqual(state(afterB), { "me/a": "available", "me/b": "available" });
});

test("a due refresh returns the known rows while every repository is checking again", async () => {
  const { github, inbox, later, loaded: before } = await loaded();
  later();
  const during = await inbox.read();
  assert.deepEqual(keys(during), keys(before));
  assert.deepEqual(state(during), { "me/a": "checking", "me/b": "checking" });
  assert.equal(during.repos[0].checkedAt, before.repos[0].checkedAt, "rows keep their last successful time");
  assert.equal(github.waiting("me/a"), 1);
  assert.equal(github.waiting("me/b"), 1);
});

test("a listing stays current for the TTL, so reads within it make no GitHub call", async () => {
  const { github, inbox } = await loaded();
  const calls = github.calls.length;
  const s = await inbox.read();
  assert.deepEqual(state(s), { "me/a": "available", "me/b": "available" });
  assert.equal(github.calls.length, calls);
});

test("concurrent reads from the inbox, review pages and new tabs share one listing per repository", async () => {
  const { github, inbox } = setup();
  await review("me/a/1");
  await review("me/b/2");
  const reads = await Promise.all([inbox.read(), inbox.read(), inbox.read()]);
  for (const s of reads) assert.deepEqual(state(s), { "me/a": "checking", "me/b": "checking" });
  // A follower waiting on the next completion and a fresh tab share it too.
  const waiting = next(inbox, reads[0]);
  await inbox.read();
  assert.deepEqual(github.calls, ["me/a", "me/b"]);

  await github.release("me/a", [pr(1)]);
  assert.deepEqual(keys(await waiting), ["me/a/1"]);
  await github.release("me/b", [pr(2)]);
  const all = await Promise.all([inbox.read(), inbox.read()]);
  for (const s of all) assert.deepEqual(keys(s), ["me/b/2", "me/a/1"]);
  assert.deepEqual(github.calls, ["me/a", "me/b"]);
});

test("a successful empty listing for A and a failure for B give two distinct results", async () => {
  const { github, inbox, later, loaded: before } = await loaded();
  const bCheckedAt = before.repos[1].checkedAt;
  later();
  const during = await inbox.read();
  await github.release("me/a", []);
  await github.release("me/b", ghFailure("HTTP 502: Bad Gateway"));
  const s = await settle(inbox, during);

  assert.deepEqual(keys(s), ["me/b/2"], "A's rows are replaced by its empty listing; B keeps its last rows");
  assert.deepEqual(s.repos, [
    { repo: "me/a", state: "available", checkedAt: new Date(1_000_000 + TTL).toISOString() },
    { repo: "me/b", state: "unavailable", checkedAt: bCheckedAt, error: "HTTP 502: Bad Gateway" },
  ]);
  assert.equal(s.stale, true);
  assert.equal(s.error, "1 repo(s) unreachable: me/b");
});

test("every repository unavailable with no previous success returns no rows and each failure", async () => {
  const { github, inbox } = setup();
  await review("me/a/1");
  await review("me/b/2");
  const first = await inbox.read();
  await github.release("me/a", ghFailure("HTTP 401: Bad credentials"));
  await github.release("me/b", ghFailure("HTTP 401: Bad credentials"));
  const s = await settle(inbox, first);
  assert.deepEqual(s.rows, []);
  assert.deepEqual(s.repos, [
    { repo: "me/a", state: "unavailable", checkedAt: null, error: "HTTP 401: Bad credentials" },
    { repo: "me/b", state: "unavailable", checkedAt: null, error: "HTTP 401: Bad credentials" },
  ]);
  assert.equal(s.stale, true);
  assert.equal(s.scopedRepos, 2);
});

test("every repository unavailable after a success keeps every previous row and its time", async () => {
  const { github, inbox, later, loaded: before } = await loaded();
  later();
  const during = await inbox.read();
  await github.release("me/a", ghFailure("offline"));
  await github.release("me/b", ghFailure("offline"));
  const s = await settle(inbox, during);
  assert.deepEqual(keys(s), keys(before));
  assert.deepEqual(
    s.repos.map((r) => [r.state, r.checkedAt]),
    before.repos.map((r) => ["unavailable", r.checkedAt]),
  );
  assert.equal(s.stale, true);
});

test("a failed repository is retried after the TTL, and recovery clears its error and shows its new listing", async () => {
  const { github, inbox, later } = await loaded();
  later();
  let s = await inbox.read();
  await github.release("me/a", [pr(1)]);
  await github.release("me/b", ghFailure("HTTP 502"));
  s = await settle(inbox, s);
  assert.equal(state(s)["me/b"], "unavailable");

  // Within the TTL the failure stands; no retry on every read.
  assert.equal(state(await inbox.read())["me/b"], "unavailable");
  assert.equal(github.waiting("me/b"), 0);

  later();
  const retrying = await inbox.read();
  const b = retrying.repos.find((r) => r.repo === "me/b")!;
  assert.equal(b.state, "checking");
  assert.equal(b.error, "HTTP 502", "the last failure stays visible while the retry runs");
  await github.release("me/a", [pr(1)]);
  await github.release("me/b", [pr(3), pr(4)]);
  s = retrying;
  s = await settle(inbox, s);
  assert.deepEqual(keys(s), ["me/b/4", "me/b/3", "me/a/1"], "B's actual new listing, not its old one");
  assert.deepEqual(s.repos[1], {
    repo: "me/b",
    state: "available",
    checkedAt: new Date(1_000_000 + 2 * TTL).toISOString(),
  });
  assert.equal(s.stale, false);
  assert.equal(s.error, undefined);
});

test("a decision saved while GitHub is held shows in the first response and after an unchanged listing", async () => {
  const { github, inbox, later, loaded: before } = await loaded();
  assert.deepEqual([row(before, "me/a/1")?.accepted, row(before, "me/a/1")?.omitted], [0, 0]);
  later();
  await inbox.read(); // GitHub is now held for both repositories
  await decide("me/a/1", { F1: "omit" });

  const held = await inbox.read();
  assert.deepEqual(state(held), { "me/a": "checking", "me/b": "checking" });
  assert.deepEqual([row(held, "me/a/1")?.accepted, row(held, "me/a/1")?.omitted], [0, 1]);

  await github.release("me/a", [pr(1)]);
  await github.release("me/b", [pr(2)]);
  const s = await settle(inbox, held);
  assert.deepEqual([row(s, "me/a/1")?.accepted, row(s, "me/a/1")?.omitted], [0, 1]);
});

test("rows carry what review navigation and the unread count read", async () => {
  const { loaded: s } = await loaded();
  const r = row(s, "me/a/1")!;
  assert.equal(r.pending, true, "a run never opened is unread");
  assert.deepEqual([r.baseRefName, r.headRefName, r.headRepository], ["main", "branch-1", "me/fork"]);
  assert.deepEqual([r.owner, r.repo, r.number, r.title, r.reviewed, r.findings], ["me", "a", 1, "PR 1", true, 2]);
});

test("new commits since the review arrive without holding the rows, and keep showing while the head moves", async () => {
  const { github, inbox, later } = await loaded();
  const compare = (head: string) => `repos/me/a/compare/${REVIEWED}...${head}`;
  const listed = (head: string) => (x: Snapshot) =>
    row(x, "me/a/1")?.headSha === head && state(x)["me/b"] !== "checking";
  later();
  let s = await inbox.read();
  await github.release("me/a", [pr(1, LATER)]);
  await github.release("me/b", [pr(2)]);
  s = await until(inbox, s, listed(LATER));
  // The new listing shows while its comparison is outstanding, and the repository stays checking.
  assert.equal(row(s, "me/a/1")?.commitsSinceReview, 0);
  assert.equal(state(s)["me/a"], "checking");
  assert.equal(github.waiting(compare(LATER)), 1);

  await github.release(compare(LATER), "3\n");
  s = await next(inbox, s);
  assert.equal(row(s, "me/a/1")?.commitsSinceReview, 3);
  assert.deepEqual(state(s), { "me/a": "available", "me/b": "available" });

  // The head moves again: the last count for this review shows until the new one lands.
  const newer = "d".repeat(40);
  later();
  s = await inbox.read();
  await github.release("me/a", [pr(1, newer)]);
  await github.release("me/b", [pr(2)]);
  s = await until(inbox, s, listed(newer));
  assert.equal(row(s, "me/a/1")?.commitsSinceReview, 3);
  assert.equal(state(s)["me/a"], "checking");
  await github.release(compare(newer), "4\n");
  s = await next(inbox, s);
  assert.equal(row(s, "me/a/1")?.commitsSinceReview, 4);
});

test("a failed comparison reads as no new commits and is not retried until the TTL passes", async () => {
  const { github, inbox, later } = await loaded();
  const compare = `repos/me/a/compare/${REVIEWED}...${LATER}`;
  later();
  let s = await inbox.read();
  await github.release("me/a", [pr(1, LATER)]);
  await github.release("me/b", [pr(2)]);
  s = await until(inbox, s, (x) => row(x, "me/a/1")?.headSha === LATER && state(x)["me/b"] !== "checking");
  await github.release(compare, ghFailure("HTTP 404"));
  s = await next(inbox, s);
  assert.equal(row(s, "me/a/1")?.commitsSinceReview, 0);
  assert.deepEqual(state(s), { "me/a": "available", "me/b": "available" });
  const calls = github.calls.length;
  await inbox.read();
  assert.equal(github.calls.length, calls);
});

test("a read asking to wait returns after waitMs when nothing completes, and at once when nothing is checking", async () => {
  const { inbox } = await loaded();
  const idle = await inbox.read();
  const started = Date.now();
  await inbox.read({ since: idle.version });
  assert.ok(Date.now() - started < 1_000, "nothing outstanding, so no wait");

  const { inbox: held } = setup();
  await review("me/a/1");
  const first = await held.read();
  const t0 = Date.now();
  const s = await held.read({ since: first.version });
  assert.ok(Date.now() - t0 >= 1_900, "waited for a completion that never came");
  assert.deepEqual(state(s), { "me/a": "checking", "me/b": "checking" });
});

test("a PR leaving the listing leaves the inbox only: its run and decisions stay readable", async () => {
  const { github, inbox, later } = await loaded();
  const fixture = JSON.parse(await readFile(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
  const doc = { ...fixture, headSha: REVIEWED, pr: { ...fixture.pr, owner: "me", repo: "a", number: 1 } };
  await writeFile(join(dirOf("me/a/1"), "findings.json"), JSON.stringify(doc));
  await decide("me/a/1", { F1: "accept" });

  later();
  let s = await inbox.read();
  await github.release("me/a", []);
  await github.release("me/b", [pr(2)]);
  s = await settle(inbox, s);
  assert.deepEqual(keys(s), ["me/b/2"]);

  const { doc: kept, verdicts } = await loadDocAndVerdicts(dirOf("me/a/1"));
  assert.equal(kept.runId, fixture.runId);
  assert.deepEqual(verdicts, { F1: { decision: "accept" } });
});
