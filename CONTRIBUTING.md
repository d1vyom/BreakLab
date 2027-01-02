# Contributing to BreakLab

Start with the [workshop](https://breaklab-three.vercel.app/) and [local setup](README.md#run-locally). Follow our [code of conduct](CODE_OF_CONDUCT.md) and use the [security channel](SECURITY.md) for sensitive reports.

[Join the WhatsApp group](https://chat.whatsapp.com/J1kCN1IrLVi64zhe4EKOyc) for discussion and guidance.

## Pick one problem

To give up an open issue, post `/unassign` on its own and wait for confirmation. This frees your slot and leaves any other assignees in place. It also works if a maintainer assigned you or the issue lacks the `self-assign` label.

Check [open issues](https://github.com/d1vyom/BreakLab/issues) and [active pull requests](https://github.com/d1vyom/BreakLab/pulls) before starting. On an open, unassigned issue with the [`self-assign` label](https://github.com/d1vyom/BreakLab/labels/self-assign), post `/assign` on its own and wait for confirmation. For other issues, ask a maintainer. Once assigned, share the behavior you want to prove and how you will test it. For a new lesson, [propose a lab](https://github.com/d1vyom/BreakLab/issues/new?template=lab.yml) before building it.

If you're contributing through [SWoC27](https://github.com/d1vyom/BreakLab/labels/SWoC27) or [woc-2027](https://github.com/d1vyom/BreakLab/labels/woc-2027), use your program's issue list and mention the program when you share your approach. You can claim up to five open BreakLab issues at a time across both programs. Manual assignments count toward that limit. Closing an issue or being unassigned frees a slot. If someone is already assigned or has opened a PR, pick another issue or ask a maintainer.

For a bot-confirmed `/assign` claim, open a linked PR within five days. Use `Closes #123` in the PR description for a complete fix, or reference the issue number for a partial PR. A linked draft is fine. If you need more time, post a progress update on the issue. The bot checks hourly and releases the claim after five full days since its confirmation or your last issue comment, whichever is later, if you have no qualifying linked PR. A successful claim reply shows an estimated expiry time in UTC, counted from that claim. It is not updated when you post later. The claim becomes eligible for release when the window ends, and actual release may happen during a later sweep. Standalone `/assign` and `/unassign` commands do not reset the clock. Maintainer assignments and older claims without an expiry confirmation stay outside this rule.

GitHub Actions adds `SWoC27` to open PRs and copies the linked issue's `Easy`, `Medium`, or `Hard` label when the difficulty is clear. If no issue is attached, refer to it in the PR title or description, for example with `Refs #123`. Issues with conflicting difficulty levels are left for maintainer review.

These are example scopes. Check availability on GitHub.

| Experience         | Example issue                                                     | Evidence for review                                                                |
| ------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| First contribution | Improve the second coupon hint without giving away the comparison | Show the earlier hint and explain what a learner can infer next                    |
| Testing            | Exercise a pending search response after a second Clear           | Provide the full state after every action and the first incorrect result           |
| Accessibility      | Audit the narrow Tester flow using only the keyboard              | Record the focus order and add a failing Playwright case for any barrier           |
| JavaScript         | Design a cart variant that restores only one product              | Include a mixed cart counterexample and a passing control                          |
| Platform           | Propose another declarative control                               | Agree on a schema, keyboard behavior and invalid-input tests before implementation |

Assignment queue and manual assignment

The GitHub Actions workflow serializes assignment requests using `concurrency: group: breaklab-issue-assignment, queue: max`. Only one request processes at a time. When two people post `/assign` on the same issue, they wait in the queue and are handled sequentially.

Before assigning, the worker rechecks the issue state in `src/tooling/assign-issue.ts:99`:

```
const latest = unavailable(await api.getIssue(number), login);
```

This ensures a maintainer's change is not overwritten while the worker counted assigned issues.

If the assignment fails (GitHub returns `false`), the reply says: "GitHub could not assign you to this issue. Please ask a maintainer for help." It does not name the current assignee; check the issue's Assignees list on GitHub to see who is assigned. Re-running `/assign` is not a verification step: it is a separate request that assigns the requester when the issue has no assignee and carries the `self-assign` label, after the current assignee finishes or is unassigned.

A maintainer can manually assign a contributor to an issue without the contributor losing their place. The contributor should not `/unassign` themselves just because a maintainer assigned them. Do not promise a specific queue delay — the concurrency group serializes requests but timing varies. Do not run live automation tests on contributors; the `/assign`/`/unassign` workflow is for automated processing of those commands.

Start with one issue you can take through review. Assignments depend on issue availability and maintainer review capacity. Ask for help on the issue thread with the step that blocked you or open a draft PR for early feedback. The maintainer aims to respond within two working days. If you need to pause, leave a short handoff so someone else can continue.

### Moving a draft PR to ready for review

Open a linked draft PR when you need early feedback
or your contribution is not yet ready for review.
For a bot-confirmed claim, an open linked draft PR
protects the assignment from the five-day inactivity
sweep described above. If you need more time before
opening a PR, post a progress update on the issue.

Before marking the PR ready for review:

- [ ] Confirm that the changes address the assigned issue.
- [ ] Review the diff and remove unrelated changes.
- [ ] Run the relevant checks and record their results.
- [ ] Explain skipped checks and any remaining risks.
- [ ] Include the verification evidence in the PR description.
- [ ] Complete the applicable PR template checklist.
- [ ] Use `Closes #123` for complete work or `Refs #123`
      for partial work, outside HTML comments.

Keep the PR in draft while required work or verification
is incomplete. Once the checklist is satisfied, mark it
ready for review.

See the [pull request template](.github/PULL_REQUEST_TEMPLATE.md)
for the review requirements.

### When an expired claim is not released

The [Assign issue](.github/workflows/assign-issue.yml) workflow scans hourly at minute 23. GitHub can start a scheduled run late, so check what happened before reporting a fault. These commands only read:

```sh
gh run list --repo d1vyom/BreakLab --workflow assign-issue.yml --event schedule --limit 5
gh run view RUN_ID --repo d1vyom/BreakLab --log
```

| What you see                                                     | Meaning                                                                              | What to do                                         |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------- |
| No scheduled run since the claim reached five days of inactivity | The scan is delayed                                                                  | Wait for the next run                              |
| A failed run with `Assignment expiration failed for #N`          | A GitHub read or the release failed for that issue; other issues are still processed | Share the run link and that line with a maintainer |
| A successful run that ends `Released 0 expired assignment(s).`   | No claim was eligible                                                                | Check the list below                               |
| A successful run that ends `Left N for a later sweep.`           | The run reached its limit of 10 releases                                             | Wait for the next run                              |

[assignment-expiry.ts](src/tooling/assignment-expiry.ts) releases a claim only when all of these hold:

- The issue is open, assigned and labeled `self-assign`.
- Five full days have passed since the bot confirmed that contributor's claim or since they last posted an issue update, whichever is later. Comments from other people and standalone assignment commands do not extend the window.
- The contributor's latest assignment event is still the assignment that comment confirmed, with no unassignment since.
- They have no open linked pull request in this repository, and no merged one opened after the assignment.

One run releases at most 10 claims, starting with the lowest issue numbers. A release that fails counts toward the limit too. The run summary shows how many idle claims were left, and the next run checks each of them again before releasing it.

The offline tests show both results. The first command runs a claim that is kept, the second a claim that is released:

```sh
npm test -- src/tooling/assignment-expiry.test.ts -t "until the contributor has had a full five days"
npm test -- src/tooling/assignment-expiry.test.ts -t "releases only the original assignee at five days"
```

Do not remove an active assignee by hand to force a release, and never paste a token into an issue or a log excerpt.

## Update your fork and resolve conflicts

If your pull request has merge conflicts, resolve them locally on the branch
used by the existing pull request.

1. Use `git status` to ensure your working tree is clean, then switch to your PR branch.
2. Use `git remote -v` to verify that `origin` points to your fork and `upstream` points to BreakLab. If upstream is missing, add it with `git remote add upstream https://github.com/d1vyom/BreakLab.git`.
3. Fetch the latest upstream changes with `git fetch upstream`.
4. Merge the latest main branch with `git merge upstream/main`.
5. If Git reports conflicts, use `git status` to identify the affected files. Edit them, remove conflict markers, and preserve the intended changes from both branches.
6. If the merge stopped because of conflicts, stage the resolved files with `git add <resolved-files>` and finish the merge with `git commit`. If you need to abandon the merge before committing, use `git merge --abort`.
7. Run the relevant tests and local checks, then push the updated branch with `git push origin HEAD`.

The existing pull request updates automatically. Do not open a replacement PR.

## Understand workflow approval and check status

BreakLab uses the least restrictive approval policy for public forks.
Contributors who are new to GitHub and have not contributed merged work
to BreakLab may still need a maintainer to approve their workflow run.

Open your pull request and inspect its Checks tab or merge status panel.

- **Awaiting approval:** A maintainer with write access must approve
  the workflow before it can run. This is not a test failure.
- **Queued:** The job is waiting to start. Allow it time to run.
- **Failed:** A check has finished unsuccessfully. Open the job logs
  to identify the error and reproduce it locally where possible.

If approval is required, leave one polite comment on your pull request
requesting workflow approval. Include the affected workflow or run link.
Do not repeatedly request approval or push unchanged commits to rerun CI.

See GitHub's [workflow approval guide](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks).

## Trace a failed browser check

Open the failing job in **Checks** and expand the Playwright step. For example, in
[the WebKit failure on #188](https://github.com/d1vyom/BreakLab/actions/runs/52475140934/job/162336268146),
the job was `browser (webkit)`. The failure line started with
`[webkit] › tests/cart.spec.ts:340:1`. The brackets identify the exact project
within the job. The line number points to the test declaration, while the stack
trace points to the failing assertion at line 384.

After [setting up the local checks](README.md#check-your-changes), reproduce
that case on the failing commit (`bbfb3d4`):

```sh
npm run test:e2e -- --project=webkit tests/cart.spec.ts:340
```

In your PR, link the job and include the commit, project, test name, failed
expectation and local rerun result. Here the running status disappeared after
the attempted Hint click. If the test passes locally, report that too and
include the CI error instead of claiming a reproduction.

### Inspect the Playwright trace

On the failed Checks workflow run, open the run summary and find the
Artifacts section. Choose the trace artifact matching the failing
browser job:

- `playwright-traces-chromium`
- `playwright-traces-firefox`
- `playwright-traces-webkit`

Download and extract the artifact archive, then locate the
`trace.zip` for the failing test. A browser artifact can contain traces
for both its regular and `-dev` projects. Keep the inner trace ZIP intact.

After installing the project dependencies, open the trace locally
from the repository root:

```sh
npx playwright show-trace /path/to/trace.zip
```

Inspect the action timeline, DOM snapshots, and console output around
the failed assertion. CI retains traces only for failed tests and
uploads available traces when a browser job fails. Artifacts are kept
for seven days. If the artifact is absent or expired, review the job
logs and reproduce the failure locally. A setup or browser-launch
failure can occur before any trace is recorded.

Tracing is disabled locally by default. To capture a trace even if
the local rerun passes, enable it explicitly, for example:

```sh
npm run test:e2e -- --project=webkit tests/cart.spec.ts:340 --trace on
```

Use the project and test location from the failing CI log (including
the `-dev` suffix if present), on the failing commit. Find the generated
`trace.zip` under `test-results/` and open it using the command above.
Report the local result honestly if the failure does not reproduce.

### Why a failed check may have no bot comment

The PR notification workflow reacts to new completion events from the
Checks workflow. It can notify the author when the current pull request
run fails or times out.

Failures completed before the notification workflow was introduced are
not replayed automatically. An older failed check can therefore remain
visible without a corresponding bot comment.

Cancelled runs do not trigger CI failure notifications. Superseded runs,
outdated attempts and runs that no longer match the open PR's head are
ignored. CI failure comments are also deduplicated per head commit.

Always inspect the pull request's Checks tab directly. Open the affected
job to review its conclusion and logs, even if the bot has not commented.
Reproduce genuine failures locally where possible and request maintainer
assistance if a workflow needs to be rerun.

See the [notification workflow](.github/workflows/pr-notifications.yml)
and [notification smoke test](https://github.com/d1vyom/BreakLab/pull/390#issuecomment-8280625501)
for the implemented behavior.

## Author a lesson

For definitions of trace, fixture, and accepted case, see the [glossary](FAQ.md#glossary).

Start from any shipped lab with the view kind you need (`shop`, `receipt` or `search`). This copies [vanishing-cart](labs/vanishing-cart) to `labs/my-lab`:

```sh
npm run new-lab -- my-lab --from vanishing-cart
```

To see the labs you can start from, grouped by view kind, use `--list`. Add a kind to see only those. It writes no files:

```sh
npm run new-lab -- --list
npm run new-lab -- --list search
npm run new-lab -- --list --details
```

Add `--details` with `--list` to include each template's canonical fixture ID and title (the fixture replayed by **Load example**).

Use a unique lowercase ID starting with a letter and containing only letters, digits and hyphens, at most 50 characters. The command never changes an existing folder. The catalog discovers folders automatically.

The copy has your ID, revision 1 and patches named `patch-1`, `patch-2` and so on. It passes the audit, but it still teaches the bug of the lab you copied. Before you propose it as an original lab:

1. Replace every `TODO` in `manifest.json`: title, report, author and debrief. `npm test` fails while one is left.
2. Write your own concept, difficulty, hints, causes and reasons there. Point `cause`, `target` and `example` at your bug.
3. Put your bug in `original.js` and its repair in `reference.js`. Adjust the initial state, fields and controls in `view.json`.
4. Replace the patch files and describe each patch in `candidates.json`.
5. Replace the cases in `fixtures.json`, with the full state after every action and an outcome for the original and every patch.
6. Add the lab to the browser tests that know every lab: `tests/library-links.spec.ts`, `tests/debrief.spec.ts` and the number of labs in `tests/home.spec.ts`.

Keep examples original, fictional and suitable for distribution under the [MIT license](LICENSE). Get permission before including anyone's public name and GitHub profile.

### Optional additional credits

`manifest.json` keeps one primary `author` and can add up to five additional people in an optional `credits` array. Leave `credits` out for single-author lessons. Each entry uses only these fields:

| Field  | Rule                                                                                                                                                                   |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name` | Display name, 1–120 characters after trimming. Rendered as plain text.                                                                                                 |
| `url`  | GitHub profile URL in the form `https://github.com/<username>`, with 1–39 letters, digits or hyphens. Other hosts, insecure URLs and extra path segments are rejected. |
| `role` | One of `"Co-author"`, `"Reviewer"` or `"Editor"`.                                                                                                                      |

For example:

```json
"credits": [
  {
    "name": "Riya Sen",
    "url": "https://github.com/riya-sen",
    "role": "Reviewer"
  }
]
```

The primary `author` stays separate and remains the only credit on Library cards. The Debrief shows the primary author and every additional credit, with role, name and profile link, before and after completion. Credit URLs must be unique, including against the primary `author`; repeated profiles, unknown roles, invalid URLs and more than five entries fail catalog validation. BreakLab links only to the validated profile URL and does not fetch remote profiles or store emails. Get each person's permission before publishing their name, profile URL and role, and update or remove their credit if they ask.

### How the cart fits together

1. [manifest.json](labs/vanishing-cart/manifest.json) names the folder ID, revision, report, difficulty, author, optional additional credits and debrief. Write three hints from symptom to logic and three possible causes with one correct ID. The cart targets `reload` and the visible quantity fields. Its example points to the fixture `twice`. Increment the revision when changes invalidate saved evidence.
2. [view.json](labs/vanishing-cart/view.json) supplies an initial state, actions and visible fields. Reuse a supported kind (`shop`, `receipt` or `search`) and its [registered shapes](src/content/index.ts). Search deliveries use pending IDs. Keep custom controls out of lesson data.
3. [original.js](labs/vanishing-cart/original.js) contains a deliberate logic bug. [reference.js](labs/vanishing-cart/reference.js) repairs it. Each file defines a synchronous `function step(state, action)` and returns the complete next JSON state. Use deterministic code without imports, timers, network access or shared state. Keep each source within 16 KiB.
4. [candidates.json](labs/vanishing-cart/candidates.json) pairs each patch ID with its verdict, reason ID and teaching point. Each of the one to six candidates needs a matching source file, such as [seed.js](labs/vanishing-cart/seed.js). This patch restores one notebook regardless of what was saved. Give every candidate a unique `title` (case-insensitive after trimming and collapsing repeated whitespace) and do not end it with `" · Reviewed"`, which the Reviewer dropdown appends after a patch is reviewed.
5. [fixtures.json](labs/vanishing-cart/fixtures.json) contains 2–15 cases with 1–20 actions each. Hand-write the full expected state after every action. Provide outcomes for the original and every candidate. Use `"pass"` for full agreement or record the first mismatch with its one-based step, field path and actual wrong value. Give every fixture a unique `title` (case-insensitive after trimming and collapsing repeated whitespace) and do not name a case `"Full suite"` (same comparison), which is reserved for the Reviewer dropdown option that runs all fixtures.

Shop views can opt into single-unit removal with a control such as `{"label":"Remove pencil","action":{"type":"remove","sku":"pencil"}}`. Use `notebook` or `pencil` and declare each control separately. At zero, leave both cart and saved quantities unchanged. Otherwise decrement only the chosen quantity and save the updated cart. See [remove-cart](labs/remove-cart) for a reload example and a two-unit counterexample.

For example, adding two notebooks then reloading should leave two in both the visible and saved cart. The third action distinguishes both faulty implementations.

```json
{
  "original": { "step": 3, "path": "cart.notebook", "value": 0 },
  "seed": { "step": 3, "path": "cart.notebook", "value": 1 }
}
```

Include an example that visibly reproduces the symptom, a control where the original works, and a counterexample for every rejected patch. An approved patch must pass every step. Exceptions and invalid states cannot serve as evidence.



#### Turn a downloaded Tester case into a fixture

In the Vanishing cart Debrief, choose **Export test case** after accepting a
sequence that adds two notebooks and reloads. The downloaded JSON contains
`id: "exported-case"`, `actions` and `expected`. The snapshots come from
replaying the actions against the reference. They include the full state,
including `saved`, even when a field is hidden in the UI.

Copy the object into the `fixtures.json` array, choose a unique ID and title,
and write the outcomes after checking the original and each candidate. For
this example, the third action is the first mismatch in both the original
and the `seed` patch. The actual notebook counts are 0 and 1 respectively.
Keep the reference snapshots unchanged after checking them against the
intended behavior. Here is the completed fixture.

```json
{
  "id": "two-notebooks-reload",
  "title": "Two notebooks survive reload",
  "actions": [
    {
      "type": "add",
      "sku": "notebook"
    },
    {
      "type": "add",
      "sku": "notebook"
    },
    {
      "type": "reload"
    }
  ],
  "expected": [
    {
      "cart": {
        "notebook": 1,
        "pencil": 0
      },
      "saved": {
        "notebook": 1,
        "pencil": 0
      }
    },
    {
      "cart": {
        "notebook": 2,
        "pencil": 0
      },
      "saved": {
        "notebook": 2,
        "pencil": 0
      }
    },
    {
      "cart": {
        "notebook": 2,
        "pencil": 0
      },
      "saved": {
        "notebook": 2,
        "pencil": 0
      }
    }
  ],
  "outcomes": {
    "original": {
      "step": 3,
      "value": 0,
      "path": "cart.notebook"
    },
    "seed": {
      "step": 3,
      "value": 1,
      "path": "cart.notebook"
    }
  }
}
```

Add the fixture to the array alongside the other cases. Run
`npm run report -- vanishing-cart --details` to check the first mismatch
for each variant. To audit a separate copy, place the lab files in a
temporary `vanishing-cart` folder, update its `fixtures.json`, and run
`npm run report -- --folder <path-to-vanishing-cart>`. The audit checks
the snapshots and authored outcomes for the whole lab.


### Fixture event numbers and failure paths

In [stale-search/fixtures.json](labs/stale-search/fixtures.json), the `reverse` case searches for `ca` and `cat`, delivers request 2, then delivers request 1. Its first three snapshots match the reference. At event 4 (the fourth action), the original incorrectly overwrites the newer result with the older one. The expected snapshot at `expected[3]` is:

```json
{ "query": "cat", "latest": 2, "pending": [], "results": ["cat #2"] }
```

The shipped `outcomes.original` is:

```json
{ "step": 4, "path": "results", "value": ["ca #1"] }
```

Keep a full expected state after **every** action, not just the changed field. The audit finds the first snapshot that differs from the expected state; `step` is its one-based event number (`expected[step - 1]`). The declaration's `value` is the actual incorrect value at that path, not the expected value. Dot-separated paths can address nested properties and zero-based array indices. For example, `results.0` would identify the same mismatch with the scalar value `"ca #1"` instead of the entire array. Choose a path present in both snapshots; if an element exists only on one side, use the containing array instead.

A passing control such as the shipped `normal` case delivers each request before starting the next search. Its original outcome is `"pass"`, which means every snapshot matches, not just the final one.

### Hidden snapshot mismatches versus visible symptoms

The lab audit in [src/grading/index.ts](src/grading/index.ts) compares fixture `outcomes` against full state snapshots, including fields learners do not see directly in the app. For the manifest `target` check on the `example` case and for Detective grading, [src/grading/index.ts](src/grading/index.ts) and [src/grading/roles.ts](src/grading/roles.ts) call `observe(lab, state)` and compare only the fields declared under `fields` in `view.json`.

When a bug writes a wrong hidden value before an observable field changes, record those two moments separately:

- In `fixtures.json`, `outcomes` records the first full-snapshot mismatch, even when it happens in a hidden field such as `saved`.
- In `manifest.json`, `target.action` and `target.fields` record the action type and the observable field paths where at least one listed field must differ when the `observe(lab, state)` outputs first diverge on the `example` case. Detective expects that visible event (along with the matching `cause`).

In [remove-cart/view.json](labs/remove-cart/view.json), only `cart.notebook` and `cart.pencil` are declared observable fields; `saved` stays hidden from `observe`. The lab's `example` case, `notebook` in [remove-cart/fixtures.json](labs/remove-cart/fixtures.json), runs four actions: add notebook (event 1), add pencil (event 2), remove notebook (event 3), and reload shop (event 4).

| Event | Action                | Observable fields (`cart.notebook`, `cart.pencil`) | Full snapshot (`original.js` vs `expected`)                  |
| ----- | --------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| 3     | `remove` (`notebook`) | `0`, `1` (matches expected)                        | First mismatch: `saved.notebook` is `1`, expected `0`        |
| 4     | `reload`              | `1`, `1` (`cart.notebook` differs, expected `0`)   | First visible mismatch: `cart.notebook` is `1`, expected `0` |

After event 3 (`remove`), `original.js` returns:

```json
{
  "cart": { "notebook": 0, "pencil": 1 },
  "saved": { "notebook": 1, "pencil": 1 }
}
```

The expected snapshot at `expected[2]` is:

```json
{
  "cart": { "notebook": 0, "pencil": 1 },
  "saved": { "notebook": 0, "pencil": 1 }
}
```

Because `saved.notebook` diverges first at event 3, `outcomes.original` records `{ "step": 3, "path": "saved.notebook", "value": 1 }`. Recording event 4 there fails the audit because the full snapshots already differed at event 3.

After event 4 (`reload`), `original.js` copies the stale `saved` state back into `cart`:

```json
{
  "cart": { "notebook": 1, "pencil": 1 },
  "saved": { "notebook": 1, "pencil": 1 }
}
```

Because `cart.notebook` first differs from `expected[3]` at event 4, [remove-cart/manifest.json](labs/remove-cart/manifest.json) sets `"target": { "action": "reload", "fields": ["cart.notebook", "cart.pencil"] }`. Detective checks for that first observable difference and accepts event 4 (`reload`). Setting `target.action` to `"remove"` fails the audit on the `example` case because no declared field differs at event 3.

#### Look for hidden differences that no fixture covers

The audit compares full snapshots, but only on your fixtures. An approved patch can still save a wrong hidden value after a trace that no fixture tries. To look for one, run this optional command with your lab ID:

```sh
npm run find-divergence -- coupon-boundary
```

It runs each approved patch beside the reference on short legal traces and lists the first difference in each trace that has one:

- `hidden`: the visible fields agree, but the full states differ.
- `visible`: a visible field differs.
- `failure`: the patch throws or returns a state that the lab does not allow.

Traces run from short to long, in the order of your controls, so the same lab always gives the same report. By default the command tries up to 200 traces of up to 4 steps for each patch. Change that with `--steps` (1 to 8) and `--traces` (1 to 2000), and add `--json` to get every difference as data. When two traces reach the same state, only the first one is continued.

To search a single approved patch, name its candidate ID. It gets the whole budget, as it does in the full report:

```sh
npm run find-divergence -- coupon-boundary --patch strict --traces 1000
```

Rejected patches and the original are left out, because they are meant to fail. When you design a rejection exercise, name one with `--variant` to find the shortest case that tells it apart from the reference:

```sh
npm run find-divergence -- coupon-boundary --variant original
npm run find-divergence -- coupon-boundary --variant lower
```

Short traces are tried first, so no finding is shorter than the first one. The limits work the same way as for a patch.

To see only what a learner can observe, or only another kind of finding, add `--kind`. You can repeat it:

```sh
npm run find-divergence -- coupon-boundary --kind visible --kind failure
```

This only changes what is shown. The search and its budget stay the same, and the report counts the findings of other kinds.

To continue from a known legal setup, supply a local JSON file with an action
array or an object containing `actions` (such as a Tester export):

```sh
npm run find-divergence -- coupon-boundary --prefix setup.json --steps 6 --traces 1000
```

The prefix must contain at least one action and fit within both budgets. Its
actions count toward the total step and trace limits for each patch; the report
records the requested prefix and includes its actions in continuations. If a
patch already differs or fails within the prefix, the report stops at that
first difference rather than hiding it or exploring beyond it. Invalid,
out-of-order or oversized prefixes are rejected before starting the engine.
Without `--prefix`, the command behaves as before.

To try a reported divergence in Tester, use the same patch and search budget with
`--export-trace N`, where `N` is its one-based position in that patch's
divergences (use `--json` to see the full list). For example, if the first
divergence exists:

```sh
npm run --silent find-divergence -- coupon-boundary --patch strict --traces 1000 --export-trace 1 > trace.json
```

Open the matching lab's Tester and import `trace.json`. It contains only the
ordered actions, not an accepted assertion, expected values or graded result.
The export mode requires `--patch` or `--variant`, cannot be combined with `--json`, and
exits nonzero without JSON when the selected divergence does not exist.
With `--kind`, `N` counts only the findings of those kinds, as in the report with the same options.

The command changes no files, fixtures or grades, and it exits with 0 when it finds a difference. Decide yourself whether the trace deserves a fixture. An empty report only covers the traces it tried, and it says so when the budget ends early.

#### Example: start short, then widen

Start with two steps for a quick first pass that is easy to check by hand. This run also sets a trace budget that is too small:

```sh
npm run find-divergence -- coupon-boundary --steps 2 --traces 5
```

```text
Lab: coupon-boundary

strict: 5 traces of up to 2 steps
- No difference from the reference in these traces.
- Stopped at 5 traces, so longer traces were not all tried.
```

The `Stopped at` line means the search did not finish, even within two steps, so "No difference" covers only those five traces. Raise `--traces` until that line is gone:

```sh
npm run find-divergence -- coupon-boundary --steps 2 --traces 50
```

```text
Lab: coupon-boundary

strict: 30 traces of up to 2 steps
- No difference from the reference in these traces.
```

This search finished, but only up to two steps. A discount needs at least three (a qualifying subtotal, `SAVE10`, then `Apply`), so it says nothing about a granted discount. Raise `--steps` to reach longer behavior:

```sh
npm run find-divergence -- coupon-boundary --steps 4
```

```text
Lab: coupon-boundary

strict: 66 traces of up to 4 steps
- No difference from the reference in these traces.
```

`--steps` limits how long a trace can be, and `--traces` limits how many are tried for each patch. If a longer search prints `Stopped at`, raise `--traces` (up to 2000). A difference found before a search stops is still worth checking.

The report supplements fixture review and does not replace it. Even a finished search does not prove that a patch is correct.

### Count all items in a shop cart

A shop view can also show the number of items in the whole cart. Add this field when the lesson is about a combined limit, which neither quantity shows alone:

```json
{ "path": "cart.count", "label": "Items in cart", "format": "count" }
```

It is `cart.notebook + cart.pencil`, computed from the state. Don't add a `count` key to `cart` or `saved`, and keep using a stored path such as `cart.pencil` in fixture `outcomes`. `target.fields` in `manifest.json` can name `cart.count`, and Testers enter a non-negative whole number for it.

For lessons about save timing, a shop can also opt into the separate persisted count:

```json
{ "path": "saved.count", "label": "Saved items", "format": "count" }
```

It is `saved.notebook + saved.pencil`, so it may differ from `cart.count` while
a live change has not yet been persisted. Both observations can be declared
together, and either can be a target field. Keep the same two state objects
and use the actual stored quantity path (for example `saved.pencil`) for
fixture outcomes; neither computed count is a state key. As with the live
count, enter a non-negative whole number in the Tester.

### Receipt and search authoring shapes

The cart example above is one of three registered view kinds. This section documents the other two, `receipt` and `search`, using the exact shapes from the shipped labs [coupon-boundary](labs/coupon-boundary) and [stale-search](labs/stale-search). Copy from those labs rather than inventing fields. The catalog validates every lab against the registered shape for its kind, so an unknown state field, action or field shape fails validation.

#### View controls versus fixture actions

View controls and fixture actions use the same action objects, but they live in different files:

- **View controls** live in `view.json` under `controls`. Each one is a button object with a `label` and an `action` object, for example `{ "label": "Apply", "action": { "type": "apply" } }`. The `fields` array is separate: each field is a read-only observation with a `path`, a `label` and a `format`, not an input bound through `valueField`. There is no `title` in `view.json`; the title lives in `manifest.json`.
- **Fixture actions** live in `fixtures.json`, which is an array of test cases with `id`, `title`, `actions`, `expected` and `outcomes`. It does not declare actions or effects. The transitions are implemented by `step(state, action)` in `original.js`, `reference.js` and each candidate file.

There is no control name to match to an action name. In coupon-boundary the control label is `Apply` and its action is `{ "type": "apply" }`, and a fixture step uses that same action object. Search is the one place where the fixture adds a key the view omits: view search controls have no `id`, because the catalog generates the next sequential ID at runtime, while fixture search actions carry an explicit sequential `id`, as described below.

#### Receipt shape (`kind: "receipt"`)

A receipt lab shows a priced summary. There is no typed coupon input: buttons set the subtotal and code, and Apply computes the discount. This is the shipped [coupon-boundary](labs/coupon-boundary/view.json) view, with each control on one line:

```json
{
  "kind": "receipt",
  "initial": {
    "subtotal": 49900,
    "code": "",
    "discount": 0
  },
  "fields": [{ "path": "discount", "label": "Discount", "format": "rupees" }],
  "controls": [
    { "label": "₹499", "action": { "type": "subtotal", "value": 49900 } },
    { "label": "₹500", "action": { "type": "subtotal", "value": 50000 } },
    { "label": "₹501", "action": { "type": "subtotal", "value": 50100 } },
    { "label": "SAVE10", "action": { "type": "code", "value": "SAVE10" } },
    { "label": "INVALID", "action": { "type": "code", "value": "INVALID" } },
    { "label": "Apply", "action": { "type": "apply" } }
  ]
}
```

State fields for a receipt lab:


| Field      | Type   | Meaning                                                                                                                                                                                               |
| ---------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subtotal` | number | Order subtotal in paise, so `50000` is ₹500. Money is always integer paise, never a decimal. Only `49900`, `50000` and `50100` are permitted.                                                         |
| `code`     | string | Coupon code. It starts as `""`, and a button sets it to `"SAVE10"` or `"INVALID"`. Only those three state values are permitted, and `""` is not a valid `code` action value. There is no typed input. |
| `discount` | number | Discount in paise. The `fields` entry observes it with `path: "discount"` and `format: "rupees"`.                                                                                                     |

| Field | Type | Meaning |
| --- | --- | --- |
| `subtotal` | number | Order subtotal in paise, so `50000` is ₹500. Money is always integer paise, never a decimal. Only `49900`, `50000` and `50100` are permitted. |
| `code` | string | Coupon code. It starts as `""` (no coupon selected), and a button sets it to a declared code. Without `codes`, only `"SAVE10"` and `"INVALID"` are permitted; `""` is never a valid `code` action value or allowlist entry. There is no typed input. |
| `discount` | number | Discount in paise. The `fields` entry observes it with `path: "discount"` and `format: "rupees"`. |


By default, receipt labs allow `SAVE10` and `INVALID`. To teach with different fictional offers, add an optional `codes` allowlist to `view.json`:

```json
"codes": ["SPRING20", "EXPIRED-26", "VIP_15"]
```

- **Bounds:** `1` to `6` unique codes (empty arrays and duplicates are rejected).
- **Format:** Each code must match `/^[A-Z0-9][A-Z0-9_-]{0,19}$/` (1–20 characters, uppercase ASCII letters, digits, `_`, or `-`, starting with a letter or digit). Matching is exact and case-sensitive.
- **Empty state:** `""` remains valid only in receipt state to represent no coupon selected; it is rejected in `view.codes` and `code` actions.
- **Validation:** Only `receipt` labs may declare `codes`. Controls, initial state, fixture actions, fixture expected snapshots, imported Tester assertions, saved session traces, and runtime-produced states must all use declared codes (or `""` in state). Integer paise amounts and discount business logic stay in `step(state, action)`.

Receipt views can also opt into observing the computed total (`subtotal - discount` in integer paise, displayed and tested in rupees) without storing a `total` key in state:

```json
{ "path": "total", "label": "Total", "format": "rupees" }
```

Receipt views can also opt into observing the derived checkout discount percentage (`Math.round((discount * 10000) / subtotal) / 100`) without storing a percentage key in state:

```json
{ "path": "discountPercent", "label": "Discount rate", "format": "percent" }
```

The percentage uses pre-discount integer `subtotal` paise as the denominator, rounds half-up to two decimal places (dropping trailing zeros, e.g. `10%`, `10.02%`, `3.13%`), returns `0` when `subtotal <= 0` or `discount <= 0`, and leaves over-discounts (`discount > subtotal`, e.g. `100.4%`) unclamped so bugs remain visible. In Tester, enter a bare non-negative decimal without the `%` sign (for example `10`, `10.00`, `3.13`, or `0`).

Receipt views can also opt into observing the currently selected coupon code before Apply:

```json
{ "path": "code", "label": "Selected coupon", "format": "text" }
```

In Tester, choose **Selected coupon** and enter the exact code (`SAVE10` or `INVALID`) or leave the expected value blank for no selection (`""` in the receipt state). Use a step before Apply to catch bugs that affect the selected code even when discount and total are unchanged. This optional field does not change the supported coupon actions, state values or existing receipt fixtures.

In `step`, a `subtotal` or `code` action updates that field and resets `discount` to `0`, so a stale discount never survives a change. An `apply` action grants 10% only when `code` is `SAVE10` and `subtotal >= 50000`. The boundary is inclusive: exactly ₹500 qualifies, which is why the fixture case `boundary` expects a `discount` of `5000`, while `below` at `49900` expects `0`. Keep that comparison in `step`, and cover both sides of the boundary in `fixtures.json`.

#### Worked sequence: selecting a code versus applying it

Two different things happen in a receipt lab, and the state shows which one you are looking at. A `code` action records the choice and grants nothing; only `apply` computes a discount. Starting from the `coupon-boundary` initial state (`subtotal: 49900`, `code: ""`, `discount: 0`), the shipped [reference.js](labs/coupon-boundary/reference.js) produces:

| Step | Action | `subtotal` | `code`     | `discount` | What changed                                         |
| ---- | ------ | ---------- | ---------- | ---------- | ---------------------------------------------------- |
| 1    | ₹500   | `50000`    | `""`       | `0`        | `subtotal` only; `discount` is reset to `0`          |
| 2    | SAVE10 | `50000`    | `"SAVE10"` | `0`        | `code` only, and nothing is granted yet              |
| 3    | Apply  | `50000`    | `"SAVE10"` | `5000`     | `discount` only                                      |
| 4    | ₹501   | `50100`    | `"SAVE10"` | `0`        | `subtotal` changes and the granted discount is reset |
| 5    | Apply  | `50100`    | `"SAVE10"` | `5010`     | `discount` only, now 10% of the new subtotal         |

Step 2 is the one that separates a correct implementation from a plausible wrong one. A `step` that grants the discount when the code is selected shows `5000` there instead of `0`, and every later snapshot in the case drifts with it.

The invalid-code control is the same shape with a code that never qualifies:

| Step | Action  | `subtotal` | `code`      | `discount` | What changed                                            |
| ---- | ------- | ---------- | ----------- | ---------- | ------------------------------------------------------- |
| 1    | ₹501    | `50100`    | `""`        | `0`        | `subtotal` only                                         |
| 2    | INVALID | `50100`    | `"INVALID"` | `0`        | `code` only; a new selection drops any earlier discount |
| 3    | Apply   | `50100`    | `"INVALID"` | `0`        | nothing changes                                         |

There is no error field to assert on: an ineligible code leaves `discount` at `0` and the state otherwise untouched. That is also why an implementation that only checks the subtotal, and ignores which code is set, passes the ₹500 case but shows `5010` at step 3 of the invalid control.

These snapshots match the shipped cases: `boundary` in [coupon-boundary/fixtures.json](labs/coupon-boundary/fixtures.json) and `invalid` in [invalid-coupon/fixtures.json](labs/invalid-coupon/fixtures.json). Treat those files as the source of truth and copy the shape into your own `fixtures.json` rather than the numbers above.

#### Translating fixture discounts into Tester assertions

Receipt fixture discounts are stored as integer paise, while the Tester's **Discount** field accepts values in rupees.

To convert a fixture discount into the Tester input, divide the paise value by 100.

For example:

- `5010` paise = ₹50.10, so enter `50.10` in the Tester.
- `5000` paise = ₹50.00, so enter `50.00` in the Tester.
- `0` paise = ₹0.00, so enter `0`.

The Tester accepts decimal numeric input without the ₹ symbol. Do not enter the paise value directly.

For the coupon boundary test, use the ₹500 case (`50000` paise subtotal) to verify the inclusive threshold and expected ₹50 discount. The ₹501 case (`50100` paise subtotal) is a passing control: it should produce a ₹50.10 discount, but does not distinguish an inclusive comparison from a strict comparison.

#### Search shape (`kind: "search"`)

A search lab shows search buttons, a clear button, and the first result. There is no typed query input. This is the shipped [stale-search](labs/stale-search/view.json) view, with each control on one line:

```json
{
  "kind": "search",
  "initial": {
    "query": "",
    "latest": null,
    "pending": [],
    "results": []
  },
  "fields": [{ "path": "results", "label": "First result", "format": "first" }],
  "controls": [
    { "label": "Search ca", "action": { "type": "search", "query": "ca" } },
    { "label": "Search cat", "action": { "type": "search", "query": "cat" } },
    { "label": "Clear", "action": { "type": "clear" } }
  ]
}
```

State fields for a search lab:

| Field     | Type             | Meaning                                                                                                                                                                                                                                                                                    |
| --------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `query`   | string           | Query set by the most recent `search` action, or `""` after `clear`. There is no typed input.                                                                                                                                                                                              |
| `latest`  | number or `null` | ID of the most recent search request, from 1 to 20, or `null` before any search and after `clear`.                                                                                                                                                                                         |
| `pending` | array            | Requests still in flight, as `{ "id": 1, "query": "ca" }` entries with unique IDs from 1 to 20. Pending requests generate delivery controls such as `{ "type": "deliver", "id": 1 }`. A `fields` entry can observe how many there are with `path: "pending.length"` and `format: "count"`. |
| `results` | array            | Result strings for the latest delivered request. The `fields` entry observes the first one with `path: "results"` and `format: "first"`, and how many there are with `path: "results.length"` and `format: "count"`.                                                                       |

The initial search state must have an empty `pending` array. Delivery controls are generated by replaying actions, so every pending request must be created by a `search` action before it can be delivered.

In `step`, a `search` action sets `query` to the action's `query`, sets `latest` to the action's `id`, appends a `{ "id": ..., "query": ... }` entry to `pending`, and resets `results` to `[]`. View search controls omit `id` because the catalog generates the next sequential ID at runtime, but fixture search actions must carry explicit sequential IDs, for example `{ "type": "search", "id": 1, "query": "ca" }`. Pending requests generate delivery controls such as `{ "type": "deliver", "id": 1 }`. A `deliver` action removes the matching pending entry and only writes `results` when its ID matches `latest`, so a late response for an older query is ignored. A `clear` action resets `query`, `latest` and `results` but leaves `pending` intact, so pending requests remain deliverable after clearing and a late delivery still cannot bring results back. The fixture cases `reverse` and `cleared` cover both sequences.

A search lab offers `ca` and `cat` by default. To teach a different domain, add an optional `queries` list to `view.json` with 2 to 6 unique words of 1 to 20 lowercase letters, such as `"queries": ["ap", "apple"]`. Controls, fixture actions, pending entries and snapshots may use only those words.

The count field is optional. Add it when a bug repeats or drops results after the first one, which the first result cannot show:

```json
{ "path": "results.length", "label": "Number of results", "format": "count" }
```

Testers enter a non-negative whole number for the count field.

For example:

| Expected `results` in the fixture | Number of results (Tester input) | First result (Tester input) |
| --------------------------------- | -------------------------------- | --------------------------- |
| `[]`                              | `0`                              | Leave blank                 |
| `["cat #1"]`                      | `1`                              | `cat #1`                    |
| `["cat #1", "cat #2"]`            | `2`                              | `cat #1`                    |

The `first` field observes only the first result, while the `count` field observes the total number of results. If a bug duplicates or drops a result after the first one, checking the count can catch it even when the first result remains correct.

A blank answer means "no result" only for the `first` field. For the `count` field, enter `0` when no matches are expected.

The same format can count the requests that are still waiting. Add it when a bug loses a pending request or keeps a delivered one, which the results cannot show:

```json
{ "path": "pending.length", "label": "Pending requests", "format": "count" }
```

After two searches the count is `2`, and delivering one of them makes it `1`. `clear` leaves the count as it is, because pending requests stay deliverable. A state can hold at most 20 pending requests.

#### Checklist for receipt and search labs

1. Set `kind` to `receipt` or `search` in `view.json` and copy the state shape from the shipped lab of that kind.
2. Declare each read-only observation under `fields` with a `path`, a `label` and a `format` of `quantity`, `rupees`, `first`, `count` or `text`. Do not add `title`, `initialState`, `valueField` or control `id` keys.
3. Declare every button under `controls` with a `label` and an `action` object, use the same action objects in `fixtures.json`, and handle every action type in `step` in `original.js`, `reference.js` and each candidate.
4. Keep money in integer paise, reset `discount` when the subtotal or code changes, and give fixture search actions explicit sequential IDs while leaving `id` out of view search controls.
5. Run the catalog validation and the lab tests before opening the pull request, and include the full state after each action in your evidence.

### When to change the revision

Saved progress is stored under `breaklab:v1:<lab id>:<revision>`. Increase `revision` in `manifest.json` when a change makes saved answers, actions or earned credit wrong.

No new revision is needed for copy-only changes that keep the same meaning:

- Rewording the title, report, hints, debrief, or the label of a cause or reason.
- Renaming a fixture ID. Saved progress stores actions, not fixture IDs. Update `example` in `manifest.json` if it uses the old ID.

Use a new revision when you:

- Change `original.js`. Otherwise learners with saved progress keep the old code.
- Rename or remove a cause, reason or candidate ID, or add a candidate.
- Change controls, actions or view fields that saved traces and tests use.
- Change the correct answer or grading: `cause`, `target`, `reference.js`, or a candidate's code, verdict or reason. Otherwise old credit can remain.

A new revision starts with fresh progress. The older JavaScript draft can be restored in the Developer role with **Recover older draft**, if it differs from the new `original.js`. If `original.js` changed, this can be the old starting code, even if the learner never edited it. Traces, hints, tests, reviews and earned credit are not carried over.

Without a new revision, saved IDs or actions that no longer exist can reset all progress for that lab, including the draft.

Reviewers: check changes against the saved fields in [src/session/index.ts](src/session/index.ts): `source`, `traces`, `event`, `cause`, `test`, `accepted`, `candidate`, `reviews`, `hints` and `earned`.

### Choose a canonical fixture

The `example` field in `manifest.json` names one fixture in `fixtures.json`. Developer and Reviewer replay its actions with **Load example**. Before choosing it:

- [ ] It shows the reported symptom: the original fails and the reference matches every step.
- [ ] Every action can be performed with the ordinary simulation controls, so a Detective can reproduce it without Load example.
- [ ] In the Detective role, performing the sequence by hand shows the unexpected behavior at the recorded step.
- [ ] It is as short as possible while still showing the bug.

For example, [cart-capacity](labs/cart-capacity) uses `capacity`: add a notebook twice. The first Add reaches 20, and the second wraps the count to 0 in the original.

```json
"example": "capacity"
```

Other fixtures can stay in the suite without being the example. `pencil` also catches a patch that counts both products toward one limit, and `remove-add` is a control that the original passes.

### Validate and submit

Run the focused audit with your folder ID in place of `vanishing-cart`. Confirm that one matching test ran. The catalog parses every folder during discovery.

```sh
npm test -- src/content/catalog.test.ts -t "audit lab vanishing-cart$"
```

A broken lesson stops the run with the file and field to fix. For example, `"format": "euros"` in the first field of `view.json` reports:

```text
labs/vanishing-cart/view.json: fields[0].format: Invalid option: expected one of "quantity"|"rupees"|"first"|"count"
```

Positions count from zero, so `fields[0]` is the first field. Search for the wrong value, correct it and run the audit again.

macOS, Linux or Git Bash:

```sh
grep -n '"format"' labs/vanishing-cart/view.json
npm test -- src/content/catalog.test.ts -t "audit lab vanishing-cart$"
```

Windows PowerShell:

```powershell
Select-String -Path labs\vanishing-cart\view.json -Pattern '"format"'
npm test -- src/content/catalog.test.ts -t 'audit lab vanishing-cart$'
```

To see which fixtures distinguish each patch from the reference, run the local report with your lab ID. If the lab folder contains any extra `.js` file not used as `original.js`, `reference.js`, or a declared candidate in `candidates.json`, the report lists it under `Unreferenced JavaScript files:`. Remove abandoned patches or declare them in `candidates.json` before submitting.

```sh
npm run report -- coupon-boundary
```

The command runs the same bounded QuickJS audit before printing the table. The list above the table shows the expected Reviewer verdict for each patch, taken from `approve` in `candidates.json`. Each cell shows `pass` or the first mismatching event, counted from 1. For example, `below` and `change` catch the `lower` patch at events 2 and 5. They share a pass/fail pattern even though the events differ. These groups are informational. A patch with `none` under distinguishing fixtures matches the reference on every fixture.

To get the exact IDs, `npm run --silent report -- --list` prints every catalog lab ID, one per line, sorted alphabetically. It does not run any lab code.

An unknown ID, invalid lesson, reference mismatch or execution error stops the report with a nonzero exit status. All folders must parse during catalog discovery. If a `--fixture` ID looks like a typo of exactly one fixture, the error suggests that one before the full list.

To investigate a reference mismatch, run `npm run report -- coupon-boundary --details` with the affected lab ID. The error includes the first differing field, for example `discount: expected 5000, observed 0`. Each value is limited to 120 characters. A missing entry is shown as `missing`. The flag also works with `--json` and leaves successful reports unchanged.

To group declared first failure paths after the full audit, add `--group-failures`:

```sh
npm run report -- coupon-boundary --group-failures
npm run report -- coupon-boundary --json --group-failures
```

Each group retains the fixture ID, failing variant (original or candidate), and one-based first failing step. Passing variants are omitted. Groups follow the first path encountered in fixture and variant declaration order. The option works with text, Markdown, JSON and external folders; when `--fixture` is used, the grouping covers only that displayed fixture, while the audit still checks the whole lab. Default output is unchanged.

To see which buttons in `view.json` no fixture presses, add `--controls`:

```sh
npm run report -- coupon-boundary --controls
```

It adds a list of their labels at the end. The list always covers every fixture of the lab, also with `--fixture`. In a search lab, a search control counts as used when a fixture searches for the same query, whatever request ID it got. Deliver buttons come from those searches, so they are not listed. This is only information: an unused control never fails the audit, and some labs leave one untested on purpose. The option also works with `--json` and `--format markdown`.

To find missing transitions, run `npm run report -- vanishing-cart --pairs`. A fixture that adds a notebook and then reloads covers that order only. Two consecutive presses of the same button also count. The report checks all fixtures separately, even with `--fixture`. It ignores generated search IDs. A dynamic Deliver button interrupts the sequence because it is outside the declared controls.

The list follows the declaration order of the first button and then the second. It shows up to 20 missing pairs and indicates when more are omitted. The option works with folder reports, Markdown and JSON. It leaves the audit verdict unchanged.

For scripts, pass `--json` (before or after the lab ID) after the same audit:

```sh
npm run --silent report -- coupon-boundary --json
```

JSON fields:

- `labId`: lab ID string
- `variants`: ordered variant names (`["original", "reference", ...candidateIds]`)
- `expectedVerdicts`: map of candidate ID to `"approve"` or `"request-changes"`
- `fixtures`: array of `{ id, results }`, where `results` maps each variant name to `"pass"` or `{ "failStep": number }`
- `distinguishingFixtures`: map of candidate ID to fixture IDs that fail on that patch
- `identicalPatternGroups`: arrays of fixture IDs that share the same pass/fail pattern across all variants
- `unusedControls`: labels of the controls that no fixture uses, only with `--controls`
- `uncoveredPairs` (only with `--pairs`) contains `pairs` as ordered label pairs, `limit` and `truncated`
- `failurePaths`: grouped declared first failure paths, only with `--group-failures`; each group has a `path` and `failures` entries containing `fixtureId`, `variant` and `failStep`.

For Markdown evidence in GitHub reviews, pass `--format markdown` (or
`--format=markdown`). This prints the same audited matrix as a Markdown table
with stable fixture and variant IDs and escaped cells. Use `--silent` to avoid
npm's command banner when copying the output:

```sh
npm run --silent report -- coupon-boundary --format markdown
npm run --silent report -- coupon-boundary --format markdown --fixture below
```

The Markdown format also works with `--folder <path>`, which audits the whole
external lab.

### Exit codes

The fixture report CLI uses the following exit codes:

- `0` — The report completed successfully. The report is written to stdout.
- `1` — The report failed because of invalid arguments, an unknown lab or fixture ID, an invalid folder or lab, or a failed fixture audit. The error message is written to stderr, and stdout remains empty.

These exit codes apply to both regular lab reports and external folder reports using `--folder`.

Shell scripts can check the exit status directly:

```sh
if npm run --silent report -- coupon-boundary --json; then
  echo "Fixture report succeeded"
else
  echo "Fixture report failed"
  exit 1
fi
```

A failed report can be checked in the same way. For example, using an unknown lab ID:

```sh
npm run --silent report -- unknown-lab-id --json
```

This command:

- Exits with status `1`.
- Writes the error message to stderr, identifying the unknown lab ID.
- Produces no output on stdout.

A shell script can use this nonzero exit status to detect the failure and handle it appropriately.

To see what changed between two revisions of a lab, give the command both folders, the older one first. They can have any name, so you can export the version on `main` next to your own:

```sh
git archive --prefix=before/ origin/main:labs/coupon-boundary | tar -x
npm run compare-labs -- before labs/coupon-boundary
```

If both revisions are commits, branches or tags, you can name them instead. This reads the files from Git, so you need no extra folder and your working tree, staged changes and current branch stay as they are:

```sh
npm run compare-labs -- --refs origin/main my-branch coupon-boundary
```

Changes that you have not committed are not part of this comparison. Use the folders for those.

The first part of the report lists changes that saved answers, traces, tests, drafts or reviews can depend on: the initial state, actions, fields, fixtures, patches, source files, causes, reasons and target. The second part lists wording, labels, credits and order. Add `--json` for the same report as data.

Add `--sections` to also list every evidence section with its number of changes, so a reviewer can see which ones were compared and are unchanged.

Add `--outcomes` to also list every declared outcome in `fixtures.json` that changed from pass to fail or the reverse, for the original and for each patch. This shows when a changed fixture no longer tells one of them from the reference.

To check one saved Tester assertion against the newer lab, put it in a JSON file and pass it with `--assertion`:

```json
{
  "actions": [{ "type": "add", "sku": "notebook" }, { "type": "reload" }],
  "field": "cart.notebook",
  "value": "1",
  "event": 2
}
```

```sh
npm run compare-labs -- --refs origin/main my-branch vanishing-cart --assertion assertion.json
```

The option also works with two folders. Leave out `event` to use the last one. The report names actions and fields that the newer lab no longer has, an event past the trace it can replay, and a value that no longer suits the field's format. It only reads the file you pass, never saved browser data, and it does not run lab code, so it cannot tell whether the expected value is still right.

The command only reads the two revisions. It checks that both are valid labs, but it does not run their code, so use `npm run report` for the audit. Like the report, it also needs every folder in `labs` to parse. It shows both revision numbers and leaves the decision to change the revision to you. If you made a `before` folder, delete it when you are done.

### Checklist for comparing lab revisions

- [ ] Review changes that can affect saved evidence.
- [ ] Check whether presentation changes preserve existing answers.
- [ ] Keep the revision if existing learner evidence remains valid.
- [ ] Increment the revision if existing learner evidence becomes invalid.
- [ ] Run the fixture audit before merging.

Examples:

- **Text-only change:** Changing the title of
  [vanishing-cart](labs/vanishing-cart/manifest.json)
  leaves the saved evidence section empty.
  Keep the existing revision if learner evidence
  remains valid.

- **Behavior change:** Changing the `single` case in
  [fixtures.json](labs/vanishing-cart/fixtures.json)
  from notebook to pencil changes its actions,
  expected states and patch outcomes.
  Increment the revision if saved evidence is
  no longer valid.

See the [comparison tests](src/tooling/compare-labs.test.ts)
for both examples. Run the fixture audit to confirm
the expected outcomes before merging.

For behavior changes, first agree on the expected result and write a regression test. Watch it fail for the intended reason, make the smallest repair, then refactor and run [all checks](README.md#check-your-changes). Play all four roles from direct links and check the debrief. Verify keyboard navigation and a narrow viewport for UI work.

The production promotion guard tests read and execute the shell steps from `.github/workflows/checks.yml` with mocked `gh`, `curl` and `sleep` commands. They are offline and fast, but require Bash on `PATH` (`Git Bash` supplies it on Windows). They do not use credentials, real branches, or network requests.

If the release-guard suite reports a Bash preflight failure, run `bash --version`
from the same terminal used for `npm test`. On Windows, `where.exe bash` shows
every executable PowerShell resolves; `Get-Command bash -All` also lists Bash
entries with their source. Install Git for Windows or enable WSL, ensure the
working executable is on `PATH`, open a new terminal and repeat `bash --version`.

Fork the repository, branch from current `main` and submit one focused PR to `d1vyom/BreakLab:main`. Link the issue, include test results and disclose checks you skipped. Keep dependency and workflow changes separate. Never include tokens or private data.

Review covers reproducibility, teaching value, accessible interactions, safety and automated checks. Address comments in the same PR. After merge, try another role or help reproduce someone else's report.
