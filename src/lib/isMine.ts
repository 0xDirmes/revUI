export type Person = { login?: string };
type Candidate = { number: number; author?: Person; assignees?: Person[]; reviewRequests?: Person[] };

// In repos I don't own, a PR is mine to act on if I opened it, it's assigned to me,
// my review is requested, or I already reviewed it locally. Team review requests
// carry no login, so they don't match: telling which teams I'm on is another gh call.
export function isMine(p: Candidate, login: string | null, reviewed: Set<number>): boolean {
  const me = (x: Person) => x.login === login;
  return (
    (login != null && (p.author?.login === login || (p.assignees ?? []).some(me))) ||
    isRequested(p, login) ||
    reviewed.has(p.number)
  );
}

// My review is requested by login, which the inbox labels on the row.
export function isRequested(p: Candidate, login: string | null): boolean {
  return login != null && (p.reviewRequests ?? []).some((x) => x.login === login);
}
