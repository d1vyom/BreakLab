# BreakLab issue self-assignment

A contributor can post `/assign` as a standalone comment on an open, unassigned issue labeled `self-assign`. The workflow assigns only the comment author. Ignore bot comments, edited comments, PRs and other text. Use current issue data when processing the comment. Give the contributor a short reply confirming the claim or explaining why it could not be made.

The limit is three open issues per contributor across the repository. Both events and manual assignments count. Pull requests and closed issues do not count. Existing assignments remain intact. Maintainers can still manage assignments through GitHub. Each reply ends with “Also, A star on this repository would be appreciated!”

Use GitHub Actions on the default branch with the repository token and issue write permission. Serialize the command jobs with a repository-wide queue to protect the count and issue occupancy during concurrent bot claims. Manual GitHub assignments remain outside this queue. Read comments as data and check out only the trusted default-branch event commit. The job has no project dependencies or additional secrets.

## Implementation and tests

A contributor can post `/unassign` on its own to remove themselves from an open issue, including a manual assignment or an issue without the `self-assign` label. Check the current assignees before calling GitHub. Send only the comment author's login to the remove endpoint and confirm that it disappeared from the response. An attempt to name another user is ignored. Preserve any co-assignees, issue labels, and issue state. Process both commands on the same queue. Test these cases before implementation, then verify the GitHub request and open a PR.

1. Add failing Vitest cases for exact command recognition, ineligible and occupied issues, the three-issue limit, pagination, and confirmed or refused assignment. Implement the smallest handler that passes them.
2. Add an issue-comment workflow and contributor documentation. Verify type checking, lint, unit tests and PR CI.
3. Create the label and add it to currently open and unassigned issues after checking their state. The command activates when the workflow reaches the default branch. Leave assigned and closed issues alone.
