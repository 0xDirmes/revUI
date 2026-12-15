// Swipe triage on a phone: a mostly-horizontal drag past the threshold decides
// the finding. Kept DOM-free so the thresholds are unit-testable.
export const SWIPE_THRESHOLD = 90;

export type SwipeIntent = "accept" | "omit" | null;

// Until the drag has a clear direction, neither scroll nor swipe owns it.
export function swipeAxis(dx: number, dy: number): "x" | "y" | null {
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "y";
}

export function swipeIntent(dx: number): SwipeIntent {
  if (dx >= SWIPE_THRESHOLD) return "accept";
  if (dx <= -SWIPE_THRESHOLD) return "omit";
  return null;
}
