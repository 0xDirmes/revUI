import { useEffect, useState } from "react";
import { getPrChangeStats } from "../lib/api";
import type { ChangeKind, PrChangeStats as Stats } from "../lib/changeStats";
import { Octicon, type OcticonName } from "./Octicon";

export const KIND_ICON: Record<ChangeKind, OcticonName> = { implementation: "code", tests: "beaker", other: "book" };
export const KIND_TITLE: Record<ChangeKind, string> = {
  implementation: "Implementation",
  tests: "Tests",
  other: "Docs, config and other",
};

const KINDS: ChangeKind[] = ["implementation", "tests", "other"];

export function PrChangeStats({ prKey }: { prKey: string }) {
  const [state, setState] = useState<{ prKey: string; stats?: Stats; error?: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const stats = await getPrChangeStats(prKey);
        if (active) setState({ prKey, stats });
      } catch {
        if (active) setState({ prKey, error: true });
      } finally {
        pending = false;
      }
    };
    void refresh();
    const onFocus = () => void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60_000);
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [prKey]);

  const current = state?.prKey === prKey ? state : null;
  if (!current || current.error)
    return (
      <div className="mt-2 text-small text-fg-muted">
        {current?.error ? "Line counts unavailable" : "Loading line counts…"}
      </div>
    );
  if (!current.stats) return null;
  return (
    <div
      className="flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums"
      title="Current PR diff, classified by file path."
    >
      {KINDS.map((kind) => {
        const count = current.stats!.counts[kind];
        return (
          <span
            key={kind}
            className="inline-flex items-center gap-1.5 whitespace-nowrap"
            title={`${KIND_TITLE[kind]}: ${count.files} files`}
          >
            <Octicon name={KIND_ICON[kind]} className="h-3.5 w-3.5 text-fg-muted" />
            <span className="text-green-400">+{count.additions.toLocaleString()}</span>
            <span className="text-red-400">−{count.deletions.toLocaleString()}</span>
          </span>
        );
      })}
      {current.stats.partial && <span className="text-amber-300">partial</span>}
    </div>
  );
}
