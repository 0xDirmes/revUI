import { Octicon } from "./Octicon";

// Top bar button that collapses and expands the review sidebar, like ⌘B.
export function SidebarToggle({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const name = collapsed ? "Show sidebar" : "Hide sidebar";
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={!collapsed}
      title={`${name} (⌘B)`}
      onClick={onToggle}
      className="-ml-1 shrink-0 rounded p-1.5 text-fg-muted transition-colors hover:bg-canvas-subtle hover:text-fg-emphasis"
    >
      <Octicon name="sidebar" />
    </button>
  );
}
