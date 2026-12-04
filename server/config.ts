import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { REVUI_DIR } from "./store";
import { zRevuiConfig, type RevuiConfig } from "../src/lib/schema";

let lastLoggedConfigError: string | undefined;

export async function readConfig(): Promise<
  { state: "absent" | "malformed"; reason?: string } | { state: "ok"; config: RevuiConfig }
> {
  let raw: string;
  try {
    raw = await readFile(join(REVUI_DIR, "config.json"), "utf8");
  } catch (e: any) {
    if (e?.code === "ENOENT") return { state: "absent" };
    return { state: "malformed" }; // unreadable (permissions etc.), treat like a broken file, not "no config"
  }
  try {
    const config = zRevuiConfig.parse(JSON.parse(raw));
    lastLoggedConfigError = undefined; // a repaired file re-logs if it breaks again
    return { state: "ok", config };
  } catch (e: any) {
    // Log the reason: a repo key that isn't canonical `owner/repo` now fails the
    // whole read, and silently degrading to "unconfigured" would make that a
    // mystery. The state stays "malformed" — callers already fail closed on it.
    const reason = String(e?.issues?.[0]?.message ?? e?.message ?? e).trim();
    if (reason !== lastLoggedConfigError) {
      lastLoggedConfigError = reason;
      console.error("[revui] ~/.revui/config.json could not be parsed:", reason);
    }
    return { state: "malformed", reason };
  }
}
