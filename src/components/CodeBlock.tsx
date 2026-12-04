import { useEffect, useState } from "react";
import { highlight } from "../lib/highlight";
import { useFindingsDoc } from "../lib/doc";
import { githubLocationUrl } from "../lib/githubLocation";
import { Octicon } from "./Octicon";

type Props = {
  code: string;
  lang: string;
  file?: string;
  startLine?: number;
  endLine?: number;
  highlightLines?: number[];
};

function FileHeader({ file, startLine, endLine }: { file: string; startLine: number; endLine?: number }) {
  const doc = useFindingsDoc();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- drop the old file's link while the new one resolves
    setUrl(undefined);
    if (!doc) return;
    void githubLocationUrl(doc, { file, line: startLine, endLine, side: "RIGHT" }).then((u) => {
      if (!cancelled) setUrl(u);
    });
    return () => {
      cancelled = true;
    };
  }, [doc, file, startLine, endLine]);
  return (
    <div className="flex items-center gap-2 border-b border-border-default bg-canvas-subtle px-3 py-1.5 font-mono text-small text-fg-secondary">
      <Octicon name="file" className="h-3.5 w-3.5 text-fg-muted" />
      <span className="min-w-0 truncate text-left [direction:rtl]" title={file}>
        <bdi>{file}</bdi>
      </span>
      <span className="shrink-0 whitespace-nowrap text-fg-muted">
        L{startLine}
        {endLine && endLine !== startLine ? `–${endLine}` : ""}
      </span>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex shrink-0 whitespace-nowrap items-center gap-1 font-sans text-small text-fg-muted hover:text-fg-emphasis"
        >
          View on GitHub <Octicon name="link-external" className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

export function CodeBlock({ code, lang, file, startLine = 1, endLine, highlightLines }: Props) {
  const [html, setHtml] = useState("");

  useEffect(() => {
    let alive = true;
    highlight(code, lang, { highlightLines, startLine }).then((h) => {
      if (alive) setHtml(h);
    });
    return () => {
      alive = false;
    };
  }, [code, lang, startLine, highlightLines]);

  return (
    <div className="overflow-hidden rounded-lg border border-border-default bg-canvas">
      {file && <FileHeader file={file} startLine={startLine} endLine={endLine} />}
      <div
        className="code-wrap text-code"
        style={{ counterReset: `ln ${startLine - 1}` }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
