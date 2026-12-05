import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { getInbox, type Inbox as InboxData, type InboxRow } from "./lib/api";
import { reviewState } from "./lib/inboxStatus";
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
      <div className={`${COL_NARROW} shrink-0 self-center text-right text-meta whitespace-nowrap text-fg-muted`}>
        {shortDate(r.updatedAt)}
      </div>
      <div className="ml-4 w-56 shrink-0 self-center">
        <Decisions r={r} />
      </div>
    </div>
  );
}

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
  const pending = r.findings - r.accepted - r.omitted;
  if (stale) {
    const commits = `${r.commitsSinceReview} new commit${r.commitsSinceReview === 1 ? "" : "s"}`;
    return (
      <div>
        <span className="inline-flex items-center gap-1.5 text-small font-semibold text-attention">
          <svg
            viewBox="0 0 16 16"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M0 8h4.5m7 0H16" />
            <circle cx="8" cy="8" r="3.5" />
          </svg>
          {commits}
        </span>
        <small className="block pl-[22px] text-fg-muted">Since this run · {pending} pending</small>
      </div>
    );
  }
  if (state === "unreviewed" || state === "clean")
    return <span className="text-small text-fg-muted">{state === "clean" ? "No findings" : "not reviewed"}</span>;
  if (!pending) {
    return (
      <div>
        <span className="inline-flex items-center gap-1.5 text-small font-semibold text-decision-accept">
          <Octicon name="check" className="h-4 w-4" />
          All decided
        </span>
        <small className="block pl-[22px] text-fg-muted">
          {r.accepted} accepted · {r.omitted} omitted
        </small>
      </div>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-small">
      <span
        aria-hidden="true"
        className={
          state === "unread" ? "h-2 w-2 rounded-full bg-blue-400" : "h-2 w-2 rounded-full border border-blue-400"
        }
      />
      {state === "unread" ? "Unread" : `${pending} pending`}
    </span>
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
