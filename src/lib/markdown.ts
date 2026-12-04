// Split a suggestedComment body (free-form markdown that may carry a fenced
// ```suggestion block — the exact text posted to GitHub) into fenced-code and
// prose segments. Pure, so it's unit-tested; SuggestedComment renders the
// segments (code verbatim, prose through the inline renderer).

export type MdSegment = { kind: "code"; lang: string; code: string } | { kind: "prose"; text: string };

// A fence is ```<info>\n<code>``` — the info string (e.g. "suggestion") becomes
// the language label; the code is kept verbatim so backticks inside it survive.
export function tokenizeMarkdown(md: string): MdSegment[] {
  const segs: MdSegment[] = [];
  const fence = /```([^\n]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = fence.exec(md)) !== null) {
    if (m.index > last) segs.push({ kind: "prose", text: md.slice(last, m.index) });
    segs.push({ kind: "code", lang: m[1].trim(), code: m[2].replace(/\n+$/, "") });
    last = m.index + m[0].length;
  }
  if (last < md.length) segs.push({ kind: "prose", text: md.slice(last) });
  return segs;
}
