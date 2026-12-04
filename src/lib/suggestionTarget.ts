import type { Block, Finding } from "../types.ts";

type Source = Pick<Finding, "body" | "supportingEvidence">;

// The file lines a suggestion replaces, taken from the finding's own evidence.
// Null when no block covers the whole range, so the caller never fakes a "-" line.
export function findTargetLines(finding: Source, location: Finding["location"], suggestion: string): string | null {
  const end = location.endLine ?? location.line;
  function fromCode(block: { file: string; startLine: number; code: string }, endLine?: number): string | null {
    const lines = block.code.replace(/\n$/, "").split("\n");
    const last = Math.min(endLine ?? Infinity, block.startLine + lines.length - 1);
    if (block.file !== location.file || block.startLine > location.line || last < end) return null;
    return lines.slice(location.line - block.startLine, end - block.startLine + 1).join("\n");
  }
  function inBlocks(blocks: Block[]): string | null {
    for (const block of blocks) {
      const found = block.type === "code" ? fromCode(block) : block.type === "concept" ? inBlocks(block.body) : null;
      if (found !== null) return found;
    }
    return null;
  }
  const body = inBlocks(finding.body);
  if (body !== null) return body;
  for (const excerpt of finding.supportingEvidence) {
    const found = fromCode(excerpt, excerpt.endLine);
    if (found !== null) return found;
  }
  const wanted = suggestion.replace(/\n+$/, "");
  for (const block of finding.body) {
    if (block.type === "beforeAfter" && block.after.replace(/\n+$/, "") === wanted) return block.before;
  }
  return null;
}
