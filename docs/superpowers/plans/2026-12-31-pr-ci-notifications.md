# PR CI notifications

**Goal** — Run contributor CI under GitHub’s least restrictive public-fork approval policy and notify PR authors when BreakLab checks fail or the PR conflicts with its base.

**Behavior**

- Keep the existing read-only contributor checks and production promotion workflow. The repository approval policy is configured separately. GitHub can still require approval for contributors who are both new to GitHub and new to BreakLab.
- Post `@author CI checks are failing, please fix them!` after a current PR Checks run fails or times out. Ignore cancellations, non-PR runs, closed PRs and superseded runs. For fork runs with no PR association, require an unambiguous match on the head repository, branch and commit.
- Post `@author Please resolve the merge conflicts!` when GitHub confirms the PR cannot merge. Check PR opening, updates and base changes, and recheck open PRs when main advances. Retry briefly when GitHub is still computing mergeability.
- Deduplicate CI comments per head commit and conflict comments per head/base pair using markers on comments written by the Actions bot.

**Trust boundary** — A separate notification workflow runs only the script from the repository’s default branch. It reads GitHub metadata and comments and writes comments through the GitHub API. It never checks out contributor code, reads artifacts, or restores caches. Use narrowly scoped Actions read, contents read and pull requests write permissions.

## Plan

- [x] Inspect the existing workflow, fork policy and supported policy values.
- [x] Add offline tests for failure, stale and fork runs, conflict detection, deduplication and the workflow's permissions and checkout.
- [x] Confirm the tests fail before implementing the notification script and workflow.
- [x] Run the targeted tests, lint and type checking.
- [x] Verify a [live failed CI reply](https://github.com/d1vyom/BreakLab/pull/390#issuecomment-8280625501) and a [live conflict reply](https://github.com/d1vyom/BreakLab/pull/39#issuecomment-8280491437) after the maintainer merges.

## Conflict event startup follow-up

**Expected behavior** — The bot checks mergeability on PR open and update and tags the author when GitHub confirms a conflict. Preserve the CI-failure and main-push paths.

**Design** — Apply a repository Actions event policy scoped to the exact notification workflow file. Allow only its three existing triggers. Check out the reviewed commit that supplied the workflow definition. Keep the policy payload in the repository for review and recovery.

- [x] Add tests for the policy scope, supported triggers, and trusted checkout revision.
- [x] Confirm the tests fail before adding the policy payload and checkout change.
- [x] Verify live [open](https://github.com/d1vyom/BreakLab/pull/391#issuecomment-8280679172) and [synchronize](https://github.com/d1vyom/BreakLab/pull/391#issuecomment-8280705655) events on a temporary conflicting draft PR after applying the repository policy.
- [ ] Open the code and policy documentation PR for maintainer review.

### Repository policy

GitHub [blocks `pull_request_target` by default in public repositories](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target). The repository policy named **Allow PR notifications events** permits this event only for `.github/workflows/pr-notifications.yml`. The same policy allows that file's existing `workflow_run` and `push` triggers. Other workflows keep their existing policies.

The [policy payload](../../../.github/policies/pr-notifications.json) records the repository setting. Merging it does not create a GitHub policy. Repository administrators can inspect the active policy under **Settings → Actions → Policies** or run:

```sh
gh api repos/d1vyom/BreakLab/actions/policies/45423
```

To find out whether the setting and the payload still agree, a repository administrator can run this at any time:

```sh
npm run check-policy
```

It looks the policy up by name and compares its enforcement, workflow scope, rules and allowed events with the payload on your current branch. It only reads, through your own [GitHub CLI](https://cli.github.com) login, and never changes the setting or the file.

| Exit code | Meaning | What to do |
| --- | --- | --- |
| 0 | Both sides match | Nothing |
| 1 | They differ, or there is not exactly one live policy with that name | Decide which side is right and update the other by hand |
| 2 | The check could not run, for example without administrator access | Fix the cause and run it again; this says nothing about drift |

Do not add this to a workflow. Reading policies needs administrator access, and Actions should not hold such a credential.

If the policy is missing, check for a replacement in the repository's policy list before restoring it from the repository root:

```sh
gh api --method POST repos/d1vyom/BreakLab/actions/policies --input .github/policies/pr-notifications.json
```

Keep the exact workflow path and the limited event list. This event can use a write-capable token, so the job checks out the trusted workflow commit and never runs PR code, downloads PR artifacts, or restores PR caches.
