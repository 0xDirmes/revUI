import { test } from "node:test";
import assert from "node:assert/strict";
import { checkingNotice, unavailableLines } from "./repoStatus.ts";
import type { RepoStatus } from "./api";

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
      "o/c: no PRs loaded yet (HTTP 401: Bad credentials)",
      "o/d: PRs as of 2 h ago",
      "o/e: PRs as of less than a minute ago",
    ],
  );
});
