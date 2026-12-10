import { useEffect, useState } from "react";
import { inboxFeed } from "./inboxFeed";

// Ambient status for the home mark, polled from the inbox: how many reviews are
// ready but unopened. The PR you're currently viewing is excluded from the count
// (opening it clears it anyway, but this keeps the badge from flashing 1 on your
// own screen mid-open). The feed also delivers each repository as GitHub lists it.
export function useLiveSignals(currentPrKey?: string): { count: number } {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const unsubscribe = inboxFeed.subscribe((d) =>
      setCount(d.rows.filter((r) => r.pending && r.prKey !== currentPrKey).length),
    );
    inboxFeed.refresh();
    const t = window.setInterval(() => inboxFeed.refresh(), 10_000);
    return () => {
      unsubscribe();
      window.clearInterval(t);
    };
  }, [currentPrKey]);
  return { count };
}
