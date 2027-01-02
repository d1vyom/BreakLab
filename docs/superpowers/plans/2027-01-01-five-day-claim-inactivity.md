# Five-day claim inactivity

- Keep the existing enrollment rule for bot-managed `/assign` claims on open `self-assign` issues. Older, untracked assignments and manual maintainer assignments remain outside automation.
- Allow five full days from the bot confirmation or the assignee's latest issue comment, whichever is more recent. Standalone `/assign` and `/unassign` commands do not reset the clock. Other commenters do not extend it. A qualifying linked BreakLab PR still protects the claim.
- Before release, refresh the comments to catch activity during the scan. Release only the verified assignee and only on the first successful hourly sweep at or after the inactivity boundary.
- Update the bot notice, release reply, contributor guidance and sweep summary. Test just before and at the boundary, latest activity, unrelated activity, and an update during the sweep.
- Verify the proposed code against a single disposable GitHub issue with a controlled clock. No backfill or production release runs before review.
