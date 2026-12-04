import { useEffect, useState } from "react";
import { getPrChangeStats } from "../lib/api";
import type { PrState } from "../lib/changeStats";
import { Octicon } from "./Octicon";

// GitHub's PR state glyphs and colors, so the state reads without color too.
// Gray open glyph while loading or if the lookup fails. The colors are the
// --color-pr-* tokens in index.css, which follow the theme.
const STATE: Record<
  PrState,
  { icon: "git-pull-request" | "git-pull-request-draft" | "git-merge" | "git-pull-request-closed"; className: string }
> = {
  draft: { icon: "git-pull-request-draft", className: "text-pr-draft" },
  open: { icon: "git-pull-request", className: "text-pr-open" },
  merged: { icon: "git-merge", className: "text-pr-merged" },
  closed: { icon: "git-pull-request-closed", className: "text-pr-closed" },
};

// Shares the pr-change-stats request (server-cached) rather than adding an endpoint.
export function PrStateIcon({ prKey, className = "h-4 w-4" }: { prKey: string; className?: string }) {
  const [state, setState] = useState<PrState | null>(null);
  useEffect(() => {
    let active = true;
    getPrChangeStats(prKey).then(
      (s) => {
        if (active) setState(s.state);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [prKey]);
  return (
    <span
      title={state ?? undefined}
      className={`inline-flex shrink-0 ${state ? STATE[state].className : "text-pr-draft"}`}
    >
      <Octicon name={state ? STATE[state].icon : "git-pull-request"} className={className} />
    </span>
  );
}
