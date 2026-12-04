import type { Decision } from "../types";

// Text color per decision. The --color-decision-* tokens live in src/index.css
// and follow the theme.
export const DECISION_CLASS: Record<Decision, string> = {
  accept: "text-decision-accept",
  modify: "text-decision-modify",
  omit: "text-decision-omit",
};
