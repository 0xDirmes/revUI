import type { Block } from "../types";
import { useEffect, useState } from "react";
import { highlight } from "../lib/highlight";
import { CodeBlock } from "./CodeBlock";
import { Diagram } from "./Diagram";
import { renderInline, safeHref } from "../lib/inline";
import { diffLines } from "../lib/linediff";
import { useExpandable } from "../lib/expand";
import { Octicon } from "./Octicon";
import Markdown from "react-markdown";
import { emojify } from "../lib/emoji";

// Convert prose shortcodes without changing code spans, fences, or link URLs.
function remarkEmoji() {
  type Node = { type: string; value?: string; children?: Node[] };
  function transform(node: Node) {
    if (node.type === "text" && node.value) node.value = emojify(node.value);
    node.children?.forEach(transform);
  }
  return transform;
}

// An inline expandable for one concept, woven into the explanation. Collapsed
// by default; the dotted-underlined term unfolds its detail (prose + code).
// Follows the D expand-all broadcast, still toggleable on its own.
function ConceptBlock({ term, body }: { term: string; body: Block[] }) {
  const [open, setOpen] = useExpandable(false);
  return (
    <div className="my-1">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 text-left text-body text-blue-300 hover:text-blue-200"
      >
        <Octicon name={open ? "chevron-down" : "chevron-right"} className="h-3.5 w-3.5 text-blue-500/70" />
        <span className="font-medium underline decoration-dotted decoration-blue-400/40 underline-offset-2">
          {term}
        </span>
      </button>
      {open && (
        <div className="mt-2 space-y-3 border-l-2 border-blue-500/30 pl-3.5">
          {body.map((b, i) => (
            <BlockView key={i} block={b} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Prose({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-body leading-relaxed text-fg-default">
      <Markdown
        remarkPlugins={[remarkEmoji]}
        skipHtml
        components={{
          ul: ({ children }) => <ul className="list-disc space-y-1 pl-6">{children}</ul>,
          ol: ({ children, start }) => (
            <ol start={start} className="list-decimal space-y-1 pl-6">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="space-y-1">{children}</li>,
          code: ({ children }) => (
            <code className="rounded bg-canvas-hover px-1 py-0.5 font-mono text-code text-amber-200">{children}</code>
          ),
          pre: ({ children }) => <pre className="overflow-x-auto rounded bg-canvas-inset p-3">{children}</pre>,
          a: ({ children, href }) =>
            safeHref(href) ? (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="text-blue-400 underline decoration-blue-400/40 underline-offset-2"
              >
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          img: ({ alt }) => <span>{alt}</span>,
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}

// before + after rendered as one unified diff (context / removed / added),
// so a change reads as a diff rather than two panels to compare by eye.
function DiffBlock({
  before,
  after,
  caption,
  lang,
}: {
  before: string;
  after: string;
  caption?: string;
  lang: string;
}) {
  const [html, setHtml] = useState("");
  useEffect(() => {
    let alive = true;
    const lines = diffLines(before, after);
    highlight(lines.map((line) => line.text).join("\n"), lang, { lineOperations: lines.map((line) => line.op) }).then(
      (value) => {
        if (alive) setHtml(value);
      },
    );
    return () => {
      alive = false;
    };
  }, [before, after, lang]);
  return (
    <div className="overflow-hidden rounded-lg border border-border-default bg-canvas">
      {caption && (
        <p className="break-words border-b border-border-default bg-canvas-subtle px-3 py-1.5 text-small text-fg-secondary">
          {renderInline(caption)}
        </p>
      )}
      <div className="code-wrap diff-wrap text-code" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

export function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "prose":
      return <Prose text={block.text} />;
    case "code":
      return (
        <CodeBlock
          code={block.code}
          lang={block.lang}
          file={block.file}
          startLine={block.startLine}
          endLine={block.endLine}
          highlightLines={block.highlight}
        />
      );
    case "diagram":
      return <Diagram source={block.source} />;
    case "concept":
      return <ConceptBlock term={block.term} body={block.body} />;
    case "beforeAfter":
      return <DiffBlock before={block.before} after={block.after} caption={block.caption} lang={block.lang} />;
  }
}
