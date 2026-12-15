import { useRef, useState, type TouchEvent } from "react";
import { swipeAxis, swipeIntent, SWIPE_THRESHOLD, type SwipeIntent } from "./swipe";

// Controls and sideways-scrolling code keep their own touches.
const OWN_TOUCH = "textarea, input, select, button, a, pre, [data-no-swipe]";

// Drag a card sideways; let go past the threshold to decide it.
export function useSwipe(enabled: boolean, onDecide: (intent: NonNullable<SwipeIntent>) => void) {
  const start = useRef<{ x: number; y: number; axis: "x" | "y" | null } | null>(null);
  const [dx, setDx] = useState(0);
  const handlers = {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0];
      start.current =
        enabled && e.touches.length === 1 && !(e.target as Element).closest(OWN_TOUCH)
          ? { x: t.clientX, y: t.clientY, axis: null }
          : null;
    },
    onTouchMove(e: TouchEvent) {
      const s = start.current;
      if (!s) return;
      const t = e.touches[0];
      s.axis ??= swipeAxis(t.clientX - s.x, t.clientY - s.y);
      if (s.axis === "x") setDx(t.clientX - s.x);
    },
    onTouchEnd() {
      const intent = start.current?.axis === "x" ? swipeIntent(dx) : null;
      start.current = null;
      setDx(0);
      if (intent) onDecide(intent);
    },
    onTouchCancel() {
      start.current = null;
      setDx(0);
    },
  };
  return { dx, progress: Math.min(1, Math.abs(dx) / SWIPE_THRESHOLD), handlers };
}
