// The home inbox enumerates open PRs from configured/reviewed repositories and
// overlays saved review decisions. GitHub reads are TTL-cached; local state is fresh.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { REVUI_DIR, dirOf, isPending } from "./store";
import { gh, ghErrorDetail } from "./gh";
import { readConfig } from "./config";
import type { StackIdentity } from "../src/lib/inboxStacks";
import { isMine, isRequested, type Person } from "../src/lib/isMine";

const TTL_MS = 45_000; // GitHub enumeration is stale-tolerant; local state is not, so only this is cached
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

type PrMeta = StackIdentity & {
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
  author: string; // the PR opener's login (distinct from the repo owner in prKey)
  headSha: string; // current head, to diff against the last-reviewed sha
  requested: boolean; // my review is requested on GitHub
};

export type InboxRow = PrMeta & {
  reviewed: boolean;
  pending: boolean; // review ready but not yet opened (unread since produced)
  commitsSinceReview: number; // new commits on the head since the reviewed sha (0 if none / never reviewed)
  findings: number;
  accepted: number; // accept + modify verdicts
  omitted: number; // omit verdicts. accepted + omitted === findings means fully decided
};

// scopedRepos: how many repos are in scope (config + reviewed tree), computed
// without gh. Lets the client tell first-run (nothing in scope) from caught-up
// (repos known, no open PR needs me) even when the GitHub enumeration is down.
export type InboxResponse = { rows: InboxRow[]; stale: boolean; error?: string; scopedRepos: number };

// My GitHub login decides repo ownership (owner segment === login) and the
// authored/assigned match in non-owned repos. Cached on first success only, so a
// transient failure doesn't disable ownership until restart. Absent a login,
// non-owned repos degrade to locally-reviewed PRs only (a documented degraded mode).
let loginCache: string | null = null;
export async function getLogin(): Promise<string | null> {
  if (loginCache) return loginCache;
  try {
    const l = (await gh(["api", "user", "--jq", ".login"])).trim();
    if (l) loginCache = l;
    return l || null;
  } catch {
    return null;
  }
}

// In-scope repos: the union of config.json's repository keys and the
// owner/repo dirs under ~/.revui (reviewed PRs). The two exist for different
// features, so neither alone is the right scope. The per-repo Set carries the PR
// numbers with a local review, so non-owned repos can keep reviewed PRs in the
// inbox even when GitHub doesn't tie me to them.
type Scope = { repos: string[]; reviewed: Map<string, Set<number>> };
async function scopeRepos(): Promise<Scope> {
  const set = new Set<string>();
  const reviewed = new Map<string, Set<number>>();
  const cfg = await readConfig();
  if (cfg.state === "ok") for (const k of Object.keys(cfg.config.repos)) set.add(k);
  // ~/.revui also holds non-review entries (config.json, queue/daemon files), so a
  // tree repo counts only when owner/repo/<number>/ exists. That numeric PR dir is
  // the marker of a real review, and it keeps junk dirs out of the gh fan-out.
  const dirs = (p: string) => readdir(p, { withFileTypes: true }).catch(() => []);
  for (const owner of await dirs(REVUI_DIR)) {
    if (!owner.isDirectory()) continue;
    for (const repo of await dirs(join(REVUI_DIR, owner.name))) {
      if (!repo.isDirectory()) continue;
      const nums = await dirs(join(REVUI_DIR, owner.name, repo.name));
      const reviewedNums = nums.filter((n) => n.isDirectory() && /^\d+$/.test(n.name)).map((n) => Number(n.name));
      if (reviewedNums.length) {
        set.add(`${owner.name}/${repo.name}`);
        reviewed.set(`${owner.name}/${repo.name}`, new Set(reviewedNums));
      }
    }
  }
  const repos = [...set].filter((r) => REPO.test(r) && !r.split("/").some((s) => s === "." || s === ".."));
  return { repos, reviewed };
}

async function listPrs(repo: string, owned: boolean, login: string | null, reviewed: Set<number>): Promise<PrMeta[]> {
  const [owner, name] = repo.split("/");
  // gh lists newest first, so a low limit silently drops older open PRs in busy repos.
  const args = [
    "pr",
    "list",
    "--repo",
    repo,
    "--state",
    "open",
    "--limit",
    "1000",
    "--json",
    "number,title,url,updatedAt,createdAt,additions,deletions,author,assignees,reviewRequests,headRefOid,baseRefName,headRefName,headRepository",
  ];
  const prs = JSON.parse(await gh(args)) as Array<{
    number: number;
    title: string;
    url: string;
    updatedAt: string;
    createdAt: string;
    additions: number;
    deletions: number;
    author?: Person;
    assignees?: Person[];
    reviewRequests?: Person[];
    headRefOid?: string;
    baseRefName?: string;
    headRefName?: string;
    headRepository?: { nameWithOwner?: string };
  }>;
  // Owned repos: every open PR (I self-review and never self-assign, so a mine-only
  // filter would empty the list). Others: only PRs isMine keeps. Filtered here
  // rather than via gh --search because search qualifiers can't OR, and the local
  // review tree is invisible to GitHub anyway.
  return prs
    .filter((p) => owned || isMine(p, login, reviewed))
    .map((p) => ({
      prKey: `${repo}/${p.number}`,
      owner,
      repo: name,
      number: p.number,
      title: p.title,
      url: p.url,
      updatedAt: p.updatedAt,
      createdAt: p.createdAt,
      additions: p.additions,
      deletions: p.deletions,
      author: p.author?.login ?? "unknown",
      headSha: p.headRefOid ?? "",
      baseRefName: p.baseRefName,
      headRefName: p.headRefName,
      headRepository: p.headRepository?.nameWithOwner,
      requested: isRequested(p, login),
    }));
}

