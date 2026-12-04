import { test } from "node:test";
import assert from "node:assert/strict";
import { ghErrorDetail } from "./gh.ts";

// How `gh api` reports an HTTP error: a generic line on stderr, and GitHub's
// response body, which holds the real reason, on stdout.
const ghFailure = (stderr: string, stdout = "") =>
  Object.assign(new Error("Command failed: gh api"), { stderr, stdout });

test("ghErrorDetail adds GitHub's reason from stdout when stderr is only the generic line", () => {
  const e = ghFailure(
    "gh: Unprocessable Entity (HTTP 422)\n",
    JSON.stringify({
      message: "Unprocessable Entity",
      errors: ["Review Can not approve your own pull request"],
      documentation_url: "https://docs.github.com/rest/pulls/reviews#create-a-review-for-a-pull-request",
      status: "422",
    }),
  );
  assert.equal(ghErrorDetail(e), "Review Can not approve your own pull request — gh: Unprocessable Entity (HTTP 422)");
});

test("ghErrorDetail reads validation error objects and GraphQL error messages", () => {
  const validation = ghFailure(
    "gh: Validation Failed (HTTP 422)",
    JSON.stringify({
      message: "Validation Failed",
      errors: [
        { resource: "PullRequestReviewComment", field: "line", code: "invalid" },
        { message: "Line must be part of the diff" },
        { field: "body", code: "missing_field" },
        null,
      ],
    }),
  );
  assert.equal(
    ghErrorDetail(validation),
    "PullRequestReviewComment line invalid; Line must be part of the diff; body missing_field — gh: Validation Failed (HTTP 422)",
  );
  const graphql = ghFailure(
    "gh: Could not resolve to a node with the global id of 'x'.",
    JSON.stringify({
      data: null,
      errors: [{ type: "NOT_FOUND", message: "Could not resolve to a node with the global id of 'x'." }],
    }),
  );
  assert.equal(ghErrorDetail(graphql), "gh: Could not resolve to a node with the global id of 'x'.");
});

test("ghErrorDetail keeps stderr alone when stdout adds nothing", () => {
  assert.equal(
    ghErrorDetail(ghFailure("gh: Not Found (HTTP 404)\n", '{"message":"Not Found"}')),
    "gh: Not Found (HTTP 404)",
  );
  assert.equal(ghErrorDetail(ghFailure("gh: HTTP 502", "<html>Bad gateway</html>")), "gh: HTTP 502");
  assert.equal(ghErrorDetail(ghFailure("gh: Bad credentials (HTTP 401)", "")), "gh: Bad credentials (HTTP 401)");
});

test("ghErrorDetail falls back to stdout, then the error message", () => {
  assert.equal(ghErrorDetail(ghFailure("", '{"message":"Not Found","errors":[]}')), "Not Found");
  assert.equal(ghErrorDetail(ghFailure("", '{"message":" ","errors":["", "First", "Second"]}')), "First; Second");
  assert.equal(ghErrorDetail(ghFailure("", "plain failure\n")), "plain failure");
  assert.equal(ghErrorDetail(new Error("Unexpected token")), "Unexpected token");
  assert.equal(ghErrorDetail("boom"), "boom");
  assert.equal(ghErrorDetail(null), "null");
});
