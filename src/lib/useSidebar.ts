import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { parseSidebarCollapsed, SIDEBAR_KEY, storedSidebar } from "./sidebar";

function read(): boolean {
  try {
    return parseSidebarCollapsed(window.localStorage.getItem(SIDEBAR_KEY));
  } catch {
    return false;
  }
}

function write(collapsed: boolean) {
  try {
    const value = storedSidebar(collapsed);
    if (value === null) window.localStorage.removeItem(SIDEBAR_KEY);
    else window.localStorage.setItem(SIDEBAR_KEY, value);
  } catch {
    // Private mode or a full store: the choice still holds for this page.
  }
}

// The review sidebar's collapsed state. The stored choice is read in the state
// initializer, so the review never paints the other state first, and every
// change is written back so it holds across findings, PRs and reloads.
export function useSidebarCollapsed(): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [collapsed, setCollapsed] = useState(read);
  useEffect(() => write(collapsed), [collapsed]);
  return [collapsed, setCollapsed];
}
