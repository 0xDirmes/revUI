// The home inbox enumerates open PRs from configured/reviewed repositories and
// overlays saved review decisions. Each repository's GitHub listing refreshes on
// its own, and a read never waits for GitHub: it returns every repository's last
// successful listing, starts the refreshes that are due and reports which are
// still checking. Local state (runs, decisions, unread) is read fresh every time.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { REVUI_DIR, dirOf, isPending } from "./store";
import { gh as runGh, ghErrorDetail } from "./gh";
import { readConfig } from "./config";
import type { StackIdentity } from "../src/lib/inboxStacks";
import { isMine, isRequested, type Person } from "../src/lib/isMine";

// How long a repository's last listing attempt, success or failure, stays current
// before a read refreshes it. GitHub enumeration is stale-tolerant; local state is not.
// REVUI_INBOX_TTL_MS shortens it for browser tests and the timing command, which
// make a refresh due on purpose.
const TTL_MS = /^\d+$/.test(process.env.REVUI_INBOX_TTL_MS ?? "") ? Number(process.env.REVUI_INBOX_TTL_MS) : 45_000;
// The longest a read that asks to wait (since=version) holds its connection for the
// next completion. Short, so a hung gh can't pin a browser's few connections.
const WAIT_MS = 5_000;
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

// checking: its listing or one of its commit comparisons is outstanding.
// available: its last listing succeeded. unavailable: its last listing failed.
// checkedAt is when its rows were last listed successfully, null before any success,
// so an unavailable repository with rows is showing them as of that time.
// error is the last listing's failure, kept while a retry is checking.
export type RepoStatus = {
  repo: string;
  state: "checking" | "available" | "unavailable";
  checkedAt: string | null;
  error?: string;
};

// scopedRepos: how many repos are in scope (config + reviewed tree), computed
// without gh. Lets the client tell first-run (nothing in scope) from caught-up
// (repos known, no open PR needs me) even when the GitHub enumeration is down.
// version counts GitHub completions. A read with since=version waits briefly for
// the next one while anything is checking, so the browser sees each as it lands.
// stale: some repository's last listing failed, so its rows are from its last success.
export type InboxResponse = {
  rows: InboxRow[];
  repos: RepoStatus[];
  version: number;
  stale: boolean;
  error?: string;
  scopedRepos: number;
};

type Gh = (args: string[]) => Promise<string>;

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

