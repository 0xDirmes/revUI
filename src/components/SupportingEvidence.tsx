import type { Excerpt } from "../types";
import { CodeBlock } from "./CodeBlock";
import { renderInline } from "../lib/inline";

export function SupportingEvidence({ items }: { items: Excerpt[] }) {
  if (!items.length) return null;
  return (
    <div className="space-y-3">
      {items.map((e, i) => (
        <div key={i} className="space-y-1.5">
          <div className="flex items-center gap-2 text-small">
            <span className="rounded bg-canvas-subtle px-1.5 py-0.5 font-mono text-amber-200">{e.symbol}</span>
            <span className="text-small uppercase tracking-wide text-fg-subtle">{e.kind}</span>
          </div>
          <CodeBlock code={e.code} lang={e.lang} file={e.file} startLine={e.startLine} endLine={e.endLine} />
          {e.note && <p className="text-small text-fg-muted">{renderInline(e.note)}</p>}
        </div>
      ))}
    </div>
  );
}
