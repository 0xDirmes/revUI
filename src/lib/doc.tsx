import { createContext, useContext } from "react";
import type { FindingsDoc } from "../types";

// ReviewSurface supplies the document for evidence links; standalone blocks
// render without a GitHub link.
const FindingsDocContext = createContext<FindingsDoc | null>(null);

export const FindingsDocProvider = FindingsDocContext.Provider;

export function useFindingsDoc(): FindingsDoc | null {
  return useContext(FindingsDocContext);
}
