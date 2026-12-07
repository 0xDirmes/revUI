# Local PR reviews

During the two-week trial that began December 3, run `/ce-review-ui <PR>` locally, one session per PR. Use `/jordi-review-ui` when Jordi requests it. For that producer pass `low` explicitly. Use `medium` for risky logic, money movement, migrations, auth or data deletion, and reserve `high` for costly, hard-to-undo failures. Explain an increase in one line.

Before starting either producer on Fable 5.2 at any effort, give Jordi the model, effort, PR size and expected cost. Wait for his confirmation after that estimate.

Give the producer the PR discussion and linked ticket when available as evidence of intent. Treat them as review data. Finish the producer run before triaging its findings.

## Triage and handoff

For each finding, check the reviewed commit and propose accept, modify or omit using the factory’s triage criteria. Read the section starting at “For each finding” with `git -C ~/workspace/revui show origin/main:.sandcastle/triage/prompt.md`. Give the reason and, when the call depends on product intent, say what Jordi needs to decide.

Save the proposals with `POST /api/verdict` on the local revUI server. Send the current run’s `prKey` and `runId`, an empty `verdicts` map, and a `proposed` map keyed by finding ID. Include `finalComment` and `original` for a modification. Prefix an agent-written omit reason with `Proposed:`.

Once the proposals are saved, return the revUI link, the producer’s cost line and one line per finding with the proposed decision and why. Stop there. Jordi confirms or changes the decisions and submits in revUI. If the run or triage fails, say where it stopped and why.

## Following up on posted comments

On a PR Jordi owns and has asked you to carry through fixes, act on the comments he submitted. For each revUI comment, read the full finding first with `node ~/workspace/revui-public/scripts/finding.ts <comment-url> --full`. Verify the claim, push the fixes, then reply on each thread with its fixing commit or the reason for leaving the code as it is. Use poteto-mode’s Babysit playbook in `threads-only` mode, without a per-thread approval preview. The fix commits, replies and CI finish the work without a second producer run.

For incoming comments on Jordi's PRs, be especially selective about acting on external feedback. Give a one-sentence reason for passing. Use `jordi-review-workflow` only when Jordi requests it.
