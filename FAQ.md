# Frequently asked questions

## What is BreakLab?

BreakLab is a set of interactive mini apps for practising debugging in the browser. You reproduce a bug, write a regression test, fix the JavaScript, and review the patch.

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

## Where can I get help?

Search existing issues first. Include your browser, operating system, the lab name, and the steps that trigger the problem.
