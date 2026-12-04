import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createRevuiApi } from "./server/revui-server";

export default defineConfig({
  server: {
    // Fail loudly if :5173 is taken instead of silently drifting to 5174 — a
    // stale/zombie dev server squatting on the port would otherwise serve old
    // code while the real one moves, with no visible signal.
    strictPort: true,
    // Mermaid labels put review HTML in the DOM. revUI shows no remote images or
    // media of its own, so block them all: a review can't make the browser fetch
    // another host. script-src stays open: Vite's dev preamble is inline.
    headers: {
      "Content-Security-Policy": "img-src 'self' data: blob:; media-src 'none'; object-src 'none'; frame-src 'none'",
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "revui-api",
      configureServer(server) {
        server.middlewares.use(createRevuiApi());
      },
    },
  ],
});