async function listPrs(
  gh: Gh,
  repo: string,
  owned: boolean,
  login: string | null,
  reviewed: Set<number>,
): Promise<PrMeta[]> {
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

// One repository's GitHub listing, kept for the server's lifetime. A repository has
// at most one listing in flight, and every read shares it, so results apply in the
// order their requests started and an older listing can never replace a newer one.
type Listing = {
  prs: PrMeta[] | null; // the last successful eligible listing; null before the first success
  checkedAt: number | null; // when prs was listed
  settledAt: number | null; // when the last attempt finished, success or failure
  error?: string; // set while the last attempt is a failure
  refreshing: boolean;
};

export type InboxOptions = { gh?: Gh; now?: () => number; ttlMs?: number; waitMs?: number };

// The inbox and its GitHub state. The server holds one; tests make their own
// with a gh they control and a clock they move.
export function createInbox({ gh = runGh, now = Date.now, ttlMs = TTL_MS, waitMs = WAIT_MS }: InboxOptions = {}) {
  const listings = new Map<string, Listing>();
  // Commits on head not in base (GitHub compare's ahead_by) = commits since the
  // review. Kept by base...head, which is immutable.
  const ahead = new Map<string, number>();
  const compareFailedAt = new Map<string, number>();
  const comparing = new Map<string, string>(); // base...head key -> its repository, while in flight
  const lastAhead = new Map<string, { base: string; ahead: number }>(); // per prKey

  let version = 0;
  let waiters: Array<() => void> = [];
  function completed() {
    version++;
    const wake = waiters;
    waiters = [];
    for (const w of wake) w();
  }
  function nextCompletion(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        waiters = waiters.filter((w) => w !== done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      waiters.push(done);
    });
  }

  // My GitHub login decides repo ownership (owner segment === login) and the
  // authored/assigned match in non-owned repos. Cached on first success only, so a
  // transient failure doesn't disable ownership until restart. Absent a login,
  // non-owned repos degrade to locally-reviewed PRs only (a documented degraded mode).
  let loginCache: string | null = null;
  let loginInFlight: Promise<string | null> | null = null;
  function login(): Promise<string | null> {
    if (loginCache) return Promise.resolve(loginCache);
    loginInFlight ??= gh(["api", "user", "--jq", ".login"])
      .then(
        (out) => {
          const l = out.trim();
          if (l) loginCache = l;
          return l || null;
        },
        () => null,
      )
      .finally(() => {
        loginInFlight = null;
      });
    return loginInFlight;
  }

  // A success replaces the repository's rows, even with an empty list. A failure
  // keeps its last successful rows and their time.
  function refresh(repo: string, listing: Listing, reviewed: Set<number>) {
    listing.refreshing = true;
    login()
      .then((me) => listPrs(gh, repo, me != null && repo.split("/")[0] === me, me, reviewed))
      .then(
        (prs) => {
          listing.prs = prs;
          listing.checkedAt = now();
          listing.error = undefined;
        },
        (e) => {
          listing.error = ghErrorDetail(e);
        },
      )
      .finally(() => {
        listing.settledAt = now();
        listing.refreshing = false;
        completed();
      });
  }

  function refreshDue(scope: Scope) {
    for (const repo of scope.repos) {
      let listing = listings.get(repo);
      if (!listing) listings.set(repo, (listing = { prs: null, checkedAt: null, settledAt: null, refreshing: false }));
      if (listing.refreshing) continue;
      if (listing.settledAt === null || now() - listing.settledAt >= ttlMs)
        refresh(repo, listing, scope.reviewed.get(repo) ?? new Set());
    }
  }

  // Never awaited by a read. An unknown pair starts a comparison and meanwhile reads
  // as the count last known for the same review (the head moved again), else 0. A
  // failed comparison reads as 0 and is retried after the TTL, not on every read.
  function commitsSince(m: PrMeta, base: string): number {
    const repo = `${m.owner}/${m.repo}`;
    const key = `${repo}/${base}...${m.headSha}`;
    const known = ahead.get(key);
    if (known !== undefined) {
      lastAhead.set(m.prKey, { base, ahead: known });
      return known;
    }
    const failedAt = compareFailedAt.get(key);
    if (failedAt !== undefined && now() - failedAt < ttlMs) return 0;
    if (!comparing.has(key)) {
      comparing.set(key, repo);
      gh(["api", `repos/${repo}/compare/${base}...${m.headSha}`, "--jq", ".ahead_by"])
        .then(
          (out) => {
            const n = Number(out.trim());
            ahead.set(key, Number.isFinite(n) ? n : 0);
            compareFailedAt.delete(key);
          },
          () => compareFailedAt.set(key, now()),
        )
        .finally(() => {
          comparing.delete(key);
          completed();
        });
    }
    const last = lastAhead.get(m.prKey);
    return last?.base === base ? last.ahead : 0;
  }

  async function snapshot(scope: Scope): Promise<InboxResponse> {
    const at = version;
    const prs = scope.repos.flatMap((repo) => listings.get(repo)?.prs ?? []);
    const rows = await Promise.all(
      prs.map(async (m) => {
        const { reviewedSha, ...local } = await overlay(m.prKey);
        const commitsSinceReview =
          reviewedSha && m.headSha && reviewedSha !== m.headSha ? commitsSince(m, reviewedSha) : 0;
        return { ...m, ...local, commitsSinceReview };
      }),
    );
    // Most-recently-updated PR first; the client groups by review progress.
    rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    const busy = new Set(comparing.values());
    const repos = scope.repos.map((repo): RepoStatus => {
      const l = listings.get(repo)!;
      const state = l.refreshing || busy.has(repo) ? "checking" : l.error ? "unavailable" : "available";
      const checkedAt = l.checkedAt === null ? null : new Date(l.checkedAt).toISOString();
      return { repo, state, checkedAt, ...(l.error ? { error: l.error } : {}) };
    });
    const failed = repos.filter((r) => r.error).map((r) => r.repo);
    return {
      rows,
      repos,
      version: at,
      stale: failed.length > 0,
      error: failed.length ? `${failed.length} repo(s) unreachable: ${failed.join(", ")}` : undefined,
      scopedRepos: scope.repos.length,
    };
  }

  // Rows and statuses from one moment: rebuild when a completion lands mid-build, so a
  // response never pairs a newer status with older rows under an older version.
  async function settledSnapshot(scope: Scope): Promise<InboxResponse> {
    let snap = await snapshot(scope);
    for (let tries = 0; snap.version !== version && tries < 2; tries++) snap = await snapshot(scope);
    return snap;
  }

  // Returns the known rows at once. With since equal to the current version and work
  // outstanding, waits up to waitMs for the next completion first.
  async function read({ since }: { since?: number } = {}): Promise<InboxResponse> {
    const scope = await scopeRepos(); // gh-independent, so scopedRepos is always accurate
    refreshDue(scope);
    const snap = await settledSnapshot(scope);
    if (since !== snap.version || !snap.repos.some((r) => r.state === "checking")) return snap;
    await nextCompletion(waitMs);
    return settledSnapshot(scope);
  }

  return { read, login };
}

const inbox = createInbox();
export const buildInbox = (opts?: { since?: number }) => inbox.read(opts);
export const getLogin = () => inbox.login();
