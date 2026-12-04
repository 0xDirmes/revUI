import type { ReactNode } from "react";
import { emojify } from "./emoji";

// A link destination may hold one level of balanced parens, as in CommonMark.
// Its only capture group is the whole token, so split() puts tokens at odd indexes.
const linkToken = /(!?\[[^\]]*\]\((?:[^()\s]|\([^()\s]*\))+\))/;
const linkClass = "text-blue-400 underline decoration-blue-400/40 underline-offset-2";

// Only these schemes become links; anything else (javascript:, data:,
// relative paths) renders as plain text.
export function safeHref(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return ["http:", "https:", "mailto:"].includes(new URL(url).protocol) ? url : undefined;
  } catch {
    return undefined;
  }
}

// Tiny inline renderer: `code` spans, [text](url) links and ![alt](url)
// images. Enough for the terse prose and suggested-comment bodies in the
// contract. Images never load (the CSP blocks remote images); they render as a
// chip that links to the URL.
export function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  text.split(/(`[^`]+`)/g).forEach((part, i) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      out.push(
        <code key={i} className="rounded bg-contrast/10 px-1 py-0.5 font-mono text-[0.85em] text-amber-200">
          {part.slice(1, -1)}
        </code>,
      );
      return;
    }
    part.split(linkToken).forEach((lp, j) => {
      const key = `${i}-${j}`;
      const m = j % 2 ? lp.match(/^(!?)\[([^\]]*)\]\((.+)\)$/) : null;
      if (m?.[1]) {
        const href = safeHref(m[3]);
        const chip = `image: ${m[2] || m[3]}`;
        const className = "rounded border border-border-default px-1 text-[0.85em] text-fg-muted";
        out.push(
          href ? (
            <a key={key} href={href} target="_blank" rel="noreferrer" className={className}>
              {chip}
            </a>
          ) : (
            <span key={key} className={className}>
              {chip}
            </span>
          ),
        );
      } else if (m?.[2]) {
        const href = safeHref(m[3]);
        out.push(
          href ? (
            <a key={key} href={href} target="_blank" rel="noreferrer" className={linkClass}>
              {emojify(m[2])}
            </a>
          ) : (
            <span key={key}>{emojify(m[2])}</span>
          ),
        );
      } else if (lp) {
        out.push(<span key={key}>{emojify(lp)}</span>);
      }
    });
  });
  return out;
}
