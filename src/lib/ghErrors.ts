// GitHub intermittently rejects a well-formed reviews POST with a 400 "We
// received a malformed request from your client ... Please try resubmitting your
// request." It's a transient flake, not a payload bug — its own message says to
// retry, and a 400 creates no review, so a retry can't double-post. This matches
// only that signature; a 422 validation error (bad line/field) must NOT be
// retried (retrying won't fix it and it carries the real reason to surface).
const TRANSIENT_GH = /malformed request|please try resubmitting/i;

export function isTransientGhError(output: string): boolean {
  return TRANSIENT_GH.test(output);
}

// Run a gh invocation, retrying ONLY the transient-400 flake above. ENOENT
// (gh missing) and real validation errors throw immediately for the caller to
// surface. `run` is injected so the policy is unit-testable without spawning gh.
export async function withGhRetry(
  run: () => Promise<string>,
  opts: { attempts?: number; sleep?: (ms: number) => Promise<void>; onRetry?: (attempt: number) => void } = {},
): Promise<string> {
  const attempts = opts.attempts ?? 3;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (e: any) {
      const out = String(e?.stderr || e?.stdout || e?.message || e);
      if (attempt >= attempts || e?.code === "ENOENT" || !isTransientGhError(out)) throw e;
      opts.onRetry?.(attempt);
      await sleep(400 * attempt);
    }
  }
}
