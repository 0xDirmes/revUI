import { useEffect, useRef } from "react";
import { Octicon } from "./Octicon";

// Greyed-out discoverability strip pinned to the bottom of the detail pane.
// Navigation stays here; Verdict keys live in the Verdict group. The ? help
// dialog lists all keys, including those used while editing. An optional third
// entry is the longer label the help dialog shows.
type Shortcut = [key: string, label: string, helpLabel?: string];
const FINDING_ACTIONS: Shortcut[] = [
  ["A", "accept"],
  ["X", "omit"],
  ["E", "edit"],
  ["F", "omit with feedback"],
];
const NAVIGATION: Shortcut[] = [
  ["D", "toggle details"],
  ["⌘B", "sidebar", "show or hide sidebar"],
  ["J", "next"],
  ["K", "prev"],
  ["H", "home"],
  ["←", "prev PR"],
  ["→", "next PR"],
];
const ACTIONS = [...FINDING_ACTIONS, ...NAVIGATION];
const BOX: [string, string][] = [
  ["Enter", "submit"],
  ["Esc", "cancel"],
];

function Hint({ k, label }: { k: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <kbd className="rounded bg-canvas-hover px-1.5 py-0.5 font-mono text-meta text-fg-muted">{k}</kbd>
      <span>{label}</span>
    </span>
  );
}

export function ShortcutBar() {
  return (
    <div className="flex shrink-0 justify-end gap-x-4 bg-canvas px-6 py-1.5 text-small text-fg-subtle">
      {NAVIGATION.map(([k, label]) => (
        <Hint key={k} k={k} label={label} />
      ))}
      <Hint k="?" label="shortcuts" />
    </div>
  );
}

function Row({ k, label }: { k: string; label: string }) {
  return (
    <div className="flex items-center justify-between gap-6 py-1">
      <span className="text-fg-secondary">{label}</span>
      <kbd className="rounded bg-canvas-hover px-2 py-0.5 font-mono text-meta text-fg-default">{k}</kbd>
    </div>
  );
}

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Focus the dialog itself, not its first button, so the close X doesn't open
  // with a focus ring.
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.focus();
  }, []);
  return (
    // stopPropagation keeps review shortcuts inert while the dialog is open; Esc
    // closes it natively, and so do ? and a backdrop click.
    <dialog
      ref={dialog}
      aria-label="Keyboard shortcuts"
      tabIndex={-1}
      onCancel={onClose}
      onClick={onClose}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "?") onClose();
      }}
      className="m-auto w-full max-w-sm bg-transparent p-0 text-fg-emphasis outline-none backdrop:bg-black/60"
    >
      <div
        className="rounded-xl border border-border-default bg-canvas-subtle p-5 text-body shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="text-body font-semibold text-fg-emphasis">Keyboard shortcuts</div>
          <button
            aria-label="Close"
            onClick={onClose}
            className="rounded px-1.5 text-body leading-none text-fg-muted hover:bg-canvas-hover hover:text-fg-default"
          >
            <Octicon name="x" />
          </button>
        </div>
        {ACTIONS.map(([k, label, helpLabel]) => (
          <Row key={k} k={k} label={helpLabel ?? label} />
        ))}
        <div className="mb-1 mt-3 text-small uppercase tracking-wide text-fg-subtle">
          While editing a comment or feedback
        </div>
        {BOX.map(([k, label]) => (
          <Row key={k} k={k} label={label} />
        ))}
        <div className="mt-3 border-t border-border-default pt-2">
          <Row k="?" label="show or hide this list" />
        </div>
      </div>
    </dialog>
  );
}
