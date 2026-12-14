import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import type { PostedInfo } from "../lib/api";
import type { Finding, Verdict, PullpoLabel } from "../types";

import { SuggestedComment } from "./SuggestedComment";
import { effectiveComment } from "../lib/effectiveComment";
import { effectiveBody } from "../lib/postReview";
import { CommentEditor } from "./CommentEditor";
import { Octicon } from "./Octicon";

// The keyboard shortcuts drive these actions from the single listener in
// App. The ref exposes them so the listener doesn't reach into local state.
export type VerdictHandle = {
  accept: () => void;
  modify: () => void;
  omit: () => void;
  feedback: () => void;
  isEditing: () => boolean;
  // Save or cancel the open editor or feedback box: the phone's bottom bar.
  save: () => void;
  cancel: () => void;
};

export type VerdictMode = null | "modify" | "feedback";

export const VerdictActions = forwardRef<
  VerdictHandle,
  {
    finding: Finding;
    verdict?: Verdict;
    // The agent's proposed decision while the finding is pending.
    proposed?: Verdict;
    posted: PostedInfo | null;
    commentPrefix?: string;
    onVerdict: (v: Verdict | undefined) => void;
    onNext?: () => void;
    onModeChange?: (mode: VerdictMode) => void;
  }
>(function VerdictActions({ finding, verdict, proposed, posted, commentPrefix, onVerdict, onNext, onModeChange }, ref) {
  const [mode, setMode] = useState<VerdictMode>(null);
  useEffect(() => {
    onModeChange?.(mode);
    return () => onModeChange?.(null);
  }, [mode, onModeChange]);
  // A pending finding's proposed final comment is where an edit starts.
  const startText = () =>
    verdict?.finalComment ?? (verdict ? undefined : proposed?.finalComment) ?? finding.suggestedComment.body;
  const [draft, setDraft] = useState(startText);
  const [reason, setReason] = useState("");
  const saved = effectiveComment(finding, verdict);
  const [draftLabel, setDraftLabel] = useState<PullpoLabel>(saved.label);
  const [draftBlocking, setDraftBlocking] = useState(saved.blocking === true);
  const [preview, setPreview] = useState(false);
  const decided = verdict?.decision;

  function accept() {
    onVerdict({ decision: "accept" });
    onNext?.();
  }

  function startModify() {
    setDraft(startText());
    setDraftLabel(saved.label);
    setDraftBlocking(saved.blocking === true);
    setPreview(false);
    setMode("modify");
  }

  function saveModify() {
    // Keep the first snapshot across re-edits so it stays the producer's original
    // text, not a prior edit (and survives findings.json regen).
    const original = verdict?.original ?? finding.suggestedComment.body;
    // A "modify" that didn't change anything is really an accept, so don't record
    // a no-op tone delta.
    const baseline = effectiveComment(finding);
    const commentBlocking = draftLabel === "issue" ? draftBlocking : null;
    const unchanged = draft === original && draftLabel === baseline.label && commentBlocking === baseline.blocking;
    onVerdict(
      unchanged
        ? { decision: "accept" }
        : { decision: "modify", finalComment: draft, original, commentLabel: draftLabel, commentBlocking },
    );
    setMode(null);
    onNext?.();
  }

  // Omit advances like Accept. Feedback stays reachable: F on any finding, or
  // K back to the omitted one.
  function submitOmit() {
    if (decided !== "omit") onVerdict({ decision: "omit" });
    setMode(null);
    onNext?.();
  }

  function startFeedback() {
    setReason(verdict?.reason ?? "");
    setMode("feedback");
  }

  function saveFeedback() {
    onVerdict({ decision: "omit", ...(reason.trim() ? { reason: reason.trim() } : {}) });
    setMode(null);
    onNext?.();
  }

  // Shortcuts only act on the buttons view, never while a sub-mode box is open.
  useImperativeHandle(
    ref,
    () => ({
      accept: () => mode === null && accept(),
      modify: () => mode === null && startModify(),
      omit: () => mode === null && submitOmit(),
      feedback: () => mode === null && startFeedback(),
      isEditing: () => mode !== null,
      save: () => (mode === "modify" ? saveModify() : mode === "feedback" && saveFeedback()),
      cancel: () => setMode(null),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, decided, verdict, draft, draftLabel, draftBlocking, reason],
  );

  if (mode === "feedback") {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          saveFeedback();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setMode(null);
          }
          if (
            e.key === "Enter" &&
            !matchMedia("(pointer: coarse)").matches &&
            !e.shiftKey &&
            !e.metaKey &&
            !e.ctrlKey &&
            !e.altKey &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            saveFeedback();
          }
        }}
      >
        <label className="block text-small text-fg-secondary" htmlFor="omission-feedback">
          Why omit this finding? (optional)
        </label>
        <textarea
          id="omission-feedback"
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="block min-h-24 w-full rounded-md border border-border-default bg-canvas-inset p-3 text-body text-fg-emphasis"
        />
        <div className="hidden gap-3 md:flex">
          <button type="submit" className="rounded-md bg-blue-600 px-3 py-1.5 text-body text-white">
            Save feedback & next
          </button>
          <button type="button" className="text-small text-fg-secondary" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      </form>
    );
  }

  if (mode === "modify") {
    const props = {
      finding,
      draft,
      setDraft,
      label: draftLabel,
      setLabel: setDraftLabel,
      blocking: draftBlocking,
      setBlocking: setDraftBlocking,
      preview,
      setPreview,
      save: saveModify,
      cancel: () => setMode(null),
      prefix: commentPrefix,
      location: finding.location,
    };
    return (
      <div
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setMode(null);
          }
        }}
      >
        <CommentEditor {...props} />
      </div>
    );
  }

  const comment = (
    <SuggestedComment
      finding={finding}
      decision={decided}
      reason={verdict?.reason}
      proposed={verdict ? undefined : proposed}
      posted={posted}
      {...saved}
      body={effectiveBody(finding, verdict)}
      edited={decided === "modify"}
      prefix={commentPrefix}
      location={finding.location}
    />
  );

  const key = (k: string, on: boolean) => <Key k={k} on={on} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <VerdictButtons
          decided={decided}
          onAccept={accept}
          onEdit={startModify}
          onOmit={submitOmit}
          className="hidden md:inline-flex"
        />
        {decided === "omit" && (
          <>
            <button className="text-small text-blue-400 hover:underline" onClick={startFeedback}>
              {verdict?.reason ? "Edit feedback" : "Give feedback"} {key("F", false)}
            </button>
            <button className="text-small text-fg-secondary hover:underline" onClick={() => onNext?.()}>
              Next {key("X", false)}
            </button>
          </>
        )}
        {decided && (
          <button
            className="text-small text-fg-subtle underline underline-offset-2 hover:text-fg-secondary"
            onClick={() => onVerdict(undefined)}
          >
            undo
          </button>
        )}
      </div>
      {comment}
    </div>
  );
});

