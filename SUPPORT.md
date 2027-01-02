# Support

Thanks for using BreakLab. The labs are intentionally broken, so if something looks wrong, first check whether it is the bug the lab asks you to reproduce and fix.

## Before opening an issue

1. Read the lab instructions and the guides in the `docs` folder.
2. Confirm that you are using the latest version of the `main` branch if you are running BreakLab locally.
3. Check that Node.js matches the version in `.nvmrc`, then reinstall dependencies if the app does not start.
4. Try a hard refresh, and check whether the problem also happens in a private browser window.
5. Search the existing issues to see whether the problem has already been reported.
6. Include the deployed revision shown in the workshop footer (`Revision: <sha>`, or `Revision: local` in local development) when reporting a problem on a hosted build.

## Testing progress without affecting your regular browser data

When testing changes to progress, drafts, or persistence, use an isolated browser profile. This keeps test data separate from the progress saved in your regular browser profile.

### Option 1: Use a separate Chrome profile

1. Open Chrome and create a separate browser profile for testing.
2. Open the BreakLab application in that profile.
3. Choose a lab and create some sample progress, such as a draft or recorded simulation events.
4. Reload the page.
5. Check that the sample progress is still available.
6. Open the same lab in your regular browser profile and confirm that its existing progress has not been changed.

Do not use your regular browser profile for destructive reset testing.

### Option 2: Use a separate Playwright browser context

When testing with Playwright, create a new browser context for isolated test data:

```js
const context = await browser.newContext();
const page = await context.newPage();
```

A new browser context has its own browser storage, including cookies and local storage. Use a separate context for each independent test scenario.

For example:

1. Create a test context and open BreakLab.
2. Create sample progress in a lab.
3. Reload the page and verify that the progress persists.
4. Create another context and open the same lab.
5. Confirm that the second context does not contain the first context's test data.

Close the test context after testing.

## Understanding progress reset options

BreakLab provides different reset operations. Check what each operation removes before using it.

### Restart simulation

- Clears the current role's events and evidence.
- Restarting the Detective role also clears its credit and event selection.
- Keeps the draft and progress belonging to other roles.

### Restore original

- In the Developer role, restores the original function instead of the current draft.
- Copy your edits before using this option if you want to keep them.
- Keeps saved action sequences and progress belonging to other roles.
- Restoring a changed draft clears Developer credit.

### Clear lab data

- Starts the selected lab fresh.
- Removes drafts, traces, and progress across revisions and roles for that lab.
- Does not clear progress from other labs.
- Does not remove the browser-wide Plain text editor preference.

Use this operation only when you intentionally want to clear the selected lab's progress.

## Backing up and restoring progress

Before performing destructive operations, download a BreakLab backup if you want to preserve your progress. The backup controls are available on the Labs directory page under **Move your progress**.

1. Open the Labs directory page.
2. Find **Move your progress** and download your progress backup.
3. Keep the downloaded backup file somewhere safe.
4. If you need to recover progress, open **Move your progress** and select the saved backup file.
5. Review the backup preview before restoring anything.
6. Select the entries you intend to restore and confirm the restore operation.

Opening a backup for preview does not change saved progress. Conflicting entries are not automatically selected for replacement, so review them carefully before restoring.

**Important:** A backup includes only progress from each lab's current revision. **Clear lab data** removes progress from every revision of that lab. If you have an older-revision draft you want to keep, copy and save it separately before clearing lab data. In the Developer role, **Recover older draft** can load an older draft into the editor, but it replaces the current draft. Copy the current draft first if you want to keep it.

Backups from incompatible lab revisions cannot be restored. If the application detects that progress has changed since the backup preview was opened, review the backup again before continuing.

## Verification checklist

When testing progress persistence or reset behavior:

- [ ] Use an isolated browser profile or Playwright browser context.
- [ ] Create sample progress in a test lab.
- [ ] Reload the page and verify that the progress remains.
- [ ] Check that a separate browser profile or context has independent progress.
- [ ] Verify the intended behavior of the relevant reset operation.
- [ ] Download a backup before destructive testing.
- [ ] Confirm that unrelated labs and regular browser data remain unchanged.

Include the browser profile or context used, the steps performed, and relevant screenshots when reporting a persistence issue. Remove personal information from screenshots.

## Opening an issue

Please include:

- The name of the lab or page where the problem happens.
- A short summary of the problem and what you expected to happen.
- Steps to reproduce it, starting from a fresh page load.
- Your browser and operating system, and your Node.js version if running locally.
- Relevant console errors or screenshots, with personal information removed.

If a lab accepts a fix that should fail, or rejects a fix that should pass, please include the patch or test you submitted.

### Reporting a backup or restore problem

You do not need to attach a progress backup to report a storage or restore problem. Backups can contain unfinished code. Share the smallest useful details instead.

To reproduce this revision mismatch without sharing real progress, create this synthetic backup file:

```json
{
  "format": "breaklab-backup",
  "version": 1,
  "labs": [{ "id": "vanishing-cart", "revision": 2 }]
}
```

```text
Browser and version: Firefox 134
Operating system: macOS 15
Lab and current revision: vanishing-cart, revision 1
What I did: Opened the synthetic backup shown above.
Expected: The backup would be available to restore.
What happened: The lab was listed as unavailable.
Error message: Cannot be restored. It was saved for revision 2, and this site has revision 1.
```

Use a synthetic reproduction when the problem depends on progress content. If you share a screenshot or small example, remove private draft code and personal information first. Do not attach the original backup file.

### Example grading bug report

The following is a fictional example, not a known bug.

**Lab link or failing command**

- Lab: `#/lab/vanishing-cart/tester`
- Role: Tester
- Environment: Chromium on macOS

**Steps to reproduce**

1. Open the Tester role with a fresh lab session.
2. Select Add notebook twice.
3. Select Reload shop.
4. Choose Notebook quantity (`cart.notebook`).
5. Select event 3 and enter `2` as the expected value.
6. Select Check test.

**Expected and actual results**

- Expected: The regression test passes because the original returns 0
  notebooks and the reference returns 2.
- Actual (fictional): The test is rejected with the feedback
  "The original also passes."

**Error output**

Include only relevant console errors, if any. Do not include browser
storage dumps, personal information or unrelated session data.

## Security problems

Do not report security vulnerabilities in a public issue. Follow the guidance in `SECURITY.md` instead.