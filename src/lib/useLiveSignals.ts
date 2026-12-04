import { useEffect, useState } from "react";
import { getInbox } from "./api";

// Ambient status for the home mark, polled from the inbox: how many reviews are
// ready but unopened. The PR you're currently viewing is excluded from the count
// (opening it clears it anyway, but this keeps the badge from flashing 1 on your
// own screen mid-open).
export function useLiveSignals(currentPrKey?: string): { count: number } {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const pull = () =>
      getInbox().then(
        (d) => {
          if (!alive) return;
          setCount(d.rows.filter((r) => r.pending && r.prKey !== currentPrKey).length);
        },
        () => {},
      );
    pull();
    const t = window.setInterval(pull, 10_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [currentPrKey]);
  return { count };
}
