# revUI

Start with the [README](README.md) and use the terms in the [glossary](GLOSSARY.md).

- Producers and the app meet at [the findings contract](contract/index.ts). Use [the producer guide](SETUP.md) and synthetic examples under `fixtures/`.
- To save decisions, preview a review or submit findings to GitHub, follow [headless submission](docs/agents/headless.md).
- The app uses [Vite middleware](server/revui-server.ts) for its local API. The browser calls it through [src/lib/api.ts](src/lib/api.ts). The server runs GitHub commands through [server/gh.ts](server/gh.ts).
- Use `pnpm install --frozen-lockfile` and `pnpm check`. Install Chromium once with `pnpm exec playwright install chromium`.
- Run `pnpm demo --port <port>` to test with synthetic data and simulated GitHub. Browser tests reserve ports 5198 and 5199.
- Set `REVUI_DIR` to an isolated location when running the server with test data. See [the store](docs/agents/revui-store.md).
