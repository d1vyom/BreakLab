# Frequently asked questions

## What is BreakLab?

BreakLab is a set of interactive mini apps for practising debugging in the browser. You reproduce a bug, write a regression test, fix the JavaScript, and review the patch.

## Glossary

- **Trace:** An ordered sequence of actions replayed against a lab from its initial state. Each action produces a state snapshot, allowing BreakLab to track how the application behaves at each step.

- **Fixture:** An author-defined regression test stored in `labs/<lab-id>/fixtures.json`. It contains an action sequence, the full expected state snapshot after each action, and the recorded outcomes for the original implementation and candidate patches.

**Accepted case:** A learner-created regression test from the Tester role. A case is accepted when the selected field's expected value differs from the original implementation and matches the reference implementation at the selected event. The selected event defaults to the final event in the trace, but the Tester can select another event for comparison.

### Example: Vanishing cart

In the Vanishing cart lab:

1. **Trace:** Add two notebooks and reload the cart. This produces a three-action sequence.
2. **Fixture:** The shipped `twice` fixture stores these actions and the expected state after each step. It records that the original implementation loses the notebooks after reloading.
3. **Accepted case:** A learner can reproduce the same sequence, assert that the notebook quantity should be 2, and have the regression test accepted because the original produces 0 while the reference produces 2.

*Note: A BreakLab replay trace is different from a Playwright `trace.zip`, which is used to debug browser tests.*

## Do I need to install anything to try it?

No. The labs are designed to run in the browser. To work on the code locally, follow the setup steps in the README.

## Which Node version should I use locally?

Use the version pinned in .nvmrc. If you use nvm, run nvm use in the repository root before installing dependencies.

## How do I run the tests?

Install dependencies, then use the test scripts in package.json. The repository includes unit tests and Playwright configuration for browser tests.

## What if a lab will not load?

Hard refresh the page, check the browser console for errors, and try a current version of Chrome, Edge, Firefox, or Safari. If the problem remains, note the lab name and the exact console message.

## Can I add a new lab?

Yes. Check CONTRIBUTING.md first, then look at the labs folder for the structure of an existing lab. A good lab has a clear bug, a failing test, and a small fix.

## What does the Tester scratch slot store?

The Tester scratch slot stores one draft assertion for the current lab: its action sequence (`actions`), selected field (`field`), expected value (`value`), and optional selected event (`event`). It is saved with your lab progress in browser storage, so it persists across page reloads when storage is available (and is included in progress backups).

Use **Swap with scratch slot** to exchange the current Tester form with the slot. It is a single-slot swap, not a history or stack of saved drafts:

- On the first swap, your current draft moves into the slot and the Tester form clears (no actions, first field selected, blank expected value).
- Clicking **Swap with scratch slot** again restores the saved scratch draft (including its field, expected value, and optional event) and moves whatever is currently in the form into the slot.
- The status line below the button displays **Scratch slot: N actions** (for example, `Scratch slot: 3 actions`). It shows only the action count, not the saved field, expected value, or event.

Saving or swapping scratch work does not change your accepted case or any earned credit. **Developer** uses only the accepted case created by a successful **Check test**, not the scratch slot.

**Restart simulation** and **Clear steps** do not clear the scratch slot. **Clear lab data** removes it along with your other saved progress for that lab.

### Example: Vanishing cart

1. Open **Vanishing cart → Tester** and click **Load example** (or create a three-action regression test).
2. Click **Swap with scratch slot**. The Tester form is cleared, and the status line shows **Scratch slot: 3 actions**.
3. Reload the page. **Scratch slot: 3 actions** is still saved.
4. Click **Swap with scratch slot** again to restore the three-action draft (along with its field, expected value, and any selected event).
5. Your accepted case and any earned Tester or Developer credit are unaffected throughout.

## How do I move my progress to another browser?

1. In your first browser, open the [Labs page](https://breaklab-three.vercel.app/#/labs) and scroll to **Move your progress** at the bottom.
2. Choose the labs you want and press **Download backup**. The button only appears once you have some progress in a lab.
3. In the other browser, open the same page. Under **Open a backup**, choose the `breaklab-backup.json` file.
4. Check the preview. Nothing has changed yet.
5. Press **Restore** to finish.

If the other browser already has different progress for a lab, you'll see **Replace** and the box won't be ticked. Tick it only if you're happy to delete the progress in that browser.

A lab can't be restored if the backup was saved for a different revision of it.

The backup file can contain your drafts, so check it before you share it.

## I approved the right patch. Why is Reviewer still incomplete?

Each patch needs its own review, and Reviewer is complete only when every patch has been reviewed correctly. For example, Coupon boundary has two patches. After your first correct review, the page shows "1 of 2 patches reviewed · 1 remaining". Select the other patch, check it against the test cases, choose a verdict and a reason, then press **Submit review**.

## Why do I need to enter an expected value after importing a Tester case?

Import JSON restores the action sequence, not an accepted regression
test. The exported file includes full reference snapshots, but importing
it does not turn those snapshots into an assertion or award role credit.

Import clears Expected value and resets Event to the final step.
Choose the Field you want to check, select the Event where the bug
appears, enter the expected value, and click Check test. The test is
accepted only when the reference matches your expectation and the
original does not.

For example, in Stale search:

1. Import a case that searches for ca, searches for cat, delivers cat #2,
   and then delivers ca #1.
2. Select After step 4 under Event and First result under Field.
3. Enter cat #2 under Expected value.
4. Click Check test. The original returns ca #1 while the reference
   returns cat #2, so the regression is caught.

To export an accepted case, complete all four roles and click
Export test case on the lab's Debrief page.

## Where can I get help?

Search existing issues first. Include your browser, operating system, the lab name, and the steps that trigger the problem.
