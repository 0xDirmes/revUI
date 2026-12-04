// A `git show` patch rendered as a colored unified diff — good enough for the
// pre-push glance (GitHub's commit page is the authoritative view). Per-line
// coloring; no per-file parsing (the finding is one commit, so `git show` already
// grouped it).
export function DiffView({ text }: { text: string }) {
  const lines = text.replace(/\n+$/, "").split("\n");
  return (
    <div className="overflow-x-auto rounded-lg border border-border-default bg-canvas py-1.5 font-mono text-code leading-relaxed">
      {lines.map((l, i) => (
        <div key={i} className={lineClass(l)}>
          <span className="whitespace-pre">{l === "" ? " " : l}</span>
        </div>
      ))}
    </div>
  );
}

function lineClass(l: string): string {
  if (
    l.startsWith("diff ") ||
    l.startsWith("index ") ||
    l.startsWith("+++") ||
    l.startsWith("---") ||
    l.startsWith("new file") ||
    l.startsWith("deleted file") ||
    l.startsWith("rename ")
  )
    return "px-3 text-fg-subtle";
  if (l.startsWith("@@")) return "px-3 text-cyan-400";
  if (l.startsWith("+")) return "px-3 bg-green-500/10 text-green-300";
  if (l.startsWith("-")) return "px-3 bg-red-500/10 text-red-300";
  return "px-3 text-fg-muted";
}
