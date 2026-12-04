import { gh } from "./gh";
import { summarizeChanges, type ChangedFile, type PrChangeStats, type PrState } from "../src/lib/changeStats";

const cache = new Map<string, { expires: number; value: Promise<PrChangeStats> }>();
const TTL_MS = 45_000;

// Coalesce concurrent requests and refresh on a short TTL (base changes matter too).
export function getPrChangeStats(prKey: string): Promise<PrChangeStats> {
  const now = Date.now();
  const hit = cache.get(prKey);
  if (hit && hit.expires > now) return hit.value;
  for (const [key, entry] of cache) if (entry.expires <= now) cache.delete(key);
  const [owner, repo, number] = prKey.split("/");
  const value = Promise.all([
    gh([
      "api",
      `repos/${owner}/${repo}/pulls/${number}/files?per_page=100`,
      "--paginate",
      "--jq",
      ".[] | {filename, additions, deletions} | @json",
    ]),
    gh([
      "api",
      `repos/${owner}/${repo}/pulls/${number}`,
      "--jq",
      `if .merged then "merged" elif .state == "closed" then "closed" elif .draft then "draft" else "open" end`,
    ]),
  ]).then(([raw, state]) => {
    const files: ChangedFile[] = raw.trim()
      ? raw
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
    // GitHub's files endpoint stops at 3,000; never present that as a full total.
    return { counts: summarizeChanges(files), partial: files.length >= 3000, state: state.trim() as PrState };
  });
  cache.set(prKey, { expires: now + TTL_MS, value });
  void value.catch(() => {
    if (cache.get(prKey)?.value === value) cache.delete(prKey);
  });
  return value;
}
