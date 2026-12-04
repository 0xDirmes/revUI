// One place that runs the `gh` CLI. Every server module shells out the same way:
// argv (never a command string, so no shell and no arg-mangling of comment text),
// a timeout so a stalled gh can't hang a request forever, a 10MB buffer. Two shapes
// — a plain call, and one that feeds a body on the child's stdin, because
// execFile's async `input` option is silently ignored (it's spawnSync-only), so a
// gh awaiting `--input -` would block until the timeout. That trap caused the
// original "Posting…" hang; keeping it in one module keeps it fixed everywhere.
import { execFile } from "node:child_process";

const MAX_BUFFER = 10 * 1024 * 1024;
const DEFAULT_TIMEOUT = 30_000;

export function gh(args: string[], opts: { cwd?: string; timeout?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "gh",
      args,
      { cwd: opts.cwd, timeout: opts.timeout ?? DEFAULT_TIMEOUT, maxBuffer: MAX_BUFFER },
      (err, stdout, stderr) => {
        if (err) {
          (err as any).stdout = stdout;
          (err as any).stderr = stderr;
          return reject(err);
        }
        resolve(stdout);
      },
    );
  });
}

// Same as gh(), but writes `body` to the child's stdin (for gh's `--input -`).
export function ghStdin(args: string[], body: string, opts: { timeout?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "gh",
      args,
      { timeout: opts.timeout ?? DEFAULT_TIMEOUT, maxBuffer: MAX_BUFFER },
      (err, stdout, stderr) => {
        if (err) {
          (err as any).stdout = stdout;
          (err as any).stderr = stderr;
          return reject(err);
        }
        resolve(stdout);
      },
    );
    child.stdin?.on("error", () => {}); // ignore EPIPE if gh exits before reading; the exec callback carries the real error
    child.stdin?.end(body);
  });
}

// The text to show for a failed gh call. On an HTTP error `gh api` prints only a
// generic line to stderr ("gh: Unprocessable Entity (HTTP 422)") and the response
// body, which holds GitHub's actual reason, to stdout. So read the body's
// `message` and `errors` too, and lead with any reason stderr doesn't already say.
export function ghErrorDetail(e: any): string {
  const stderr = String(e?.stderr ?? "").trim();
  const stdout = String(e?.stdout ?? "").trim();
  const reasons = bodyReasons(stdout).filter((r) => !stderr.includes(r));
  if (stderr) return reasons.length ? `${reasons.join("; ")} — ${stderr}` : stderr;
  if (reasons.length) return reasons.join("; ");
  return stdout || String(e?.message || e);
}

// GitHub's error body: { message, errors } where each error is a string (review
// rules), an object with a message (GraphQL, some REST), or a validation triple.
function bodyReasons(stdout: string): string[] {
  let body: any;
  try {
    body = JSON.parse(stdout);
  } catch {
    // not JSON, so no reasons
  }
  const errors: unknown[] = Array.isArray(body?.errors) ? body.errors : [];
  const reasons = [body?.message, ...errors.map(errorText)];
  return [...new Set(reasons.filter((r): r is string => typeof r === "string" && r.trim() !== ""))];
}

function errorText(err: any): unknown {
  if (typeof err === "string") return err;
  if (typeof err?.message === "string") return err.message;
  return [err?.resource, err?.field, err?.code].filter((s) => typeof s === "string").join(" ");
}
