import type { PullpoLabel } from "../types";
import { LABEL_COLORS, labelText } from "../lib/labels";

export function Badge({
  label,
  blocking,
  size = "sm",
}: {
  label: PullpoLabel;
  blocking?: boolean | null;
  size?: "sm" | "xs";
}) {
  const color = LABEL_COLORS[label];
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border text-small font-medium leading-[18px] ${
        size === "xs" ? "px-1.5" : "px-2"
      }`}
      style={{ color: `var(--label-${label}, ${color})`, borderColor: `${color}66`, backgroundColor: `${color}1f` }}
    >
      {labelText(label, blocking)}
    </span>
  );
}
