// What the API's handlers share: the JSON reply, the request body, the PR key
// checks and the read of a run's findings document with its decisions.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseFindingsDoc } from "../contract";
import { zVerdictsMap } from "../src/lib/schema";

export const PR_KEY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/\d+$/; // owner/repo/number
const GH_SEGMENT = /^[A-Za-z0-9_.-]+$/; // owner / repo, re-checked before they reach gh's argv
export const okSegment = (s: string) => GH_SEGMENT.test(s) && s !== "." && s !== "..";

export const send = (res: any, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
};

export async function readBody(req: any): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

// Load a PR's findings doc (required — throws if missing/invalid, caller maps to
// 422) plus its verdicts (client value wins, else the persisted file, else empty).
// The retry/approve/submit handlers all open this way. Approve passes no client
// verdicts and gets the disk-only path for free.
export async function loadDocAndVerdicts(dir: string, bodyVerdicts?: unknown) {
  const doc = parseFindingsDoc(JSON.parse(await readFile(join(dir, "findings.json"), "utf8")));
  let verdicts;
  try {
    verdicts = zVerdictsMap.parse(bodyVerdicts ?? JSON.parse(await readFile(join(dir, "verdicts.json"), "utf8")));
  } catch {
    verdicts = {}; // nothing decided yet, or malformed
  }
  return { doc, verdicts };
}
