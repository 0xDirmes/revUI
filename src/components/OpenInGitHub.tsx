import { useEffect, useState } from "react";
import type { Finding, FindingsDoc } from "../types";
import { githubLocationUrl } from "../lib/githubLocation";
import { Octicon } from "./Octicon";

export function OpenInGitHub({ doc, location }: { doc: FindingsDoc; location: Finding["location"] }) {
  const [link, setLink] = useState<{ doc: FindingsDoc; location: Finding["location"]; url: string }>();
  useEffect(() => {
    let cancelled = false;
    void githubLocationUrl(doc, location).then((url) => {
      if (!cancelled) setLink({ doc, location, url });
    });
    return () => {
      cancelled = true;
    };
  }, [doc, location]);

  const href = link?.doc === doc && link.location === location ? link.url : undefined;
  const range = location.endLine && location.endLine > location.line ? `–${location.endLine}` : "";
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-disabled={!href}
      aria-label="Open in GitHub"
      title={`Open ${location.file}:${location.line}${range} in GitHub`}
      className="inline-flex items-center gap-1.5 rounded-md border border-border-default bg-canvas-hover px-2.5 py-1 text-small font-medium text-fg-secondary hover:bg-border-default"
    >
      <Octicon name="link-external" className="h-3 w-3" /> <span className="hidden md:inline">Open in GitHub</span>
    </a>
  );
}
