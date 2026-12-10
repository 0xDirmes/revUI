import type { Inbox, RepoStatus } from "./api.ts";

// What the inbox says about repositories whose GitHub listing is still checking
// or last failed, and when it may call itself caught up. Known rows show either way.

// What the inbox page shows for an answer.
// rows: the list. first-run: nothing in scope. caught-up: every in-scope repository
// answered its current check and listed no PR. waiting: no rows yet, and some
// repository is still checking. unlisted: no rows, nothing checking, and some
// repository couldn't be listed, so the inbox can't say there is nothing left.
export type InboxView = "rows" | "first-run" | "caught-up" | "waiting" | "unlisted";

export function inboxView({ rows, repos, stale, scopedRepos }: Inbox): InboxView {
  if (rows.length > 0) return "rows";
  if (scopedRepos === 0) return "first-run";
  // A server without per-repository status reports only whether a listing failed.
  if (!repos) return stale ? "unlisted" : "caught-up";
  if (repos.length >= scopedRepos && repos.every((r) => r.state === "available")) return "caught-up";
  return repos.some((r) => r.state === "checking") ? "waiting" : "unlisted";
}

// "Checking GitHub for o/a, o/b…", naming up to three repositories.
export function checkingNotice(repos: RepoStatus[]): string | null {
  const names = repos.filter((r) => r.state === "checking").map((r) => r.repo);
  if (names.length === 0) return null;
  const which = names.length <= 3 ? names.join(", ") : `${names.length} repositories`;
  return `Checking GitHub for ${which}…`;
}

// One line per checking repository: when it last listed successfully, if ever.
export function checkingLines(repos: RepoStatus[], now: number): string[] {
  return repos
    .filter((r) => r.state === "checking")
    .map((r) => `${r.repo}: ${r.checkedAt ? `last listed ${ago(r.checkedAt, now)}` : "never loaded"}`);
}

// One line per unavailable repository: how old its rows are, and why it failed.
export function unavailableLines(repos: RepoStatus[], now: number): string[] {
  return repos
    .filter((r) => r.state === "unavailable")
    .map((r) => {
      const rows = r.checkedAt ? `PRs as of ${ago(r.checkedAt, now)}` : "never loaded";
      return `${r.repo}: ${rows}${r.error ? ` (${r.error})` : ""}`;
    });
}

function ago(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "less than a minute ago";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ago`;
}
