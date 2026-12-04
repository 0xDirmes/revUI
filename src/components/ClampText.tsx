import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

const LINE_EM = 1.65;

// Clamp to N lines; reveal the toggle only when the content actually overflows,
// and by more than the toggle row itself would take (else just show it all).
export function ClampText({ lines = 5, children }: { lines?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [clamped, setClamped] = useState(true);
  const [overflow, setOverflow] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const em = parseFloat(getComputedStyle(el).fontSize);
    const hidden = el.scrollHeight - lines * LINE_EM * em;
    const toggleRow = LINE_EM * em + 6; // the button's line plus its mt-1.5
    setOverflow(hidden > toggleRow);
  }, [children, lines]);

  const clamp = clamped && overflow;
  return (
    <>
      <div ref={ref} style={clamp ? { maxHeight: `${(lines * LINE_EM).toFixed(2)}em`, overflow: "hidden" } : undefined}>
        {children}
      </div>
      {overflow && (
        <button onClick={() => setClamped((c) => !c)} className="mt-1.5 text-small text-blue-400 hover:underline">
          {clamped ? "show more" : "show less"}
        </button>
      )}
    </>
  );
}
