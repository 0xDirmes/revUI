import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { port: { type: "string", default: "5189" } } });
const port = Number(values.port);
if (!/^\d+$/.test(values.port) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("--port must be an integer from 1 to 65535.");
}

const temp = await mkdtemp(join(tmpdir(), "revui-demo-"));
process.env.REVUI_DIR = join(temp, "reviews");
process.env.REVUI_DRY_RUN = "1";
process.env.REVUI_COMMENT_PREFIX = "";
let server;
let closing;
let removing;
let shuttingDown = false;
const removeData = () => (removing ??= rm(temp, { recursive: true, force: true }));
function close() {
  shuttingDown = true;
  return (closing ??= (async () => {
    try {
      await server?.close();
    } finally {
      await removeData();
    }
  })());
}

try {
  // Dry run covers submissions only. Block external CLIs as well.
  const bin = join(temp, "bin");
  await mkdir(bin);
  for (const cli of ["git", "claude"]) {
    await writeFile(join(bin, cli), '#!/bin/sh\necho "External command disabled in the demo" >&2\nexit 1\n', {
      mode: 0o755,
    });
  }
  const githubStub = await readFile(new URL("./demo-gh.cjs", import.meta.url), "utf8");
  await writeFile(join(bin, "gh"), `#!${process.execPath}\n${githubStub}`, { mode: 0o755 });
  process.env.PATH = `${bin}:${process.env.PATH}`;

  // Import after installing the isolated environment: the API reads it at load time.
  const { createServer } = await import("vite");
  server = await createServer({
    cacheDir: join(temp, "vite-cache"),
    server: { host: "127.0.0.1", port, strictPort: true, open: false },
    // Vite also handles SIGTERM. Finish cleanup before it exits, but retain
    // the fixtures when Vite closes its bundles for a config-file restart.
    plugins: [{ name: "demo-cleanup", closeBundle: () => (shuttingDown ? removeData() : undefined) }],
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.prependOnceListener(signal, () => {
      void close().then(() => process.exit(0));
    });
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  const urls = [];
  for (const name of ["demo-story", "demo-empty"]) {
    const doc = JSON.parse(await readFile(new URL(`../fixtures/${name}.findings.json`, import.meta.url), "utf8"));
    const response = await fetch(`${origin}/api/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(doc),
    });
    if (!response.ok) throw new Error(`Could not load ${name}: ${await response.text()}`);
    urls.push(`${origin}/?pr=${doc.pr.owner}/${doc.pr.repo}/${doc.pr.number}&dryRun=1`);
  }
  console.log(
    `\nDisposable demo — no GitHub writes or model calls. Ctrl-C resets the data.\nData: ${temp}\nMixed findings: ${urls[0]}\nNo findings: ${urls[1]}`,
  );
} catch (error) {
  await close();
  throw error;
}
