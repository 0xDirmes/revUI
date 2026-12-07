import type { RepoStatus } from "./api.ts";

// What the inbox says about repositories whose GitHub listing is still checking
// or last failed. Their known rows show either way.

// "Checking GitHub for o/a, o/b…", naming up to three repositories.
export function checkingNotice(repos: RepoStatus[]): string | null {
  const names = repos.filter((r) => r.state === "checking").map((r) => r.repo);
  if (names.length === 0) return null;
  const which = names.length <= 3 ? names.join(", ") : `${names.length} repositories`;
  return `Checking GitHub for ${which}…`;
}

// One line per unavailable repository: how old its rows are, and why it failed.
export function unavailableLines(repos: RepoStatus[], now: number): string[] {
  return repos
    .filter((r) => r.state === "unavailable")
    .map((r) => {
      const rows = r.checkedAt ? `PRs as of ${ago(r.checkedAt, now)}` : "no PRs loaded yet";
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
