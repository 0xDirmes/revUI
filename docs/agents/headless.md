# Submit findings without a browser

Use the [local revUI server](../../README.md#review-a-github-pull-request) at `http://localhost:5173`. Send JSON. Include `prKey` and `runId` in every POST.

1. **Load** `GET /api/findings?pr=owner/repo/number`. Verify the PR and reviewed commit (`doc.headSha`). Use the returned `prKey` and `doc.runId`. If `posted` exists, check `posted.decided` for findings already submitted.
2. **Save** only the reviewer's changes with `POST /api/verdict`. Add `"changes":{"F1":{"decision":"accept"}}` to accept one suggested comment. For `modify`, include `finalComment` and `original`. An `omit` reason can appear on GitHub. Require `ok: true`, then reload and check the full `verdicts` map.
3. **Preview** with `POST /api/submit`. Send `event: "COMMENT"`, `expectedVerdicts` equal to the full saved map and `dryRun: true`. For a later submit, include `afterSubmits: posted.submits` to send only newly decided findings. Check `payload.body` and every entry in `payload.comments` against the request.
4. **Submit** only with explicit permission. Repeat the preview request with `dryRun: false`. Verify `dryRun` is false and `posted` matches the preview count. Return `url` and the comment links from a fresh load's `posted.comments`.

On HTTP 409, reload and reconcile changes. Regenerate a stale review before submitting. After a lost response, check revUI and GitHub before retrying the identical request. `idempotent: true` returns an earlier review.
