# Connect a producer to revUI

A producer reviews a pull request and publishes a `findings.json` document to a running revUI server. Producers can use any language or model. The [contract](contract/index.ts) defines the document. [This example](fixtures/demo-story.findings.json) shows a review with an overview and three findings.

## Try the producer interface with synthetic findings

Start the demo in one terminal:

```sh
pnpm demo --port 5189
```

From the checkout in a second terminal, validate and publish the example:

```sh
pnpm validate:findings fixtures/demo.findings.json
curl --fail-with-body -sS -X POST http://127.0.0.1:5189/api/validate \
  -H 'content-type: application/json' --data-binary @fixtures/demo.findings.json
curl --fail-with-body -sS -X POST http://127.0.0.1:5189/api/run \
  -H 'content-type: application/json' --data-binary @fixtures/demo.findings.json
```

Each request returns JSON with `"ok": true`. Open `http://127.0.0.1:5189/?pr=example/demo/1` to see the replacement run. This uses the demo's disposable store and simulated submission.

## Adapt an existing producer

1. Start revUI with `pnpm dev` and make sure the producer can reach `http://localhost:5173`.
2. Resolve the pull request's owner, repository, number, title, and URL with `gh pr view`. Review an immutable snapshot and set `baseSha` and `headSha` to the commits actually reviewed. Generate a unique `runId` for the run.
3. Map the review into [the contract](contract/index.ts). Provide an overview even for a review with no findings. Use problem, change, and effect sections to explain the pull request. Include code and supporting context, distinguish verified findings from uncertain ones, and write each suggested comment so it can be posted directly.
4. Anchor each finding in the GitHub pull request diff. `location.line` and optional `endLine` are absolute file lines on the named `LEFT` or `RIGHT` side. A range must stay within one hunk on one side. Check each anchor against `gh pr diff`, including the full range for a GitHub suggestion.
5. Write the document to a temporary file. Call `POST /api/validate` at the running server and fix any reported issues, then call `POST /api/run` with the valid document. Use the same requests as in the example with your file and port 5173. Publishing a different run for the same pull request archives the earlier run and starts a new set of decisions.
6. After the server accepts the run, print `http://localhost:5173/?pr=<owner>/<repo>/<number>`. The reviewer follows that link and submits from revUI.

The inbox includes repositories with saved reviews and repositories listed in `config.json` under the [store directory](docs/agents/revui-store.md). A clone path is optional for review and submission.

The optional [Compound Engineering producer](skill-ce/SKILL.md) illustrates how to pin a PR, convert structured output, validate the result, and hand off to revUI.
