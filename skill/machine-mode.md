# Machine mode: a headless review for the factory

Use when no human is in the session and no revUI server runs: a software factory, a CI job, or `claude -p`. The pass is the same review as [SKILL.md](SKILL.md). Only the input, the output, and the steps that wait on a person or a server change. Everything this file does not replace still applies, including the post-fix rules in [post-fix-review.md](post-fix-review.md).

## Inputs

The caller passes these in the prompt. Missing required inputs fail the run.

| Input | Required | Meaning |
|---|---|---|
| PR | yes | Number or URL. The working directory is a clone of the PR's base repo with `gh` read access. |
| `out` | yes | Absolute path for `findings.json`. Its folder also receives `artifacts/`. |
| intensity | no | `low`, `medium` or `high` per [intensity.md](intensity.md). Default `low`. |
| `expectHead` | no | The head SHA the caller wants reviewed. If the PR head differs, fail before fan-out. |
| `prior` | no | A previous run's `findings.json` and `artifacts/` folder. When present, run [post-fix-review.md](post-fix-review.md). |
| parent skill | no | The `jordi-review` skill folder. Default: the installed copy at `~/.claude/skills/jordi-review` or `~/.agents/skills/jordi-review`. |

`<revui>` is the folder that holds this file's `skill/` folder. Resolve every revUI path from it, never from a symlink in a home folder.

## What replaces each human or server step

| Interactive step | Machine mode |
|---|---|
| routing.md: Fable setup, Conductor tab dispatch, Astra follow-up | Skip. The session that reads this file is the coordinator and runs the producer directly. It dispatches finders and the verifier itself and never opens a Conductor tab or a nested `claude`/`codex` session. |
| routing.md: OpenUsage admission | The launcher checks allowance once, before starting the session, and holds when a required limit is at or below its reserve. Inside the session, do not poll. In CI there is no OpenUsage, so `--max-budget-usd` and the runner's concurrency bound the spend. |
| Step 1: automated-PR stop | Still decide it. On a skip, write a valid document with no findings and an overview whose lede states the skip and its reason. |
| Step 2: lint and typecheck against `headPath` | Run them only if the snapshot already has its dependencies. Never install. Record `not run: no dependencies` as a coverage gap in the ledger and in the "Checks and limits" concept; the factory's CI job runs the full suite on the same SHA. `conventions.py` comes from the parent skill folder. |
| Step 3: praise hunt and "what Jordi ruled out" | Drop the praise line from every brief; the reader is a triage agent. The only ruled-out context is what the PR body states. |
| Step 7′: probe or start a revUI server on 5173 | Skip. Never probe, start, or call any localhost port. |
| Step 7′: `POST /api/validate` | `node <revui>/contract/validate.ts <out> --head <headSha>`, or `pnpm validate:findings <out> --head <headSha>` from `<revui>`. Fix every issue and rerun until it exits 0. `--head` also requires version `0.2` and an `overview`, the checks publication used to make. |
| Step 7′: `POST /api/run` | Skip. Never write to `~/.revui`. Write `<out>.tmp` with the native file tool, validate it, then `mv` it onto `<out>`. |
| Step 7′: tell Jordi the URL | End with one line: `REVIEW_OK <out> findings=<n> blocking=<n> head=<headSha>`. On any failure, write nothing at `<out>` and end with `REVIEW_FAILED <reason>`. |
| Step 9: ledger and snapshot cleanup | Write the ledger as usual, copy `ledger.md`, `tools/`, `verifier.md` and every role artifact to `<dirname out>/artifacts/` instead of POSTing to `/api/run-artifacts`, then clean the snapshot. |
| post-fix-review.md: publish only when new findings need triage | Always write `<out>`. It holds the new findings only. Put the resolution table in `<dirname out>/artifacts/review-report.md`. |

The parent's walk, posting, and tone-file updates already do not apply to this producer. In machine mode the session also never runs `gh api` with a write method, `gh pr review`, `gh pr comment`, `curl`, or `pnpm dev`.

## Failure is loud

A machine run has no one to notice a quiet gap. These end the run with `REVIEW_FAILED`, never with a partial `findings.json`:

- a lens the harness cannot dispatch with its named agent or seed prompt (the parent's completion barrier),
- a verifier batch that cannot run, when a must-fix candidate survived the gate,
- a validator that still exits non-zero after fixes.

A `claude -p` session exits 0 even when the review failed, so the caller gates on the validator, not on the session: `pnpm validate:findings <out> --head <sha>` exits 0 only for a complete, pinned run.
