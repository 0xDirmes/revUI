import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { transformSync } from "esbuild";

// Node strips TypeScript, but JSX needs compilation. esbuild (already Vite's
// compiler) lets node tests render the actual components without a second
// test runner.
export async function importTsx<T>(url: URL): Promise<T> {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith(".") && context.parentURL) {
        for (const ext of [".ts", ".tsx"]) {
          const candidate = new URL(specifier + ext, context.parentURL);
          if (existsSync(candidate)) return nextResolve(candidate.href, context);
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.endsWith(".tsx")) {
        const { code } = transformSync(readFileSync(new URL(url), "utf8"), {
          loader: "tsx",
          jsx: "automatic",
          format: "esm",
        });
        return { format: "module", source: code, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  try {
    return (await import(url.href)) as T;
  } finally {
    hooks.deregister();
  }
}
