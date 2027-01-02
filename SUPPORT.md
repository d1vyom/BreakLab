# Support

Thanks for using BreakLab. The labs are intentionally broken, so if something looks wrong, first check whether it is the bug the lab asks you to reproduce and fix.

## Before opening an issue

1. Read the lab instructions and the guides in the `docs` folder.
2. Confirm that you are using the latest version of the `main` branch if you are running BreakLab locally.
3. Check that Node.js matches the version in `.nvmrc`, then reinstall dependencies if the app does not start.
4. Try a hard refresh, and check whether the problem also happens in a private browser window.
5. Search the existing issues to see whether the problem has already been reported.

## Opening an issue

Please include:

- The name of the lab or page where the problem happens.
- A short summary of the problem and what you expected to happen.
- Steps to reproduce it, starting from a fresh page load.
- Your browser and operating system, and your Node.js version if running locally.
- Relevant console errors or screenshots, with personal information removed.

If a lab accepts a fix that should fail, or rejects a fix that should pass, please include the patch or test you submitted.

### Reporting a backup or restore problem

You do not need to attach a progress backup to report a storage or restore problem. Backups can contain unfinished code. Share the smallest useful details instead:

```text
To reproduce this mismatch without sharing real progress, create this synthetic backup file:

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
Expected: The preview would say it cannot be restored because it was saved for revision 2.
What happened: The lab was marked unavailable.
Error message: Cannot be restored. It was saved for revision 2, and this site has revision 1.
```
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
