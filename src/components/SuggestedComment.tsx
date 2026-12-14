import type { Decision, Finding, PullpoLabel, Verdict } from "../types";
import { emojify } from "../lib/emoji";
import { Octicon } from "./Octicon";
import { ClampText } from "./ClampText";
import { renderInline } from "../lib/inline";
import { tokenizeMarkdown } from "../lib/markdown";
import { useEffect, useState } from "react";
import { getMe, type PostedInfo } from "../lib/api";
import { LABEL_COLORS, ISSUE_DETAIL_COLORS } from "../lib/labels";
import { findTargetLines } from "../lib/suggestionTarget";
import { diffLines, changedWords } from "../lib/linediff";
import { omissionFeedback } from "../lib/omissionFeedback";

// The PR comment that gets posted. `body` is the effective text (the modified
// version if the finding was modified, else the suggested original). It's
// free-form markdown and may carry a fenced ```suggestion block, so it renders
// block-aware (fences verbatim, prose through the inline renderer) rather than
// as one inline run. A decided finding's card also shows the consumer's
// `reason` under the body, and a pending one the agent's proposed decision.
export function SuggestedComment({
  label,
  blocking,
  body,
  edited,
  decision,
  reason,
  proposed,
  posted,
  prefix,
  location,
  finding,
}: {
  finding: Finding;
  label: PullpoLabel;
  blocking?: boolean | null;
  body: string;
  edited?: boolean;
  decision?: Decision;
  reason?: string;
  proposed?: Verdict;
  posted: PostedInfo | null;
  prefix?: string;
  location?: { file: string; line: number };
}) {
  const postedUrl = posted?.comments?.[finding.id] ?? posted?.url;
  // A run's later submits post the findings decided since, so a finding counts
  // as posted only when a submit decided it (any decided one, on older runs).
  const wasPosted = !!posted && (!posted.decided || posted.decided.includes(finding.id));
  return (
    <div className="flex gap-3">
      <div
        className={`min-w-0 flex-1 overflow-hidden rounded-md border ${decision === "omit" ? "border-dashed border-fg-subtle" : "border-border-default"}`}
      >
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border-default bg-canvas-subtle px-4 py-2 text-body text-fg-muted">
          {decision === "omit" ? (
            <>
              <Octicon name="circle-slash" className="h-3.5 w-3.5 text-fg-secondary" />
              <span className="text-fg-secondary">Won't be posted</span>
              <span>· omitted</span>
            </>
          ) : (
            <>
              <Login />
              {location && (
                <span className="hidden md:contents">
                  <span>on</span>
                  <span className="font-mono text-small">
                    {location.file.split("/").pop()}:{location.line}
                  </span>
                </span>
              )}
              {edited && <span className="text-blue-400">· edited</span>}
            </>
          )}
          {decision !== "omit" && wasPosted && (
            <div className="ml-auto flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-green-400/50 bg-green-400/15 px-2 text-small leading-[18px] text-green-400">
                <Octicon name="check" className="h-3 w-3" />
                Posted
              </span>
              {postedUrl && (
                <a
                  href={postedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-small text-fg-secondary hover:text-fg-emphasis"
                >
                  View on GitHub
                  <Octicon name="link-external" className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
          {decision !== "omit" && !wasPosted && (
            <span className="ml-auto rounded-full border border-attention px-2 text-small leading-[18px] text-attention">
              Pending
            </span>
          )}
        </div>
        <div className={`bg-canvas px-4 py-3 ${decision === "omit" ? "opacity-45" : ""}`}>
          <div className="mb-2 flex items-center gap-2">
            <CommentPrefix prefix={prefix} />
            <ShieldsBadge label={label} blocking={blocking} />
          </div>
          <ClampText lines={5}>
            <div className="[&_p]:text-body [&_p]:leading-[1.6]">
              <CommentBody body={body} finding={finding} location={finding.location} />
            </div>
          </ClampText>
        </div>
        {decision ? (
          <DecisionReason decision={decision} reason={reason} />
        ) : (
          proposed && <DecisionReason decision={proposed.decision} reason={proposed.reason} proposed />
        )}
      </div>
    </div>
  );
}

const WHY: Record<Decision, string> = {
  accept: "Why it was accepted",
  modify: "Why it was modified",
  omit: "Why it was omitted",
};

// Read-only: the toolbar's "Edit feedback" is the only way to change an
// omission's. Not dimmed, unlike an omitted comment above it. A proposed
// decision is the agent's, and stays until the reviewer decides.
function DecisionReason({ decision, reason, proposed }: { decision: Decision; reason?: string; proposed?: boolean }) {
  const text = omissionFeedback(reason);
  if (!text && !proposed) return null;
  return (
    <div className="border-t border-dashed border-fg-subtle bg-canvas-subtle px-4 py-3">
      <div className="mb-1 text-small font-semibold text-fg-secondary">
        {proposed ? `Proposed decision: ${decision}` : WHY[decision]}
      </div>
      {text && (
        <ClampText lines={5}>
          <p className="whitespace-pre-wrap break-words text-body leading-[1.6] text-fg-default">
            {renderInline(text)}
          </p>
        </ClampText>
      )}
    </div>
  );
}

// The server's REVUI_COMMENT_PREFIX, shown where it posts: ahead of the badge.
// Not editable; it's part of every comment, not this one.
export function CommentPrefix({ prefix }: { prefix?: string }) {
  if (!prefix) return null;
  return (
    <span title="REVUI_COMMENT_PREFIX, added to every posted comment" className="text-body text-fg-secondary">
      {emojify(prefix)}
    </span>
  );
}

export function CommentBody({
  body,
  finding,
  location,
}: {
  body: string;
  finding?: Finding;
  location?: Finding["location"];
}) {
  return (
    <div className="space-y-2">
      {tokenizeMarkdown(body).map((seg, i) =>
        seg.kind === "code" ? (
          seg.lang === "suggestion" ? (
            <SuggestedChange key={i} after={seg.code} finding={finding} location={location} />
          ) : (
            <CodeFence key={i} lang={seg.lang} code={seg.code} />
          )
        ) : (
          <Prose key={i} text={seg.text} />
        ),
      )}
    </div>
  );
}

function SuggestedChange({
  after,
  finding,
  location,
}: {
  after: string;
  finding?: Finding;
  location?: Finding["location"];
}) {
  const before = finding && location ? findTargetLines(finding, location, after) : null;
  const rows =
    before === null
      ? after.split("\n").map((text) => ({ op: "+" as const, text }))
      : diffLines(before.replace(/\n+$/, ""), after);
  const removed = rows.filter((row) => row.op === "-");
  const added = rows.filter((row) => row.op === "+");
  const words = removed.length === 1 && added.length === 1 ? changedWords(removed[0].text, added[0].text) : null;
  let oldLine = location?.line ?? 1;
  let newLine = oldLine;
  return (
    <div className="overflow-hidden rounded-md border border-border-default" aria-label="Suggested change">
      <div className="border-b border-border-default bg-canvas-subtle px-3 py-1 text-small font-semibold">
        Suggested change
      </div>
      <div className="font-mono text-code">
        {rows.map((row, i) => {
          // oxlint-disable-next-line react/immutability -- counters local to this render's map; nothing reads them later
          const number = row.op === "+" ? newLine++ : oldLine++;
          if (row.op === " ") newLine++;
          const parts = words && row.op !== " " ? words[row.op === "-" ? 0 : 1] : null;
          return (
            <div
              key={i}
              data-suggestion-row={row.op}
              className={`flex ${row.op === "-" ? "bg-red-400/15 text-red-300" : row.op === "+" ? "bg-green-400/15 text-green-300" : "text-fg-default"}`}
            >
              <span className="w-11 shrink-0 select-none pr-2 text-right text-fg-muted">{number}</span>
              <span className="w-5 shrink-0 select-none">{row.op === "-" ? "−" : row.op}</span>
              <span className="min-w-0 whitespace-pre-wrap break-words pr-3">
                {parts ? (
                  <>
                    {parts[0]}
                    <span className={row.op === "-" ? "bg-red-400/30" : "bg-green-400/30"}>{parts[1]}</span>
                    {parts[2]}
                  </>
                ) : (
                  row.text
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CodeFence({ lang, code }: { lang: string; code: string }) {
  return (
    <div className="overflow-hidden rounded-md border border-border-default bg-canvas-inset">
      {lang && (
        <div className="border-b border-border-default px-2 py-1 text-small uppercase tracking-wide text-fg-subtle">
          {lang}
        </div>
      )}
      <pre className="overflow-x-auto px-3 py-2 text-code">
        <code className="whitespace-pre font-mono text-fg-default">{code}</code>
      </pre>
    </div>
  );
}

// Prose segment: blank lines split paragraphs, single newlines become <br>.
function Prose({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\n{2,}/)
        .filter((p) => p.trim())
        .map((para, i) => (
          <p key={i} className="text-body leading-relaxed text-fg-default">
            {para.split("\n").map((line, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {renderInline(line)}
              </span>
            ))}
          </p>
        ))}
    </>
  );
}

// My login from the server, cached per page.
let me: Promise<{ login: string | null }> | null = null;
export function useLogin(): string | null {
  const [login, setLogin] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (me ??= getMe()
      .catch(() => ({ login: null }))
      .then((result) => {
        if (result.login === null) me = null;
        return result;
      })).then((r) => {
      if (alive) setLogin(r.login);
    });
    return () => {
      alive = false;
    };
  }, []);
  return login;
}

function Login() {
  const login = useLogin();
  return <span className="font-semibold text-fg-default">{login ?? "you"}</span>;
}

// Posted shields.io badge rebuilt in HTML, so it renders without a network round trip.
export function ShieldsBadge({ label, blocking }: { label: PullpoLabel; blocking?: boolean | null }) {
  const color = LABEL_COLORS[label];
  const seg = "inline-flex h-5 items-center px-[6px] text-small leading-5";
  return (
    <span
      className="comment-shield inline-flex overflow-hidden rounded-[3px] text-fg-on-emphasis"
      style={{ fontFamily: "Verdana, Geneva, DejaVu Sans, sans-serif" }}
    >
      <span className={seg} style={{ backgroundColor: color }}>
        {label}
      </span>
      {label === "issue" && (
        <span
          className={blocking ? `${seg} text-fg-on-emphasis` : seg}
          style={{ backgroundColor: ISSUE_DETAIL_COLORS[blocking ? "blocking" : "non-blocking"] }}
        >
          {blocking ? "blocking" : "non-blocking"}
        </span>
      )}
    </span>
  );
}
