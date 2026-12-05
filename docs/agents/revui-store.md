# The revUI store

revUI keeps reviews in `~/.revui` by default. Set `REVUI_DIR` before starting the app or running a lookup to choose a different directory. The demo and browser tests create their own isolated stores.

A pull request's directory is `<owner>/<repo>/<number>/`. It holds the current `findings.json`, reviewer verdicts, proposed decisions when supplied, and the delivery record of any submitted reviews. Earlier runs are kept under `runs/`. Files supplied with a run are stored under `artifacts/<runId>/`.

## Find the source of a posted comment

To open the PR in revUI, follow the revUI link in the GitHub review summary when present.

To identify the exact finding, copy the inline comment’s permalink. From a revUI checkout with access to the store that posted the review, run:

```sh
pnpm finding 'https://github.com/example/demo/pull/1#discussion_r42'
```

The command uses `gh` to read the comment and uses its revUI marker to retrieve the stored finding. Add `--full` to show the full write-ups or `--json` for the raw record. A comment from an older version without a marker is matched by commit and line.

For files outside a store, use `pnpm finding --findings <findings.json> <id>`. This also looks for an `artifacts/` folder next to the document.

## Read structured answers

These commands print JSON and read the store selected by `REVUI_DIR`:

```sh
node scripts/store-read.ts findings <owner>/<repo>/<number>
node scripts/store-read.ts pending <owner>/<repo>/<number> --run <runId>
```

`findings` reads a JSON array of comment bodies on stdin. It returns the stored finding and its write-ups for each body with a matching marker, or `null` for an unmatched body. `pending` returns findings with no submitted verdict in the current run, with any saved reviewer and proposed decisions. It exits unsuccessfully if the current run ID differs from the requested one.
