# Label PRs from their issues

Use the existing trusted PR notification workflow to add `SWoC27` and copy one difficulty from the underlying BreakLab issue. Prefer current GitHub closing links and manually attached issues. Fall back to local issue references in the PR title or body. Ignore quoted code, comments, external repositories, and PR numbers in the fallback lookup.

If local references yield exactly one difficulty, add that label and remove other difficulty labels. Preserve unrelated labels. If no reliable difficulty is available, add the program label and keep any existing difficulty. Apply the same rules to all open PRs, including drafts.

- [x] Add tests for issue resolution, conflict handling, existing labels, and trusted workflow configuration.
- [x] Implement the labeler and wire it into PR events.
- [x] Preview the live backfill before changing labels.
- [ ] Verify the applied backfill on GitHub.
