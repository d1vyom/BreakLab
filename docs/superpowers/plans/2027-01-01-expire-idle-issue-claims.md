# Expire idle self-assign claims

The assignment bot gives each new successful `/assign` claim 72 hours to get a linked BreakLab PR. Its confirmation records when the contributor was notified. Scheduled checks release an expired claim when the same contributor is still assigned and has no linked open or merged PR. Draft PRs count as open. Closed, unmerged PRs and PRs by someone else do not protect a claim.

The sweep checks only open issues with `self-assign`. It requires a trusted bot confirmation and checks that the assignment has not been released or replaced since that confirmation. Historical and manual assignments do not expire. It removes only the original assignee, confirms the release through GitHub, and explains that the slot is free. If GitHub cannot verify the necessary evidence, the job leaves the affected assignment in place and reports the error.

The scheduled and comment-triggered jobs share the assignment queue. The expiry job reads trusted GitHub metadata and runs only from the default branch. It does not fetch contributor branches. The hourly schedule means release occurs on the first successful sweep after 72 hours.

- [x] Add boundary tests for claim ownership, elapsed time, a linked PR, a removed label, and API errors.
- [x] Add the expiry check and the policy notice above WhatsApp in `/assign` replies. Mark only successful claims for expiry.
- [x] Run bot tests, type checking and lint.
- [ ] Verify the scheduled release against a live eligible claim after merge.
