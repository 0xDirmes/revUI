// The omission feedback to show on an omitted finding's card, or null when there
// is none. Triage rules store a drafted reason as "Proposed: …"; the card drops
// that leading marker for display only, so the stored reason and the feedback
// form keep it.
export function omissionFeedback(reason: string | undefined): string | null {
  const text = reason?.replace(/^\s*proposed:\s*/i, "").trim();
  return text || null;
}
