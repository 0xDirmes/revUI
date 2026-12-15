import { test } from "node:test";
import assert from "node:assert/strict";
import { checkingLines, checkingNotice, inboxView, unavailableLines } from "./repoStatus.ts";
import type { InboxRow, RepoStatus } from "./api";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const repo = (name: string, state: RepoStatus["state"], over: Partial<RepoStatus> = {}): RepoStatus => ({
  repo: name,
  state,
  checkedAt: null,
  ...over,
});

test("checkingNotice names up to three checking repositories, then counts them", () => {
  assert.equal(checkingNotice([repo("o/a", "available"), repo("o/b", "unavailable")]), null);
  assert.equal(
    checkingNotice([repo("o/a", "checking"), repo("o/b", "available"), repo("o/c", "checking")]),
    "Checking GitHub for o/a, o/c…",
  );
  assert.equal(
    checkingNotice(["o/a", "o/b", "o/c", "o/d"].map((n) => repo(n, "checking"))),
    "Checking GitHub for 4 repositories…",
  );
});

test("unavailableLines says how old each unavailable repository's rows are and why it failed", () => {
  assert.deepEqual(
    unavailableLines(
      [
        repo("o/a", "available", { checkedAt: "2026-12-07T11:59:00Z" }),
        repo("o/b", "unavailable", { checkedAt: "2026-12-07T11:57:30Z", error: "HTTP 502" }),
        repo("o/c", "unavailable", { error: "HTTP 401: Bad credentials" }),
        repo("o/d", "unavailable", { checkedAt: "2026-12-07T09:10:00Z" }),
        repo("o/e", "unavailable", { checkedAt: "2026-12-07T11:59:45Z" }),
        repo("o/f", "checking", { error: "HTTP 502" }),
      ],
      NOW,
    ),
    [
      "o/b: PRs as of 2 min ago (HTTP 502)",
      "o/c: never loaded (HTTP 401: Bad credentials)",
      "o/d: PRs as of 2 h ago",
      "o/e: PRs as of less than a minute ago",
    ],
  );
});

test("checkingLines says when each checking repository last listed, or that it never has", () => {
  assert.deepEqual(
    checkingLines(
      [
        repo("o/a", "checking", { checkedAt: "2026-12-07T11:57:30Z" }),
        repo("o/b", "checking", { error: "HTTP 502" }),
        repo("o/c", "available", { checkedAt: "2026-12-07T11:59:00Z" }),
        repo("o/d", "unavailable"),
      ],
      NOW,
    ),
    ["o/a: last listed 2 min ago", "o/b: never loaded"],
  );
});

test("the inbox is caught up only when every in-scope repository listed successfully and no rows remain", () => {
  const row = { prKey: "o/a/1" } as InboxRow;
  const inbox = (repos: RepoStatus[] | undefined, over = {}) => ({
    rows: [],
    repos,
    stale: false,
    scopedRepos: repos?.length ?? 2,
    ...over,
  });
  const available = repo("o/a", "available", { checkedAt: "2026-12-07T11:59:00Z" });
  assert.equal(inboxView(inbox([available, repo("o/b", "checking")], { rows: [row] })), "rows");
  assert.equal(inboxView(inbox([], { scopedRepos: 0 })), "first-run");
  assert.equal(inboxView(inbox([available, { ...available, repo: "o/b" }])), "caught-up");
  // Still checking, even a repository that listed before: not caught up yet.
  assert.equal(inboxView(inbox([available, repo("o/b", "checking", { checkedAt: available.checkedAt })])), "waiting");
  assert.equal(inboxView(inbox([repo("o/a", "unavailable"), repo("o/b", "checking")])), "waiting");
  // A successful empty listing beside one that failed.
  assert.equal(inboxView(inbox([available, repo("o/b", "unavailable", { error: "HTTP 502" })])), "unlisted");
  // A status for fewer repositories than are in scope can't prove the rest are empty.
  assert.equal(inboxView(inbox([available], { scopedRepos: 2 })), "unlisted");
  // A server without per-repository status.
  assert.equal(inboxView(inbox(undefined)), "caught-up");
  assert.equal(inboxView(inbox(undefined, { stale: true })), "unlisted");
});
