// Whether the review sidebar is collapsed to its strip of decision icons. The
// reviewer's choice is stored under SIDEBAR_KEY in localStorage: "collapsed"
// when collapsed, and no key at all when expanded.
export const SIDEBAR_KEY = "revui.sidebar";

// Nothing stored, or anything unknown, is the expanded sidebar.
export function parseSidebarCollapsed(stored: string | null | undefined): boolean {
  return stored === "collapsed";
}

// The value to store, or null to remove the key.
export function storedSidebar(collapsed: boolean): string | null {
  return collapsed ? "collapsed" : null;
}
