// Pure routing for the review keyboard shortcuts. Kept DOM-free so the routing
// and its guards (editable focus, held modifiers) are unit-testable. The listener
// in App wires the real KeyboardEvent and document.activeElement into these.
// Every shortcut yields to a focused text field except Cmd+B: it toggles the
// sidebar while the comment editor or the feedback box keeps its draft and focus.

export type ShortcutAction =
  | "accept"
  | "modify"
  | "omit"
  | "feedback"
  | "expand"
  | "next"
  | "prev"
  | "nextPr"
  | "prevPr"
  | "home"
  | "help"
  | "sidebar";

type KeyLike = { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean };
type ElementLike = { tagName?: string; isContentEditable?: boolean } | null;

// A focused text field owns the keystroke, so shortcuts must yield to typing.
export function isEditableTarget(el: ElementLike): boolean {
  if (!el) return false;
  return (
    el.tagName === "SELECT" || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable === true
  );
}

const MAP: Record<string, ShortcutAction> = {
  a: "accept",
  x: "omit",
  e: "modify",
  f: "feedback",
  d: "expand",
  j: "next",
  k: "prev",
  arrowright: "nextPr",
  arrowleft: "prevPr",
  h: "home",
  "?": "help",
};

// Cmd+B alone. Ctrl+B and any other held modifier stay with the browser.
function isSidebarToggle(e: KeyLike): boolean {
  return e.key.toLowerCase() === "b" && !!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
}

export function resolveShortcut(e: KeyLike, editableFocus: boolean): ShortcutAction | null {
  if (isSidebarToggle(e)) return "sidebar";
  if (editableFocus) return null;
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  return MAP[e.key.toLowerCase()] ?? null;
}
