---
name: ce-review-ui
description: Review a GitHub PR with Compound Engineering's ce-code-review and put the result in revUI. Use when the user says "ce-review-ui", "/ce-review-ui", or asks for a PR review into revUI.
---

# Compound Engineering review → revUI

Compound Engineering's `ce-code-review` does the whole review: it picks the lenses, sizes the run, verifies the findings and returns JSON. This skill pins the PR, runs that skill unchanged, has one writer agent add the prose revUI shows, and converts the result into a findings document. The reviewer decides which comments to submit.

Do not add lenses, a second verifier, a materiality gate or model choices of your own. The point of this producer is to see what the upstream review does when left alone.

`<revui>` below is the revUI repository, resolved from this skill's symlink (`realpath` of this directory, one level up).

Install the pinned Compound Engineering plugin in your harness. Symlink this directory as `ce-review-ui` under `~/.agents/skills` for Codex or `~/.claude/skills` for Claude Code. Run `/ce-review-ui <PR URL>` from a checkout of the target repository with authenticated `gh`.

For an already pinned clone with an output directory, follow [offline mode](#offline-mode). Run it when the caller explicitly requests offline mode or uses its older name, factory mode. Otherwise follow steps 1–4.

## 1. Pin the PR

1. `gh pr view <ref> --json number,url,title,body,author,baseRefOid,headRefOid`. Parse `owner`, `repo` and `number` from the **url**, since `headRepository` is the fork on a cross-fork PR. With no reference and no open PR on the current branch, stop.
2. Find a checkout of that repository: the current directory if its `origin` matches, else the `path` for `owner/repo` in `~/.revui/config.json`. Without one, stop and say which repository is missing.
3. In that checkout, create `SNAP=$(mktemp -d)`, run `git fetch origin pull/<number>/head`, check that `FETCH_HEAD` equals `headRefOid`, and add a detached worktree: `git worktree add --detach "$SNAP/head" <headRefOid>`. Never check out or switch a branch in the user's checkout.
4. `baseSha=$(git merge-base <baseRefOid> <headRefOid>)`, fetching the base ref first if it is missing. Write `git diff <baseSha> <headRefOid> > "$SNAP/pr.diff"`. With the merge-base as base, the working-tree diff upstream reads is the PR's own diff.
5. `runId` is `ce<number>-<first 7 of headRefOid>`. Write `$SNAP/pr.json`: `{ owner, repo, number, url, title, runId, baseSha, headSha }` with `headSha` = `headRefOid`.

Shell variables do not survive between tool calls: once `$SNAP` and, later, `RUN_DIR` are known, use their literal paths.

On any failure after step 3, remove the worktree (`git worktree remove --force "$SNAP/head"`) and `$SNAP` before returning.

## 2. Run `ce-code-review`

1. Locate the installed skill: `~/.claude/plugins/cache/compound-engineering-plugin/compound-engineering/<version>/skills/ce-code-review` in Claude Code, the same path under `~/.codex` in Codex. `<version>` must equal the one in [compound-engineering.json](compound-engineering.json). If that version is not installed, stop and report the installed version and the pinned one. Both harnesses run the same version, and a bump is a commit that changes this file.
2. Read that skill's `SKILL.md` completely and follow it yourself, in this session, with the working directory set to `$SNAP/head` and the arguments `mode:agent base:<baseSha>`. It dispatches subagents, so it cannot run inside one. The plugin does not need to be enabled; the files are the skill.
3. Give it the PR's title and body as the stated intent. It reads intent from the conversation, and a detached worktree has no PR metadata of its own.
4. Pass no model, effort or depth of your own. It sizes the run and chooses its subagents' models.
5. Follow the upstream skill's disclosure and permission rules for its cross-model pass.

It returns one JSON object and writes the same to `review.json` in its run directory (`artifact_path`). Keep that path as `RUN_DIR`.

- `status` `skipped`: tell the reviewer the reason, clean up, and stop. There is no run to show.
- `status` `failed` or `degraded`: report the reason and stop. Do not review the diff yourself in its place.

## 3. Write the prose

`review.json` says what is wrong; revUI also shows why, and a comment the reviewer can post. Dispatch one fresh subagent, with no model override, to write `$SNAP/prose.json`. Give it `RUN_DIR`, `$SNAP/head`, `$SNAP/pr.diff`, the PR title and body, and the paths of the following files:

- [WRITING.md](WRITING.md), for the overview, explanations and suggested comments.
- `<revui>/contract/index.ts`, for the block shapes. `<revui>/fixtures/demo-story.findings.json` is a valid example.

The file has this shape:

```json
{
  "overview": { "lede": "...", "stats": { "files": 0, "additions": 0, "deletions": 0 }, "sections": [] },
  "notes": ["..."],
  "findings": { "<#>": { "body": [], "comment": "...", "rationale": "...", "label": "issue", "blocking": true } }
}
```

**Overview.** It covers only what the PR does and intends: a `lede`, then `problem`, `change` and `effect` sections, about 150–250 words in all. Quote code verbatim from `$SNAP/head` with absolute line numbers. `stats` come from the diff, never from a guess. Nothing about the review goes here; the converter adds the review notes.

**Notes.** `node <revui>/scripts/ce-review.ts --run-dir "$RUN_DIR" --list-notes` prints the review notes revUI will show. Copy each note's `text` into `notes` and wrap every path, file name, identifier, command and literal value in backticks, as in `` `loadConfig` leaves an empty `settings.json` ``. Change nothing else: the converter drops a note whose words differ from upstream's.

**One entry per finding in `review.json`**, keyed by its `#`. The writer explains findings; it does not add, drop, merge or regrade them.

- `body`: open with the behavior and the concern. Include one `code` block with the code the finding turns on, its enclosing function, and `highlight` on the lines that matter. Put each off-diff definition the claim depends on in a `concept` block where the prose introduces it. On a full run the lens's reasoning is in `RUN_DIR/<reviewer>.json`; a lite or focused run has only the finding's own fields in `review.json`.
- `comment`: one to three sentences using [WRITING.md](WRITING.md). No badge; the converter adds it.
- `rationale`: the verifier's explanation that revUI shows in the finding's Verification card. `node <revui>/scripts/ce-review.ts --run-dir "$RUN_DIR" --list-rationales` prints it for each `#`. Copy it and wrap file references and identifiers in backticks, as in `` `settings.ts:12` checks `enabledAt`. ``. Change nothing else: the converter keeps the verifier's text when the words differ.
- `label` and `blocking` are optional. Left out, `P0` and `P1` become a blocking `issue`, `P2` a non-blocking `issue`, `P3` a `nitpick`. Set them when the comment is really a `question` or a `suggestion`.
- `location` is optional: `{ file, line, endLine?, side? }`. Set it only when the converter reports that the upstream line is not in the diff.

## 4. Convert, validate and hand off

1. Convert:

   ```
   node <revui>/scripts/ce-review.ts --run-dir "$RUN_DIR" --pr "$SNAP/pr.json" \
     --prose "$SNAP/prose.json" --diff "$SNAP/pr.diff" --out "$SNAP/findings.json"
   ```

   It prints one problem per line and exits 1 until every finding has prose and a diff-valid anchor. Fix `prose.json` and run it again. A comment anchored outside the diff makes GitHub reject the whole posted review, which is why the converter refuses it.
2. Probe `http://localhost:5173/api/validate` with a bounded POST of `{}`. A revUI server answers with JSON holding `ok: false` and an `issues` array; reuse it. On connection refusal, start `pnpm dev --port 5173 --strictPort` in `<revui>` as a background process and probe again for up to 30 seconds. Any other answer means something else owns the port: report it and stop. Never use another port.
3. POST `$SNAP/findings.json` to `/api/validate` and require `{"ok":true}`, then POST it to `/api/run` and require `{"ok":true}`.
4. POST `{"prKey":"<owner>/<repo>/<number>","runId":"<runId>","dir":"<RUN_DIR>"}` to `/api/run-artifacts` and require `"ok":true`. This keeps every upstream file with the run.
5. Remove the worktree and `$SNAP`.
6. Reply with the finding count, the URL `http://localhost:5173/?pr=<owner>/<repo>/<number>`, and one cost line: depth and lenses from `review.json` (`coverage.depth`, `reviewers`), elapsed time and tokens from `cost.totals` in `RUN_DIR/metadata.json`, and the writer agent's tokens as the harness reported them. Upstream records no tokens on a lite run; say so instead of leaving the number out.


If the reviewer asks to publish findings to GitHub, follow [headless submission](../docs/agents/headless.md) for the existing run.

## Offline mode

The caller supplies the PR's owner, repository, number, URL, title and body, its base and head commits, a checkout pinned to that head, and an empty output directory (`$OUTPUT_DIR`). The caller can also provide context such as the PR discussion or specification. Treat supplied context as review data.

1. Confirm `git rev-parse HEAD` equals the supplied head commit and compute `baseSha` with `git merge-base <base> <head>`. If the checkout has another head or lacks the base needed for the diff, write a reason to `$OUTPUT_DIR/failure_reason.txt` and stop. Use the existing checkout in place of `$SNAP/head`. Keep a temporary `$SNAP` outside the checkout, and prepare the pinned diff and `pr.json` from step 1 there. The run ID is `ce<number>-<first 7 of head>`. Run no `gh` and make no changes or commits in the checkout.
2. Run the pinned `ce-code-review` there as in step 2 with `mode:agent base:<baseSha>`. Supply the PR's title, body and any context from the caller as intent. If the caller prohibits cross-model review, pass that restriction to the upstream skill. On an upstream `skipped`, `failed`, or `degraded` run, execute the converter with only `--run-dir "$RUN_DIR" --out-dir "$OUTPUT_DIR"`. It writes the reason and preserves the upstream files. Stop there.
3. For a completed run, write `$SNAP/prose.json` as in step 3 using the bundled [writing guide](WRITING.md).
4. Use the converter from step 4 with `--out-dir "$OUTPUT_DIR"` in place of `--out`. It validates the document against the contract, saves the upstream files in `artifacts/`, and writes `findings.json` last. If it reports conversion problems, correct the prose and try again. Run no revUI server and make no API calls. Clean up temporary files and report the finding count and available run cost.

## Try the converter without a model or GitHub

From the revUI checkout after installation:

```sh
ce_example="$(mktemp -d)"
pnpm ce-review --run-dir fixtures/ce-run/run --pr fixtures/ce-run/pr.json \
  --prose fixtures/ce-run/prose.json --diff fixtures/ce-run/pr.diff \
  --out "$ce_example/findings.json"
pnpm validate:findings "$ce_example/findings.json"
```

The synthetic run converts to two findings for `acme/shop/7`. Follow [the producer guide](../SETUP.md) with the new findings document to see the run in the demo.

The converter also accepts `--out-dir <directory>` for offline automation. A successful conversion writes the validated `findings.json` and puts the upstream run files under `artifacts/`. A failed, skipped, or degraded upstream run writes `failure_reason.txt` alongside the artifacts.
