import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temp = await mkdtemp(join(tmpdir(), "revui-browser-"));
process.env.REVUI_DIR = join(temp, "reviews");
process.env.REVUI_DRY_RUN = "1";
// Dry run only covers reviews. Block external CLIs too, including agent commands.
const bin = join(temp, "bin");
await mkdir(bin);
for (const cli of ["gh", "claude", "git"]) {
  await writeFile(join(bin, cli), '#!/bin/sh\necho "External CLI disabled in browser tests" >&2\nexit 1\n', {
    mode: 0o755,
  });
}
process.env.PATH = `${bin}:${process.env.PATH}`;
const { createServer } = await import("vite");
const server = await createServer({ server: { host: "127.0.0.1", port: 5198, strictPort: true } });
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await server.close();
    await rm(temp, { recursive: true, force: true });
    process.exit(0);
  });
await server.listen();