// One gh fan-out across in-scope repos. Per-repo settle so one dead repo (deleted,
// renamed) doesn't blank the whole inbox. All-fail throws so the caller can serve
// the last good cache instead of an empty list.
async function enumerate(scope: Scope, login: string | null): Promise<{ meta: PrMeta[]; error?: string }> {
  const { repos, reviewed } = scope;
  const results = await Promise.allSettled(
    repos.map((repo) =>
      listPrs(repo, login != null && repo.split("/")[0] === login, login, reviewed.get(repo) ?? new Set()),
    ),
  );
  const meta: PrMeta[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => (r.status === "fulfilled" ? meta.push(...r.value) : failed.push(repos[i])));
  if (failed.length && meta.length === 0) throw new Error(`all ${failed.length} repo queries failed`);
  return { meta, error: failed.length ? `${failed.length} repo(s) unreachable: ${failed.join(", ")}` : undefined };
}

// Local decoration for one PR, read fresh (never cached). reviewed is "findings.json
// exists" regardless of whether it parses, so a malformed file still shows as reviewed.
//
// reviewedSha comes out of the findings doc rather than a separate ledger: the sha
// the review was produced against is already recorded in the run it belongs to,
// so it stays correct no matter who ran the review.
async function overlay(
  prKey: string,
): Promise<Omit<InboxRow, keyof PrMeta | "commitsSinceReview"> & { reviewedSha?: string }> {
  const dir = dirOf(prKey);
  let reviewed = false;
  let findings = 0;
  let accepted = 0;
  let omitted = 0;
  let reviewedSha: string | undefined;
  try {
    const raw = await readFile(join(dir, "findings.json"), "utf8");
    reviewed = true;
    const doc = JSON.parse(raw);
    findings = Array.isArray(doc?.findings) ? doc.findings.length : 0;
    if (typeof doc?.headSha === "string" && doc.headSha) reviewedSha = doc.headSha;
  } catch {
    /* no findings.json, or unparseable */
  }
  try {
    const v = JSON.parse(await readFile(join(dir, "verdicts.json"), "utf8"));
    const decisions = Object.values(v).map((x: any) => x?.decision);
    accepted = decisions.filter((d) => d === "accept" || d === "modify").length;
    omitted = decisions.filter((d) => d === "omit").length;
  } catch {
    /* none yet */
  }
  return { reviewed, reviewedSha, pending: await isPending(prKey, findings), findings, accepted, omitted };
}

// Commits on `head` not in `base` (GitHub compare's ahead_by) = commits since the
// review. Cached by base...head, which is immutable, so the 30s inbox polls don't
// re-hit compare for an unchanged pair. Best-effort: any failure reads as 0.
const aheadCache = new Map<string, number>();
async function commitsSince(owner: string, repo: string, base: string, head: string): Promise<number> {
  const key = `${owner}/${repo}/${base}...${head}`;
  const hit = aheadCache.get(key);
  if (hit !== undefined) return hit;
  try {
    const n = Number(
      (await gh(["api", `repos/${owner}/${repo}/compare/${base}...${head}`, "--jq", ".ahead_by"])).trim(),
    );
    const val = Number.isFinite(n) ? n : 0;
    aheadCache.set(key, val);
    return val;
  } catch {
    return 0;
  }
}

let cache: { at: number; meta: PrMeta[]; error?: string } | null = null;

export async function buildInbox(): Promise<InboxResponse> {
  const login = await getLogin();
  const scope = await scopeRepos(); // gh-independent, so scopedRepos is always accurate
  const scopedRepos = scope.repos.length;
  let stale = false;
  let error: string | undefined;
  let meta: PrMeta[];

  if (cache && Date.now() - cache.at < TTL_MS) {
    ({ meta, error } = cache);
  } else {
    try {
      const fresh = await enumerate(scope, login);
      cache = { at: Date.now(), meta: fresh.meta, error: fresh.error };
      ({ meta, error } = fresh);
    } catch (e) {
      // gh dead (offline, auth, rate-limit): serve the last good cache stale-flagged
      // rather than empty the inbox, which would read as "nothing needs you".
      if (!cache) return { rows: [], stale: true, error: `gh enumeration failed: ${ghErrorDetail(e)}`, scopedRepos };
      stale = true;
      meta = cache.meta;
      error = `gh enumeration failed, serving cache: ${ghErrorDetail(e)}`;
    }
  }

  const rows = await Promise.all(
    meta.map(async (m) => {
      const { reviewedSha, ...local } = await overlay(m.prKey);
      const commitsSinceReview =
        reviewedSha && m.headSha && reviewedSha !== m.headSha
          ? await commitsSince(m.owner, m.repo, reviewedSha, m.headSha)
          : 0;
      return { ...m, ...local, commitsSinceReview };
    }),
  );
  // Most-recently-updated PR first; the client groups by review progress.
  rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  return { rows, stale, error, scopedRepos };
}
