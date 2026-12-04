# Demo mode

`pnpm demo` starts a disposable RevUI with synthetic reviews. It needs no GitHub login, no `~/.revui`, and no model calls, so it runs the same on a laptop and on a CI runner. Use it whenever a task needs the running app.

```bash
pnpm demo --port 5181        # default port 5189
```

The process prints three lines when it is ready:

```text
Data: /tmp/.../revui-demo-XXXXXX
Mixed findings: http://127.0.0.1:5181/?pr=example/demo/1&dryRun=1
No findings: http://127.0.0.1:5181/?pr=example/demo/2&dryRun=1
```

Ctrl-C or `SIGTERM` stops Vite and deletes the `Data:` directory.

## What `scripts/demo.mjs` fakes

| Real dependency | In the demo |
|---|---|
| `~/.revui` store | `REVUI_DIR` is a fresh `mkdtemp` directory, deleted on exit. |
| Posting to GitHub | `REVUI_DRY_RUN=1`. `/api/submit` logs the payload and posts nothing, whatever the client sends. |
| `gh` | `scripts/demo-gh.cjs`, first on `PATH`. It answers only `gh api repos/example/demo/pulls/{1,2}` (open, head SHA from the fixture) and that PR's review list (empty). Every other call exits 1. |
| `git`, `claude` | Stubs on `PATH` that exit 1. |
| A producer run | The demo POSTs two fixtures to `/api/run`, the same route the producer skill uses. |
| Comment prefix | `REVUI_COMMENT_PREFIX` is empty. |

## Fixtures

- `fixtures/demo-story.findings.json` is PR `example/demo/1`, "Add configurable retry limits". It has an overview story and three findings: F1 blocking issue, F2 non-blocking issue, and F3 nitpick, all on `src/retry.ts`.
- `fixtures/demo-empty.findings.json` is PR `example/demo/2` with no findings. Use it for the approve path.
- `fixtures/demo.findings.json` (v0.2) also targets `example/demo/1`. Publish it over the story with `curl -X POST http://127.0.0.1:5181/api/run -H 'content-type: application/json' --data @fixtures/demo.findings.json`. The route archives the previous run into `runs/`.
- `fixtures/legacy.findings.json` and `fixtures/broken.findings.json` are v0.1. `/api/run` refuses them with 422. Check them with `/api/validate` instead.
- Approve and submit call the `gh` stub, which knows only `example/demo` PRs 1 and 2. Keep those numbers when you publish your own fixture.

## What the demo cannot show

- The inbox at `/` has no rows. It lists PRs through `gh pr list`, which the stub refuses, so the page shows the "GitHub is unreachable" banner.
- PR line counts never load. `/api/pr-change-stats` returns 500.
- Each PR accepts one submission per run. A second submit returns `idempotent: true`. Restart the demo for a clean store.
