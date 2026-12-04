import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// Expand-all broadcast: the E shortcut flips every collapsible in the current
// finding at once. A version counter (not a bare boolean) so pressing E again
// re-broadcasts the same target state and re-syncs anything toggled since.
export type ExpandSignal = { version: number; open: boolean };

const ExpandContext = createContext<ExpandSignal>({ version: 0, open: false });

export function ExpandProvider({ signal, children }: { signal: ExpandSignal; children: ReactNode }) {
  return <ExpandContext.Provider value={signal}>{children}</ExpandContext.Provider>;
}

// Collapsible open-state that follows the broadcast but stays independently
// toggleable afterward: it only re-syncs when the version changes, so a manual
// toggle sticks until the next E.
export function useExpandable(defaultOpen = false) {
  const signal = useContext(ExpandContext);
  const [open, setOpen] = useState(defaultOpen);
  const seen = useRef(signal.version);
  useEffect(() => {
    if (signal.version !== seen.current) {
      seen.current = signal.version;
      setOpen(signal.open);
    }
  }, [signal]);
  return [open, setOpen] as const;
}
