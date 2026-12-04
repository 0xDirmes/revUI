import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { getInbox, type Inbox as InboxData, type InboxRow } from "./lib/api";
import { reviewState, type ReviewState } from "./lib/inboxStatus";
import { PrChangeStats } from "./components/PrChangeStats";
import { groupInbox } from "./lib/inboxStacks";
import { DEFAULT_FILTERS, filterRows, sortGroups, type InboxFilters, type InboxSort } from "./lib/inboxFilters";
import { Logo } from "./components/Logo";
import { ThemeToggle } from "./components/ThemeToggle";
import { Octicon } from "./components/Octicon";
import { PrStateIcon } from "./components/PrStateIcon";

// Row click navigates by URL, so a full reload swaps in the single-PR view. Same
// URL-driven model the app already uses (?pr=), no client router needed.
const prHref = (prKey: string) => `?pr=${encodeURIComponent(prKey)}`;
const openPr = (prKey: string) => {
  window.location.search = prHref(prKey);
};
const SUBTITLE = "Open PRs assigned to you, plus PRs on repos you own. Rows needing action first.";

export function Inbox() {
  const [data, setData] = useState<InboxData | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<InboxFilters>(DEFAULT_FILTERS);

  function toggleStack(prKey: string) {
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(prKey)) next.delete(prKey);
      else next.add(prKey);
      return next;
    });
  }

  const refresh = useCallback(() => {
    getInbox().then(
      (d) => {
        setData(d);
        setError(null);
      },
      (e: Error) => setError(e.message),
    );
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("page-scroll");
    return () => document.documentElement.classList.remove("page-scroll");
  }, []);

  // Poll on mount, on tab focus, and every 30s while visible. The server TTL-caches
  // the GitHub half, so a naive interval can't hammer gh.
  useEffect(() => {
    refresh();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    const t = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 30_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(t);
    };
  }, [refresh]);

  if (!data && error) {
    return (
      <Centered>
        <div className="max-w-md">
          <div className="mb-1 font-medium text-red-400">Couldn't load the inbox</div>
          <div className="text-body text-fg-muted">{error}</div>
        </div>
      </Centered>
    );
  }
  if (!data) return <Centered>Loading inbox…</Centered>;

  // Empty: nothing in scope is first-run (no producer has written, nothing
  // configured); repos in scope but no rows means every assigned PR is closed or
  // handled, so you're caught up.
  if (data.rows.length === 0 && !data.stale) {
    return data.scopedRepos === 0 ? <FirstRun /> : <Centered>All caught up. No open PRs need you right now.</Centered>;
  }

  // Finished reviews sink below the Done divider (needs-action order only).
  const allGroups = groupInbox(data.rows);
  const groups = sortGroups(groupInbox(filterRows(data.rows, filters)), filters.sort, filters.desc);
  const firstSettled = filters.sort === "attention" ? groups.findIndex((group) => group.settled) : -1;
  const authors = [...new Set(data.rows.map((r) => r.author))].sort();
  const rows = groups.flatMap((group, groupIndex) =>
    group.rows
      .filter((_, index) => index === 0 || expanded.has(group.rows[0].prKey))
      .map((r, index) => ({
        r,
        group,
        child: index > 0,
        divider: index === 0 && groupIndex === firstSettled && firstSettled > 0,
      })),
  );

  const banner = (data.stale || data.error) && (
    <div className="mb-4 rounded-md border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-small text-amber-300">
      {data.stale ? "GitHub is unreachable, showing the last known state. " : ""}
      {data.error}
    </div>
  );

  const active = allGroups.filter((g) => !g.settled).reduce((n, g) => n + g.rows.length, 0);
  // Count every visible row, including collapsed stack members, so the header
  // agrees with the filters and not with what is expanded.
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);
  const filtered = shown !== data.rows.length;
  return (
    <div className="flex min-h-screen flex-col">
      <InboxTopBar active={active} total={data.rows.length} />
      <div className="mx-auto w-full max-w-6xl px-6 py-6">
        <div className="mb-4 text-body text-fg-muted">{SUBTITLE}</div>
        {banner}
        <FilterBar filters={filters} authors={authors} onChange={setFilters} />
        <div className="overflow-hidden rounded-md border border-border-default">
          <div className="flex items-center gap-3 border-b border-border-default bg-canvas-subtle px-4 py-3 text-body">
            <span className="inline-flex items-center gap-2 font-semibold text-fg-emphasis">
              <Octicon name="git-pull-request" className="h-4 w-4" />
              {filtered ? `${shown} of ${data.rows.length} open` : `${data.rows.length} open`}
            </span>
            {!filtered && active < data.rows.length && (
              <span className="text-fg-muted">{data.rows.length - active} done</span>
            )}
            <SortHeader label="#" sort="number" filters={filters} onChange={setFilters} className="ml-2" />
            {filters.sort !== "attention" && (
              <button
                className="text-small text-blue-400 hover:underline"
                onClick={() => setFilters({ ...filters, sort: "attention", desc: true })}
              >
                Reset to needs-action order
              </button>
            )}
            <span className="ml-auto flex shrink-0 items-center text-small text-fg-muted">
              <SortHeader
                label="Lines"
                sort="lines"
                filters={filters}
                onChange={setFilters}
                className={`${COL_LINES} justify-end`}
              />
              <SortHeader
                label="Findings"
                sort="findings"
                filters={filters}
                onChange={setFilters}
                className={`${COL_NARROW} justify-end`}
              />
              <SortHeader
                label="Opened"
                sort="created"
                filters={filters}
                onChange={setFilters}
                className={`${COL_NARROW} justify-end`}
              />
              <SortHeader
                label="Updated"
                sort="updated"
                filters={filters}
                onChange={setFilters}
                className={`${COL_NARROW} justify-end`}
              />
              <span className="ml-4 w-56">Decisions</span>
            </span>
          </div>
          {rows.length === 0 && (
            <div className="px-4 py-8 text-center text-body text-fg-muted">No PRs match these filters.</div>
          )}
          {rows.map(({ r, group, child, divider }) => (
            <Fragment key={r.prKey}>
              {divider && (
                <div className="border-b border-border-default bg-canvas-subtle px-4 py-2 text-small font-semibold text-fg-muted">
                  Done
                </div>
              )}
              <ListRow
                r={r}
                child={child}
                settled={group.settled}
                stack={
                  !child && group.rows.length > 1
                    ? {
                        size: group.rows.length,
                        attention: group.attention,
                        open: expanded.has(r.prKey),
                        toggle: () => toggleStack(r.prKey),
                      }
                    : null
                }
              />
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

function InboxTopBar({ active, total }: { active: number; total: number }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border-default bg-canvas px-4 text-body">
      <span className="flex items-center gap-2 text-fg-default">
        <Logo className="h-7 w-7" />
        <span className="text-body font-semibold">revUI</span>
      </span>
      <span className="text-fg-disabled">/</span>
      <span className="inline-flex items-center gap-1.5 font-medium text-fg-emphasis">
        <Octicon name="git-pull-request" className="h-4 w-4 text-fg-muted" />
        Inbox
      </span>
      <span className="ml-auto whitespace-nowrap text-small text-fg-muted">
        {total} open{active < total ? ` · ${total - active} done` : ""}
      </span>
      <ThemeToggle />
    </header>
  );
}

function ListRow({
  r,
  child,
  settled,
  stack,
}: {
  r: InboxRow;
  child: boolean;
  settled: boolean;
  stack: { size: number; attention: number; open: boolean; toggle: () => void } | null;
}) {
  return (
    <div
      onClick={() => openPr(r.prKey)}
      className={`flex cursor-pointer items-start gap-2 border-b border-border-default px-4 py-3 last:border-b-0 hover:bg-canvas-subtle ${settled ? "opacity-45" : ""}`}
      style={{ paddingLeft: child ? 40 : undefined }}
    >
      <span className="flex w-4 shrink-0 justify-center pt-0.5">
        {stack && (
          <button
            aria-label={`${stack.open ? "Collapse" : "Expand"} stack ${r.number}`}
            aria-expanded={stack.open}
            className="rounded text-fg-muted hover:bg-canvas-hover hover:text-fg-default"
            onClick={(e) => {
              e.stopPropagation();
              stack.toggle();
            }}
          >
            <Octicon name={stack.open ? "chevron-down" : "chevron-right"} className="h-4 w-4" />
          </button>
        )}
      </span>
      <span className="shrink-0 pt-0.5">
        <PrStateIcon prKey={r.prKey} />
      </span>
      <div className="min-w-0 flex-1">
        {/* The title owns the first line and may wrap once. The repo sits with the
            PR number below, so the sort columns do not eat the title. */}
        <a
          href={prHref(r.prKey)}
          onClick={(e) => e.stopPropagation()}
          className="line-clamp-2 text-body font-semibold leading-snug text-fg-emphasis hover:text-blue-400"
        >
          {r.title}
        </a>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-fg-subtle">
          <a
            href={prHref(r.prKey)}
            onClick={(e) => e.stopPropagation()}
            className="whitespace-nowrap text-fg-muted hover:text-blue-400"
          >
            {r.owner}/{r.repo}
          </a>
          <span className="whitespace-nowrap">
            #{r.number} by @{r.author}
          </span>
          {r.requested && (
            <span className="whitespace-nowrap rounded-full border border-attention/40 bg-attention/12 px-2 text-meta leading-[18px] text-attention">
              Review requested
            </span>
          )}
          <a
            href={r.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 hover:text-fg-secondary"
          >
            <Octicon name="link-external" className="h-3 w-3" />
            GitHub
          </a>
          <PrChangeStats prKey={r.prKey} />
          {stack && (
            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-accent/40 bg-accent/12 px-2 text-meta leading-[18px] text-accent">
              {stack.size} in stack · {stack.attention} need attention
            </span>
          )}
        </div>
      </div>
      <div
        className={`${COL_LINES} shrink-0 self-center text-right font-mono text-meta tabular-nums whitespace-nowrap`}
      >
        <span className="text-green-400">+{(r.additions ?? 0).toLocaleString()}</span>{" "}
        <span className="text-red-400">−{(r.deletions ?? 0).toLocaleString()}</span>
      </div>
      <div className={`${COL_NARROW} shrink-0 self-center text-right text-meta tabular-nums text-fg-default`}>
        {r.reviewed ? r.findings : "–"}
      </div>
      <div className={`${COL_NARROW} shrink-0 self-center text-right text-meta whitespace-nowrap text-fg-muted`}>
        {shortDate(r.createdAt)}
      </div>
      <div className={`${COL_NARROW} shrink-0 self-center text-right text-meta whitespace-nowrap text-fg-muted`}>
        {shortDate(r.updatedAt)}
      </div>
      <div className="ml-4 w-56 shrink-0 self-center">
        <Decisions r={r} />
      </div>
    </div>
  );
}

const COL_LINES = "w-28";
const COL_NARROW = "w-20";
const shortDate = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "–";
const CONTROL = "rounded-md border border-border-default bg-canvas px-2 py-1 text-body text-fg-default";

function FilterBar({
  filters,
  authors,
  onChange,
}: {
  filters: InboxFilters;
  authors: string[];
  onChange: (f: InboxFilters) => void;
}) {
  const set = (patch: Partial<InboxFilters>) => onChange({ ...filters, ...patch });
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <input
        type="search"
        aria-label="Search PRs"
        placeholder="Search title, repo, #, author, branch"
        value={filters.text}
        onChange={(e) => set({ text: e.target.value })}
        className={`${CONTROL} min-w-0 flex-1 placeholder:text-fg-subtle`}
      />
      <select
        aria-label="Author"
        value={filters.author}
        onChange={(e) => set({ author: e.target.value })}
        className={CONTROL}
      >
        <option value="">All authors</option>
        {authors.map((a) => (
          <option key={a} value={a}>
            @{a}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-body text-fg-muted">
        <input type="checkbox" checked={filters.hideSettled} onChange={(e) => set({ hideSettled: e.target.checked })} />
        Hide done
      </label>
    </div>
  );
}

// Click a header to sort by it (largest/newest first), again to flip, a third time
// to return to the needs-action order.
function SortHeader({
  label,
  sort,
  filters,
  onChange,
  className = "",
}: {
  label: string;
  sort: InboxSort;
  filters: InboxFilters;
  onChange: (f: InboxFilters) => void;
  className?: string;
}) {
  const active = filters.sort === sort;
  const next = !active
    ? { sort, desc: true }
    : filters.desc
      ? { sort, desc: false }
      : { sort: "attention" as const, desc: true };
  return (
    <button
      aria-label={`Sort by ${label === "#" ? "PR number" : label.toLowerCase()}`}
      aria-pressed={active}
      className={`inline-flex items-center text-small hover:text-fg-default ${active ? "text-fg-emphasis" : "text-fg-muted"} ${className}`}
      onClick={() => onChange({ ...filters, ...next })}
    >
      {/* Fixed arrow slot and no weight change, so the label never shifts. */}
      <span aria-hidden className="inline-block w-3 text-center">
        {active ? (filters.desc ? "↓" : "↑") : ""}
      </span>
      {label}
    </button>
  );
}

function Decisions({ r }: { r: InboxRow }) {
  const { state, stale } = reviewState(r);

  if (state === "unreviewed") return <span className="text-fg-subtle">not reviewed</span>;

  const decided = r.accepted + r.omitted;
  const allAccepted = state === "done" && r.omitted === 0;
  let label: string;
  if (state === "unread") label = "unread";
  else if (state === "clean") label = "nothing flagged";
  else if (allAccepted) label = "all accepted";
  else if (state === "done") label = `${r.accepted} accepted · ${r.omitted} omitted`;
  else label = `${Math.max(0, r.findings - decided)} pending`;

  return (
    <div className="flex items-center gap-2.5">
      <StatusRing r={r} state={state} />
      <div className="flex flex-col leading-tight">
        <span
          className={`text-small ${state === "unread" ? "font-medium text-blue-300" : state === "triaging" ? "text-fg-secondary" : "text-fg-muted"}`}
        >
          {label}
        </span>
        {stale && (
          <span className="text-small text-amber-300">
            {r.commitsSinceReview} new commit{r.commitsSinceReview === 1 ? "" : "s"} since review
          </span>
        )}
      </div>
    </div>
  );
}

// Two segments over a faint track: green = accepted, gray = omitted, remaining gap
// = pending. Fully decided is a full ring whatever the split. Untouched is a dashed
// empty ring.
function StatusRing({ r, state }: { r: InboxRow; state: ReviewState }) {
  // Keep two-digit fractions ("16/20") inside the 40px ring.
  const S = 40;
  const R = 16;
  const C = 2 * Math.PI * R;
  const clean = state === "clean";
  const aLen = clean ? C : r.findings ? (r.accepted / r.findings) * C : 0;
  const oLen = clean ? 0 : r.findings ? (r.omitted / r.findings) * C : 0;
  const untouched = !clean && r.accepted + r.omitted === 0;
  const showCheck = clean || (state === "done" && r.omitted === 0);
  return (
    <div className="relative flex items-center justify-center">
      <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`} className="shrink-0 -rotate-90">
        <circle
          cx={S / 2}
          cy={S / 2}
          r={R}
          fill="none"
          className="stroke-contrast/10"
          strokeWidth="3"
          strokeDasharray={untouched ? "3 3" : undefined}
        />
        {aLen > 0 && (
          <circle
            cx={S / 2}
            cy={S / 2}
            r={R}
            fill="none"
            className="stroke-decision-accept"
            strokeWidth="3"
            strokeDasharray={`${aLen} ${C - aLen}`}
          />
        )}
        {oLen > 0 && (
          <circle
            cx={S / 2}
            cy={S / 2}
            r={R}
            fill="none"
            className="stroke-decision-omit"
            strokeWidth="3"
            strokeDasharray={`${oLen} ${C - oLen}`}
            strokeDashoffset={-aLen}
          />
        )}
      </svg>
      {showCheck ? (
        <span className="absolute text-green-300">
          <Octicon name="check" className="h-3.5 w-3.5" />
        </span>
      ) : (
        <span className="absolute font-medium tabular-nums text-fg-emphasis text-meta tracking-tight">
          {r.accepted}/{r.findings}
        </span>
      )}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-screen items-center justify-center px-6 text-center text-fg-secondary">{children}</div>;
}

// First run: nothing in scope. Same guidance as the single-review empty state.
function FirstRun() {
  return (
    <Centered>
      <div className="max-w-md space-y-3">
        <div className="text-title font-semibold text-fg-emphasis">No reviews yet</div>
        <p className="text-body leading-relaxed text-fg-muted">
          PRs appear here once your producer skill writes findings, or once you're assigned an open PR on a repo revUI
          knows about.
        </p>
        <p className="text-body leading-relaxed text-fg-muted">
          See <span className="font-mono text-fg-secondary">SETUP.md</span> to wrap your reviewer.
        </p>
      </div>
    </Centered>
  );
}
