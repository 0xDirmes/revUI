import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { zVerdictChanges, zVerdictsMap, type Verdict } from "../src/lib/schema";
import { writeJsonAtomic } from "./store";

async function readMap(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

// The caller holds the run lock. A null human edit explicitly returns a finding
// to pending, including when triage retries after an interrupted store.
export async function saveDecisions(dir: string, body: { changes?: unknown; verdicts?: unknown; proposed?: unknown }) {
  const storedFile = join(dir, "verdicts.json");
  const humanFile = join(dir, "human-decisions.json");
  const current = zVerdictsMap.parse(await readMap(storedFile));
  const human = zVerdictChanges.parse(await readMap(humanFile));
  let verdicts: Record<string, Verdict>;
  if (body.proposed) {
    const proposed = zVerdictsMap.parse(body.proposed);
    // Preserve decisions from older runs whose author was never recorded.
    verdicts = { ...zVerdictsMap.parse(body.verdicts), ...current };
    for (const id of Object.keys(human)) delete proposed[id];
    await writeJsonAtomic(join(dir, "proposed.json"), proposed);
  } else {
    const changes = body.changes
      ? zVerdictChanges.parse(body.changes)
      : {
          ...Object.fromEntries(Object.keys(current).map((id) => [id, null])),
          ...zVerdictsMap.parse(body.verdicts),
        };
    Object.assign(human, changes);
    await writeJsonAtomic(humanFile, human);
    verdicts = current;
  }
  for (const [id, value] of Object.entries(human)) {
    if (value) verdicts[id] = value;
    else delete verdicts[id];
  }
  await writeJsonAtomic(storedFile, verdicts);
}
