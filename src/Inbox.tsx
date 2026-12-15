import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import type { Inbox as InboxData, InboxRow, RepoStatus } from "./lib/api";
import { inboxFeed } from "./lib/inboxFeed";
import { checkingLines, checkingNotice, inboxView, unavailableLines } from "./lib/repoStatus";
import { decisionSignal, type DecisionSignal } from "./lib/inboxStatus";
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
  const [receivedAt, setReceivedAt] = useState(0); // when data arrived, to age each repository's last listing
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

  useEffect(
    () =>
      inboxFeed.subscribe(
        (d) => {
          setData(d);
          setReceivedAt(Date.now());
          setError(null);
        },
        (e) => setError(e.message),
      ),
    [],
  );
  const refresh = useCallback(() => inboxFeed.refresh(), []);

  useEffect(() => {
    document.documentElement.classList.add("page-scroll");
    return () => document.documentElement.classList.remove("page-scroll");
  }, []);

  // Poll on mount, on tab focus, and every 30s while visible. The server refreshes
  // each repository's GitHub listing on its own cadence, so a naive interval can't
  // hammer gh, and the feed follows each listing that is still checking.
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
  // configured). Caught up needs every repository's current listing to have
  // answered with nothing for me; while one is checking or couldn't be listed, the
  // inbox says which instead.
  const status = <RepoStatusPanel repos={data.repos ?? []} receivedAt={receivedAt} />;
  const view = inboxView(data);
  if (view === "first-run") return <FirstRun />;
  if (view === "caught-up") return <Centered>All caught up. No open PRs need you right now.</Centered>;
  if (view !== "rows")
    return (
      <Centered>
        <div className="w-full max-w-xl space-y-3">
          {view === "unlisted" && <div>No open PRs to show until GitHub lists every repository.</div>}
          {status}
        </div>
      </Centered>
    );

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

  const active = allGroups.filter((g) => !g.settled).reduce((n, g) => n + g.rows.length, 0);
  // Count every visible row, including collapsed stack members, so the header
  // agrees with the filters and not with what is expanded.
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);
  const filtered = shown !== data.rows.length;
  return (
    <div className="flex min-h-screen flex-col">
      <InboxTopBar active={active} total={data.rows.length} />
      <div className="mx-auto w-full max-w-6xl px-3 py-4 md:px-6 md:py-6">
        <div className="mb-4 text-body text-fg-muted">{SUBTITLE}</div>
        <div className="mb-4 empty:hidden">{status}</div>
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
            <span className="ml-auto hidden shrink-0 items-center text-small text-fg-muted md:flex">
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

// Which repositories are still refreshing or couldn't be listed, and when each last
// listed successfully. The rows already shown stay usable meanwhile.
function RepoStatusPanel({ repos, receivedAt }: { repos: RepoStatus[]; receivedAt: number }) {
  const checking = checkingNotice(repos);
  const unavailable = unavailableLines(repos, receivedAt);
  if (!checking && unavailable.length === 0) return null;
  return (
    <div className="space-y-2 text-left text-small">
      {checking && (
        <div role="status" className="rounded-md border border-border-default bg-canvas-subtle px-3 py-2 text-fg-muted">
          <div>{checking}</div>
          <ul className="mt-1 list-disc pl-5 text-fg-subtle">
            {checkingLines(repos, receivedAt).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {unavailable.length > 0 && (
        <div role="status" className="rounded-md border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-amber-300">
          <div>GitHub couldn't list {unavailable.length === 1 ? "this repository" : "these repositories"}:</div>
          <ul className="mt-1 list-disc pl-5">
            {unavailable.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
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
      className={`flex cursor-pointer flex-wrap items-start gap-2 border-b md:flex-nowrap border-border-default px-4 py-3 last:border-b-0 hover:bg-canvas-subtle ${settled ? "opacity-45" : ""}`}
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
      {/* On a phone the columns drop under the title as one line. */}
      <div className="flex w-full items-start gap-3 pl-12 md:contents">
        <div className={`shrink-0 text-meta whitespace-nowrap text-fg-muted md:w-20 md:self-center md:text-right`}>
          {shortDate(r.updatedAt)}
        </div>
        <div className="min-w-0 flex-1 md:ml-4 md:w-56 md:flex-none md:shrink-0 md:self-center">
          <Decisions r={r} />
        </div>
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
        className={`${CONTROL} min-w-0 flex-1 basis-full placeholder:text-fg-subtle sm:basis-auto`}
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

// Every state sets its label beside a fixed icon slot, so labels and any second
// line align down the column. The icon and color repeat what the label says.
function Decisions({ r }: { r: InboxRow }) {
  const signal = decisionSignal(r);
  const { icon, label } = SIGNAL_STYLE[signal.kind];
  return (
    <div className="flex items-start gap-1.5">
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
      <div className="min-w-0">
        <div className={`text-small leading-4 ${label}`}>{signal.label}</div>
        {"detail" in signal && <div className="mt-0.5 text-meta text-fg-muted">{signal.detail}</div>}
      </div>
    </div>
  );
}

const SIGNAL_STYLE: Record<DecisionSignal["kind"], { icon?: ReactNode; label: string }> = {
  unreviewed: { label: "text-fg-subtle" },
  clean: { label: "text-fg-muted" },
  unread: {
    icon: <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />,
    label: "font-medium text-fg-emphasis",
  },
  triaging: {
    icon: <span aria-hidden className="h-2 w-2 rounded-full border border-accent" />,
    label: "text-fg-default",
  },
  done: {
    icon: <Octicon name="check" className="h-4 w-4 text-decision-accept" />,
    label: "font-semibold text-decision-accept",
  },
  stale: {
    icon: <Octicon name="git-commit" className="h-4 w-4 text-attention" />,
    label: "font-semibold text-attention",
  },
};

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
