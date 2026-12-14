// VerdictActions owns draft state, save and Escape cancel. Enter saves, Shift+Enter adds a newline.
import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import type { Finding, PullpoLabel } from "../types";
import { CommentBody, CommentPrefix, ShieldsBadge, useLogin } from "./SuggestedComment";
import { Octicon, type OcticonName } from "./Octicon";

export type EditProps = {
  finding?: Finding;
  draft: string;
  setDraft: (v: string) => void;
  label: PullpoLabel;
  setLabel: (l: PullpoLabel) => void;
  blocking: boolean;
  setBlocking: (b: boolean) => void;
  preview: boolean;
  setPreview: (p: boolean) => void;
  save: () => void;
  cancel: () => void;
  prefix?: string;
  location: { file: string; line: number };
};

const LABELS: PullpoLabel[] = ["issue", "suggestion", "question", "nitpick", "todo", "praise"];

// Grows with its content, so the box never scrolls inside the card.
function AutoTextarea({
  draft,
  setDraft,
  onEnter,
  className,
  ref,
}: {
  ref: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  setDraft: (v: string) => void;
  onEnter: () => void;
  className: string;
}) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(96, el.scrollHeight)}px`;
  }, [ref, draft]);
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // On a touch keyboard Enter is the only newline; the bottom bar saves.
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
      onEnter();
    }
  };
  return (
    <textarea
      ref={ref}
      aria-label="Edit suggested comment"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={onKeyDown}
      className={`block w-full resize-none font-mono text-body leading-relaxed text-fg-emphasis outline-none ${className}`}
    />
  );
}

function Tabs({
  preview,
  setPreview,
  className = "",
}: Pick<EditProps, "preview" | "setPreview"> & { className?: string }) {
  return (
    <div role="tablist" aria-label="Comment mode" className={`flex gap-4 ${className}`}>
      {[
        ["comment-edit-tab", "Write", false],
        ["comment-preview-tab", "Preview", true],
      ].map(([id, text, isPreview]) => (
        <button
          key={String(id)}
          id={String(id)}
          role="tab"
          aria-selected={preview === isPreview}
          aria-controls="comment-panel"
          onClick={() => setPreview(Boolean(isPreview))}
          className={`-mb-px border-b-2 px-1 pb-2 text-body ${preview === isPreview ? "border-orange-400 font-semibold text-fg-default" : "border-transparent text-fg-muted hover:text-fg-default"}`}
        >
          {String(text)}
        </button>
      ))}
    </div>
  );
}

const TOOLBAR: { icon: OcticonName; title: string; wrap: [string, string] }[] = [
  { icon: "bold", title: "Bold", wrap: ["**", "**"] },
  { icon: "italic", title: "Italic", wrap: ["_", "_"] },
  { icon: "code", title: "Code", wrap: ["`", "`"] },
  { icon: "link", title: "Link", wrap: ["[", "](url)"] },
  { icon: "quote", title: "Quote", wrap: ["\n> ", ""] },
  { icon: "list-unordered", title: "Bulleted list", wrap: ["\n- ", ""] },
];

export function CommentEditor(p: EditProps) {
  const login = useLogin();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wrap = ([a, b]: [string, string]) => {
    const el = textareaRef.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e, value } = el;
    if (a.startsWith("\n") && (s === 0 || value[s - 1] === "\n")) a = a.slice(1);
    el.focus();
    // Native insertion keeps this toolbar action in the textarea's undo history.
    document.execCommand("insertText", false, a + value.slice(s, e) + b);
    el.setSelectionRange(s + a.length, e + a.length);
  };
  return (
    <section aria-label="Suggested comment" className="overflow-hidden rounded-md border border-border-default">
      <div className="flex flex-wrap items-center gap-2 border-b border-border-default bg-canvas-subtle px-3 py-2 text-body text-fg-muted">
        <span className="hidden font-semibold text-fg-default md:inline">{login ?? "you"}</span>
        <span className="hidden md:inline">on</span>
        <span className="hidden font-mono text-small md:inline">
          {p.location.file.split("/").pop()}:{p.location.line}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2 text-small">
          <CommentPrefix prefix={p.prefix} />
          <span className="hidden md:contents">
            <ShieldsBadge label={p.label} blocking={p.label === "issue" ? p.blocking : null} />
          </span>
          <select
            value={p.label}
            onChange={(e) => {
              p.setLabel(e.target.value as PullpoLabel);
              p.setBlocking(false);
            }}
            aria-label="Comment type"
            className="rounded-md border border-border-default bg-canvas-hover px-2 py-1 text-small font-medium text-fg-secondary"
          >
            {LABELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          {p.label === "issue" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-fg-secondary">
              <input type="checkbox" checked={p.blocking} onChange={(e) => p.setBlocking(e.target.checked)} />
              Blocking
            </label>
          )}
        </span>
      </div>
      <div className="bg-canvas p-3">
        <div className="flex items-end border-b border-border-default">
          <Tabs {...p} />
          {!p.preview && (
            <div className="ml-auto flex items-center gap-0.5 pb-1.5">
              {TOOLBAR.map((t) => (
                <button
                  key={t.icon}
                  title={t.title}
                  aria-label={t.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrap(t.wrap)}
                  className="rounded p-1.5 text-fg-muted hover:bg-canvas-hover hover:text-fg-default"
                >
                  <Octicon name={t.icon} className="h-4 w-4" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div
          id="comment-panel"
          role="tabpanel"
          aria-labelledby={p.preview ? "comment-preview-tab" : "comment-edit-tab"}
          className="pt-3"
        >
          {p.preview ? (
            <div className="min-h-[120px] rounded-md border border-dashed border-border-default p-3">
              <CommentBody body={p.draft} finding={p.finding} location={p.finding?.location ?? p.location} />
            </div>
          ) : (
            <AutoTextarea
              ref={textareaRef}
              draft={p.draft}
              setDraft={p.setDraft}
              onEnter={p.save}
              className="rounded-md border border-border-default bg-canvas-inset p-3 focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(31,111,235,0.3)]"
            />
          )}
        </div>
        <div className="mt-3 hidden items-center gap-2 text-small text-fg-muted md:flex">
          <Octicon name="markdown" className="h-4 w-4" /> Markdown is supported
          <span className="ml-auto flex items-center gap-2">
            <button
              onClick={p.cancel}
              className="rounded-md border border-border-default bg-canvas-hover px-3 py-1.5 text-body font-medium text-red-400 hover:bg-border-default"
            >
              Cancel
            </button>
            <button
              onClick={p.save}
              className="rounded-md border border-border-default bg-green-700 px-3 py-1.5 text-body font-medium text-fg-on-emphasis hover:bg-green-600"
            >
              Update comment
            </button>
          </span>
        </div>
      </div>
    </section>
  );
}
