# Write findings for revUI

Use plain, specific language and keep a comment to one to three sentences. Start with the behavior, the condition that produces it, and the consequence. Ask for a change or a decision when the evidence supports one. State assumptions where they affect the decision.

**Overview.** Use the pull request's stated goal and pinned diff. Explain the problem, the change, and its effect. Attribute checks reported by the author. Keep findings and review-wide caveats in their own surfaces.

**Explanation.** Quote the relevant code verbatim with its file and line numbers. Highlight the lines that establish the behavior. Include any caller, definition, or configuration the reviewer needs to follow the claim. Give enough context to check it from the finding.

**Suggested comment.** Write it as a comment the reviewer could post. For example, “With a retry limit of three, this loop makes four attempts. Could we use `i < attempts` so the limit includes the initial call?” Keep verification details in the explanation and include the specific consequence that makes the comment actionable.