// The hint inverts on the selected button so it stays legible on the fill.
function Key({ k, on }: { k: string; on: boolean }) {
  return (
    <kbd
      className={`ml-0.5 rounded border px-1 font-mono [@media(pointer:coarse)]:hidden text-meta font-normal ${on ? "border-white/40 bg-white/15 text-fg-on-emphasis" : "border-border-default bg-canvas-inset text-fg-muted"}`}
    >
      {k}
    </kbd>
  );
}

// Inline under the finding on wide screens; full width along the bottom on a phone.
export function VerdictButtons({
  decided,
  onAccept,
  onEdit,
  onOmit,
  className,
  wide = false,
}: {
  decided?: Verdict["decision"];
  onAccept: () => void;
  onEdit: () => void;
  onOmit: () => void;
  className: string;
  wide?: boolean;
}) {
  const seg = `flex items-center gap-1.5 px-3 text-body font-medium transition-colors ${wide ? "flex-1 justify-center py-3" : "py-1.5"}`;
  return (
    <div
      role="group"
      aria-label="Verdict"
      className={`${className} divide-x divide-border-default overflow-hidden rounded-md border border-border-default bg-canvas-subtle`}
    >
      <button
        className={`${seg} ${decided === "accept" ? "bg-green-600 text-fg-on-emphasis" : "text-green-400 hover:bg-green-600/15"}`}
        onClick={onAccept}
      >
        <Octicon name="check" className="h-3.5 w-3.5" /> Accept <Key k="A" on={decided === "accept"} />
      </button>
      <button
        className={`${seg} ${decided === "modify" ? "bg-blue-600 text-fg-on-emphasis" : wide ? "text-blue-400" : "bg-blue-500/10 text-blue-400 hover:bg-blue-600/20"}`}
        onClick={onEdit}
      >
        <Octicon name="pencil" className="h-3.5 w-3.5" /> Edit <Key k="E" on={decided === "modify"} />
      </button>
      <button
        className={`${seg} ${decided === "omit" ? "bg-fg-subtle text-fg-on-emphasis" : "text-fg-secondary hover:bg-canvas-hover"}`}
        onClick={onOmit}
      >
        <Octicon name="x" className="h-3.5 w-3.5" /> {decided === "omit" ? "Omitted" : "Omit"}{" "}
        <Key k="X" on={decided === "omit"} />
      </button>
    </div>
  );
}
