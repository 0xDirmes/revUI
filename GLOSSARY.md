# revUI

revUI is where the reviewer turns an AI code review into a review they are willing to sign. A producer proposes findings for a pull request; the reviewer decides each one; revUI posts the result to GitHub as one review.

## People and agents

**Consumer**:
Whoever triages a run: the reviewer in revUI, or an agent.
_Avoid_: Reviewer (for an agent that triages), triager

**Reviewer**:
The human consumer, who puts their name on the posted review.
_Avoid_: Operator, user

**Producer**:
Whatever examines a pull request and writes a run's findings document: a review skill. revUI never reviews code itself.
_Avoid_: Reviewer (for whatever examines the pull request), review skill, wrapper

**Lens**:
One independent angle from which a producer examines a pull request, such as patterns or correctness.
_Avoid_: Reviewer (for an agent), finder

**Verifier**:
The agent that checks each candidate finding against quoted code and gives it a verification verdict.
_Avoid_: Checker, validator

**Intensity**:
How much effort a producer spends on a run: low, medium or high.
_Avoid_: Level, depth

## A review in revUI

**Run**:
One execution of a producer against one pinned revision of a pull request, with everything recorded against it: its findings document, the decisions and the posted review. A new run replaces the pull request's current run, and earlier runs are archived.
_Avoid_: Generation, job, pass, round

**Findings document**:
Everything a producer writes for one run: the overview and the findings.
_Avoid_: Report, findings file

**Contract**:
The shape every findings document must have. It is the only thing producers and revUI share.
_Avoid_: Schema, spec, format

**Overview**:
The pull request's narrative, shown before any finding: Problem, Change, Effect and Review summary.
_Avoid_: Story, summary, description

**Review notes**:
One-line entries after the overview's Review summary for what a producer reports that is not a finding to triage: the run itself, pre-existing defects, residual risks, testing gaps, deployment notes and findings the verifier rejected.
_Avoid_: Advisory, soft findings

**Stale**:
Said of a run whose pull request gained commits after the revision it reviewed.
_Avoid_: Outdated, out of date

## Findings

**Finding**:
One claim a producer makes about a pull request, anchored to a location, with its evidence, verification and suggested comment.
_Avoid_: Issue, comment, item

**Primary evidence**:
The verbatim code the finding's claim is about.
_Avoid_: Snippet

**Supporting evidence**:
Verbatim code outside the diff that the claim depends on, such as a definition or a call site.
_Avoid_: Context, references

**Concept**:
An expandable explanation of one term a finding leans on, placed where the explanation introduces it.
_Avoid_: Tooltip, footnote

**Verification verdict**:
The verifier's call on a finding: confirmed, partial or inconclusive. A finding no verifier checked is unverified.
_Avoid_: Verdict (alone), status

**Severity**:
How much a finding matters: must-fix, should-consider or nit.
_Avoid_: Priority, impact

**Pullpo label**:
The conventional-comment category of a finding or comment: praise, nitpick, suggestion, todo, issue or question.
_Avoid_: Label (alone), type, kind

**Blocking**:
Whether an issue-labelled comment must be resolved before the pull request merges.
_Avoid_: Required, critical

**Change kind**:
What a finding's file is: code, tests, or docs and other files.
_Avoid_: Kind (alone), file type

**Comment-cleanup finding**:
A finding that proposes rewriting a code comment, shown as before and after rather than as a defect.
_Avoid_: Comment finding

## Triage

**Triage**:
A consumer deciding what happens to each finding of a run. It ends in decisions.
_Avoid_: Review (for this act)

**Decision**:
A consumer's call on what to post for one finding: accept, modify or omit.
_Avoid_: Verdict, status

**Accept**:
Post the suggested comment as the producer wrote it.

**Modify**:
Post the finding with the consumer's own wording or Pullpo label.
_Avoid_: Edit, rewrite

**Omit**:
Do not post the finding.
_Avoid_: Reject, skip, dismiss

**Pending**:
Said of a finding with no decision yet.
_Avoid_: Undecided, open

**Proposed decision**:
A decision an agent pre-fills for the reviewer to confirm or change.
_Avoid_: Auto-decision, recommendation

**Suggested comment**:
The GitHub comment the producer proposes for a finding.
_Avoid_: Draft comment, proposed comment

**Final comment**:
The comment that will be posted for a modified finding.
_Avoid_: Edited comment

**Tone delta**:
The difference between a suggested comment and the consumer's final comment, kept as a signal for how producers should write.
_Avoid_: Edit, diff, correction

## Posting

**Submit**:
The consumer's single action that ends triage and sends the posted review to GitHub. A producer never submits; it finishes a run. A run can be submitted again: a later submit posts only the findings decided since, pinned to the reviewed commit, and is refused when nothing new was decided.
_Avoid_: Publish, post (for the whole review), send

**Posted review**:
The single GitHub review a submit creates, either Comment or Approve. Its body links the run and lists the omitted lines.
_Avoid_: GitHub review, submission

**Posted comment**:
One inline comment of a posted review, traceable back to its finding.

**Omitted line**:
One line of a posted review's body for an omitted finding: its title, location and the consumer's reason. An omitted finding has no posted comment, so this line is how the pull request shows it was found. A submit with nothing to post still posts a review: its body alone.

**Dry run**:
A submit that is simulated and reaches nothing on GitHub.
_Avoid_: Test submit, fake post

## Inbox

**Inbox**:
The list of pull requests the reviewer may want to triage, each with its review state.
_Avoid_: Dashboard, home

**Review state**:
Where a pull request stands in the inbox: unreviewed, unread, triaging, done or clean.

**Unreviewed**:
No producer has finished a run for the pull request.

**Unread**:
A run exists that the reviewer has not opened.

**Triaging**:
The reviewer has opened the run and some findings are still pending.

**Done**:
Every finding of the run has a decision.

**Clean**:
The run has no findings.

**Stack**:
Pull requests chained by branch, each one based on the previous one's head branch.
_Avoid_: Chain, series
