// Every posted review comment ends with a hidden HTML comment naming the finding
// and review run it came from. GitHub does not render it, but its API returns it,
// so an agent holding only the GitHub comment can find the full finding, its
// verification and the run's write-ups (scripts/finding.ts).

export type FindingRef = { findingId: string; runId?: string };

const MARKER = /<!-- revui finding=([^\s>]+)(?: run=([^\s>]+))? -->/g;

// Encoded so an id can never close the HTML comment early or break the pattern.
export function findingMarker(findingId: string, runId?: string): string {
  const run = runId ? ` run=${encodeURIComponent(runId)}` : "";
  return `<!-- revui finding=${encodeURIComponent(findingId)}${run} -->`;
}

// The last marker wins: revUI appends its own after any text the reviewer wrote.
export function parseFindingMarker(body: string): FindingRef | null {
  const last = [...body.matchAll(MARKER)].at(-1);
  if (!last) return null;
  try {
    const findingId = decodeURIComponent(last[1]);
    return last[2] ? { findingId, runId: decodeURIComponent(last[2]) } : { findingId };
  } catch {
    return null; // malformed percent-encoding: not a marker revUI wrote
  }
}
