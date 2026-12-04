import type { Decision } from "../types";
import { DECISION_CLASS } from "../lib/verdict";
import { Octicon, type OcticonName } from "./Octicon";

const DECISION_ICON: Record<Decision, OcticonName> = {
  accept: "check-circle-fill",
  modify: "pencil",
  omit: "x-circle-fill",
};

// A finding's decision as an icon, or an empty circle while it is pending. The
// Finding row and the collapsed sidebar show the same one.
export function DecisionIcon({ decision, className = "" }: { decision?: Decision; className?: string }) {
  return (
    <span
      className={`${className} ${decision ? DECISION_CLASS[decision] : "text-decision-pending"}`}
      title={decision ?? "pending"}
    >
      <Octicon name={decision ? DECISION_ICON[decision] : "circle"} className="h-4 w-4" />
    </span>
  );
}
