import type { StackIdentity } from "./inboxStacks";
import type { FindingsDoc, Verdict } from "../types";
import type { ReviewEvent } from "./postReview";
import type { PrChangeStats } from "./changeStats";
import { createLimiter, createSharedReads } from "./githubReads.ts";

// Single place the browser talks to the backend, so swapping the dev middleware
// for a standalone server later touches only this file.

// The reads the server answers only from GitHub (PR details, the draft review, the
// login) run two at a time per tab, so a stalled GitHub can't take every connection
// to the server. The inbox feed reads one at a time on its own. See githubReads.ts.
const githubRead = createLimiter(2);

// A prior submission, so the review reopens with its posted link. count is null
// on reviews posted before the count was recorded. url, count and at are the
// latest submit's; submits counts them, and decided lists the findings they
// decided (absent on runs posted before it was recorded).
export type PostedInfo = {
  comments?: Record<string, string>;
  event?: ReviewEvent;
  url: string | null;
  count: number | null;
  at: string | null;
  submits?: number;
  decided?: string[];
};
export type LoadResult = {
  prKey: string;
  doc: FindingsDoc;
  verdicts: Record<string, Verdict>;
  // An agent's proposed decisions on findings it left pending.
  proposed?: Record<string, Verdict>;
  posted: PostedInfo | null;
  commentPrefix: string;
  unreviewed?: boolean;
};
// The first-run state: an empty ~/.revui, distinct from a load failure.
export type EmptyResult = { empty: true; revuiDir?: string };

async function asError(res: Response): Promise<never> {
  const body = await res.json().catch(() => ({}));
  const base = body.error || `HTTP ${res.status} ${res.statusText}`;
  throw new Error(body.detail ? `${base}: ${body.detail}` : base);
}

export async function getFindings(pr?: string): Promise<LoadResult | EmptyResult> {
  const res = await fetch(`/api/findings${pr ? `?pr=${encodeURIComponent(pr)}` : ""}`);
  if (!res.ok) return asError(res);
  return res.json();
}

// --- Home inbox (cross-PR status) ---

export type InboxRow = StackIdentity & {
  prKey: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  updatedAt: string;
  createdAt: string;
  additions: number;
  deletions: number;
  author: string;
  requested: boolean; // my review is requested on GitHub
  reviewed: boolean;
  pending: boolean; // review ready but not yet opened (unread since produced)
  commitsSinceReview: number; // new commits on the head since the reviewed sha (0 if none / never reviewed)
  findings: number;
  accepted: number; // accept + modify verdicts
  omitted: number; // omit verdicts. accepted + omitted === findings means fully decided
};

// One in-scope repository's GitHub listing. checking: its listing or a commit
// comparison is outstanding. available: its last listing succeeded. unavailable:
// its last listing failed, and its rows, if any, are from checkedAt.
export type RepoStatus = {
  repo: string;
  state: "checking" | "available" | "unavailable";
  checkedAt: string | null;
  error?: string;
};

// The server answers with every repository's known rows without waiting for GitHub.
// stale = some repository's last listing failed. scopedRepos = in-scope repo count,
// so zero rows + zero scope reads as first-run, not caught-up. version counts GitHub
// completions; asking with since=version waits briefly for the next one.
export type Inbox = {
  rows: InboxRow[];
  repos?: RepoStatus[];
  version?: number;
  stale: boolean;
  error?: string;
  scopedRepos: number;
};

export async function getInbox(since?: number): Promise<Inbox> {
  const res = await fetch(since === undefined ? "/api/inbox" : `/api/inbox?since=${since}`);
  if (!res.ok) return asError(res);
  return res.json();
}

// keepalive lets the save outlive the page, for a flush as it unloads.
export async function saveVerdicts(
  prKey: string,
  runId: string,
  changes: Record<string, Verdict | null>,
  keepalive = false,
): Promise<void> {
  const res = await fetch("/api/verdict", {
    method: "POST",
    keepalive,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prKey, runId, changes }),
  });
  if (!res.ok) return asError(res);
}

// submits: how many times the run has been submitted, this one included.
export type SubmitResult = {
  event?: ReviewEvent;
  dryRun: boolean;
  posted: number;
  url: string | null;
  submits?: number;
  // The run was already submitted: the answer is the review it repeats, and none of this request's decisions posted.
  idempotent?: boolean;
};

// The user's in-progress review on GitHub. staleError is set when it can't be
// merged into (it's on another commit).
export type PendingReview = { comments: number; url: string; staleError: string | null };

// headChanged: the PR head moved past the reviewed commit. Blocks comments; approvals remain pinned to the reviewed commit.
// headSha: the PR's current head, null when GitHub couldn't be read. A later approval is pinned to it.
// prDraft: the PR itself is a draft. A warning, never a gate.
// ownPr: the signed-in user opened the PR, and GitHub refuses an author's approval.
export type PreSubmit = {
  pending: PendingReview | null;
  headChanged: boolean;
  headSha: string | null;
  prDraft: boolean;
  ownPr: boolean;
};

export async function getPendingReview(prKey: string): Promise<PreSubmit> {
  const res = await githubRead(() => fetch(`/api/pending-review?pr=${encodeURIComponent(prKey)}`));
  if (!res.ok) return asError(res);
  const body = await res.json();
  return {
    pending: body.pending,
    headChanged: body.headChanged === true,
    headSha: typeof body.headSha === "string" ? body.headSha : null,
    prDraft: body.prDraft === true,
    ownPr: body.ownPr === true,
  };
}

export async function submitReview(
  prKey: string,
  runId: string,
  verdicts: Record<string, Verdict>,
  dryRun: boolean,
  event: ReviewEvent = "COMMENT",
  mergePending = false,
  // Set for a later submit: the run's submits so far. It posts only the findings decided since.
  afterSubmits?: number,
  // Set for a later approval: the PR head it approves, which must still be current.
  approveHead?: string,
): Promise<SubmitResult> {
  const res = await fetch("/api/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      prKey,
      runId,
      expectedVerdicts: verdicts,
      dryRun,
      event,
      mergePending,
      afterSubmits,
      approveHead,
    }),
  });
  if (!res.ok) return asError(res);
  return res.json();
}
// Current PR diff and state, independent of locally produced review findings. One
// read per PR serves its state icon and line counts; the server caches for 45 s too.
export const getPrChangeStats = createSharedReads(
  (prKey) =>
    githubRead(async (): Promise<PrChangeStats> => {
      const res = await fetch(`/api/pr-change-stats?pr=${encodeURIComponent(prKey)}`);
      if (!res.ok) return asError(res);
      return res.json();
    }),
  { maxAgeMs: 30_000 },
);

export async function getMe(): Promise<{ login: string | null }> {
  const res = await githubRead(() => fetch("/api/me"));
  if (!res.ok) return { login: null };
  return res.json();
}
