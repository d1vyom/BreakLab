import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const cart = "/#/lab/vanishing-cart/";
const reference = readFileSync("labs/vanishing-cart/reference.js", "utf8");
function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
async function waitForEvidence(page: Page) {
  await expect(page.locator("details summary").first()).toContainText(
    /^(Pass|Fail) ·/,
  );
}
test("all four passes require evidence, persist and unlock debrief", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Start investigating/ }).click();
  await button(page, "Add notebook").click();
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await page.getByLabel("First unexpected event").selectOption("2");
  await page.getByLabel("Likely cause").selectOption("restore");
  await button(page, "Check diagnosis").click();
  await expect(page.getByText(/Compare adjacent/)).toBeVisible();
  await page.getByLabel("First unexpected event").selectOption("3");
  await button(page, "Check diagnosis").click();
  await expect(page.getByRole("status")).toHaveText(
    "You found the first divergence and its cause. Roles complete: 1 of 4. Continue to Tester.",
  );
  await page.getByRole("link", { name: /Continue to Tester/ }).click();
  await button(page, "Use replay").click();
  await page.getByLabel("Expected value").fill("1");
  await button(page, "Check test").click();
  await expect(page.getByText(/Expected value must/)).toBeVisible();
  await page.getByLabel("Expected value").fill("2");
  await button(page, "Check test").click();
  await expect(page.getByRole("status")).toContainText(
    "Regression caught. Roles complete: 2 of 4. Continue to Developer.",
  );
  await page.getByRole("link", { name: /Continue to Developer/ }).click();
  await button(page, "Run checks").click();
  await expect(page.getByText(/Your regression test/)).toBeVisible();
  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(reference);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(editor).not.toBeFocused();
  await button(page, "Try draft").click();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await button(page, "Run checks").click();
  await expect(page.getByRole("status")).toContainText(
    "Roles complete: 3 of 4. Continue to Reviewer.",
  );
  await page.getByRole("link", { name: /Continue to Reviewer/ }).click();
  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("seed");
  await button(page, "Submit review").click();
  await expect(page.getByText(/^Find a failing/)).toBeVisible();
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await button(page, "Submit review").click();
  await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /debrief/i })).toBeFocused();
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill("function");
  await button(page, "Run checks").click();
  await expect(page.getByText(/JavaScript syntax/)).toBeVisible();
  await page.goto(cart + "debrief");
  await expect(page.getByText(/3 of 4 roles/)).toBeVisible();
});
test("recovery, hints, reveal and clearing lab data", async ({ page }) => {
  await page.goto(cart + "oops");
  await page.getByRole("link", { name: "All labs" }).click();
  await page.goto(cart + "tester");
  await button(page, "Load example").click();
  await button(page, "Hint 1 of 3").click();
  await expect(page.getByText(/Try adding two/)).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await button(page, "Reveal solution").click();
  await expect(
    page.getByText("Removed", { exact: true }).first(),
  ).toBeVisible();
  await button(page, "Clear lab data").click();
  await expect(button(page, "Hint 1 of 3")).toBeVisible();
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
});
test("developer works without prior roles and syncs across tabs", async ({
  page,
  context,
}) => {
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  const other = await context.newPage();
  await other.goto(cart + "developer");
  await button(other, "Plain text").click();
  await other.getByLabel("JavaScript draft").fill(reference);
  await button(other, "Run checks").click();
  await expect(other.getByText(/1 of 4 roles/)).toBeVisible();
  await button(page, "Reload changes").click();
  await expect(page.getByLabel("JavaScript draft")).toHaveValue(
    reference.replaceAll("\r", ""),
  );
});

test("tester as last role invalidates earlier developer credit and keeps the learner in the workbench", async ({
  page,
}) => {
  await page.goto(cart + "detective");
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await page.getByLabel("First unexpected event").selectOption("2");
  await page.getByLabel("Likely cause").selectOption("restore");
  await button(page, "Check diagnosis").click();
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
  await page.goto(cart + "reviewer");
  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("seed");
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await button(page, "Submit review").click();
  await expect(page.getByText(/2 of 4 roles/)).toBeVisible();
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill(reference);
  await button(page, "Run checks").click();
  await expect(page.getByText(/3 of 4 roles/)).toBeVisible();
  await page.goto(cart + "tester");
  await button(page, "Load example").click();
  await page.getByLabel("Expected value").fill("2");
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Roles complete: 3 of 4. Continue to Developer.",
  );
  await expect(
    page.getByRole("link", { name: /Continue to Developer/ }),
  ).toBeVisible();
  await expect(page.getByText(/3 of 4 roles/)).toBeVisible();
  await expect(page).toHaveURL(/tester$/);
  await page.getByRole("link", { name: "Continue to Developer" }).click();
  const other = await page.context().newPage();
  await other.goto(cart + "detective");
  await expect(button(page, "Keep this tab")).toBeVisible();
  await button(page, "Run checks").click();
  await expect(page.getByRole("status")).toHaveText(
    /Roles complete: 4 of 4\.$/,
  );
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
  await expect(page).toHaveURL(/developer$/);
  await expect(page.getByRole("link", { name: "View debrief" })).toHaveCount(0);
  await button(page, "Keep this tab").click();
  await expect(page).toHaveURL(/debrief$/);
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
});

async function diagnoseCart(page: Page) {
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await page.getByLabel("First unexpected event").selectOption("2");
  await page.getByLabel("Likely cause").selectOption("restore");
  await button(page, "Check diagnosis").click();
}

test("completion is announced once, not on rechecks or revisits", async ({
  page,
}) => {
  const status = page.getByRole("status");
  const verdict = "You found the first divergence and its cause.";
  const announced = verdict + " Roles complete: 1 of 4. Continue to Tester.";
  await page.goto(cart + "detective");
  await diagnoseCart(page);
  await expect(status).toHaveText(announced);
  await expect(status).toHaveCount(1);
  await button(page, "Hint 1 of 3").click();
  await expect(button(page, "Hint 2 of 3")).toBeVisible();
  await expect(status).toHaveText(announced);
  await button(page, "Check diagnosis").click();
  await expect(status).toHaveText(verdict);
  await page.getByRole("link", { name: "Continue to Tester" }).click();
  // The URL changes before the page does; wait for Tester to render.
  await expect(button(page, "Check test")).toBeVisible();
  await page.goto(cart + "detective");
  await expect(status).toHaveText("");
  await button(page, "Check diagnosis").click();
  await expect(status).toHaveText(verdict);
});

test("a partly reviewed lab does not announce completion", async ({ page }) => {
  const status = page.getByRole("status");
  const verdict = "Your review matches the evidence.";
  await page.goto("/#/lab/coupon-boundary/reviewer");
  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("early");
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await button(page, "Submit review").click();
  await expect(status).toHaveText(verdict);
  await page.getByRole("combobox", { name: "Patch" }).selectOption("strict");
  await expect(page.locator("details summary")).toHaveCount(0);
  await page.getByLabel("Verdict").selectOption("approve");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("integer");
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await button(page, "Submit review").click();
  await expect(status).toHaveText(
    verdict + " Roles complete: 1 of 4. Continue to Detective.",
  );
});

test("completion during a tab conflict announces no hidden destination", async ({
  page,
}) => {
  await page.goto(cart + "detective");
  const other = await page.context().newPage();
  await other.goto(cart + "detective");
  await expect(button(page, "Keep this tab")).toBeVisible();
  await diagnoseCart(page);
  await expect(page.getByRole("status")).toHaveText(
    "You found the first divergence and its cause. Roles complete: 1 of 4.",
  );
  await expect(page.getByRole("link", { name: /Continue to/ })).toHaveCount(0);
});

test("keyboard focus stays on Run during and after failed checks", async ({
  page,
}) => {
  await page.goto(cart + "developer");
  const run = button(page, "Run checks");
  await run.focus();
  await run.press("Enter");
  await expect(run).toBeDisabled();
  await expect(run).toBeFocused();
  await expect(page.getByText(/Some checks failed/)).toBeVisible();
  await expect(run).toBeFocused();
  await expect(
    page.locator("details summary").filter({ hasText: /^Fail ·/ }).first(),
  ).toHaveText(
    "Fail · Two notebooks · Step 3 · cart.notebook (actual: 0, expected: 2)",
  );
});

test("a failed developer rerun hides prior passes and allows retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill(reference);
  const run = button(page, "Run checks");
  const results = page
    .locator("details summary")
    .filter({ hasText: /^(Pass|Fail) ·/ });
  const passed = page.getByText("Every check passed.");
  const credit = page.getByText(/1 of 4 roles/);
  await run.press("Enter");
  await expect(passed).toBeVisible();
  await expect(credit).toBeVisible();
  const firstRun = await results.allTextContents();
  expect(firstRun.length).toBeGreaterThan(0);
  expect(firstRun.every((result) => result.startsWith("Pass ·"))).toBe(true);

  // Fail only the second attempt's workers, including other cases in the suite.
  const worker = "**/assets/worker-*.js";
  await page.route(worker, (route) => route.abort());
  await run.press("Enter");
  const error = page.getByText(/The JavaScript interpreter could not start/);
  await expect(error).toBeVisible();
  const retry = button(page, "Retry");
  await expect(retry).toBeVisible();
  await expect(credit).toBeVisible();
  await expect(results).toHaveCount(0);

  await page.unroute(worker);
  await retry.press("Enter");
  await expect(passed).toBeVisible();
  await expect(error).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await expect(results).toHaveText(firstRun);
  await expect(credit).toBeVisible();
});

test("reviewer shows the first differing field on failed evidence", async ({
  page,
}) => {
  await page.goto(cart + "reviewer");
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await expect(
    page.locator("details summary").filter({ hasText: /^Fail ·/ }).first(),
  ).toHaveText(
    "Fail · Two notebooks · Step 3 · cart.notebook (actual: 1, expected: 2)",
  );
});

test("reviewer filtered single-case run shows the exact differing field and values", async ({
  page,
}) => {
  await page.goto(cart + "reviewer");
  await page.getByLabel("Test case").selectOption("mixed");
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await expect(page.locator("details summary")).toHaveCount(1);
  await expect(page.locator("details summary").first()).toHaveText(
    "Fail · Both products and repeated reload · Step 4 · cart.pencil (actual: 0, expected: 2)",
  );
});

test("coupon lab developer shows the exact differing field and values", async ({
  page,
}) => {
  await page.goto("/#/lab/coupon-boundary/developer");
  await button(page, "Run checks").click();
  await expect(page.getByText(/Some checks failed/)).toBeVisible();
  await expect(
    page.locator("details summary").filter({ hasText: /^Fail ·/ }).first(),
  ).toHaveText(
    "Fail · Exactly ₹500 · Step 3 · discount (actual: 0, expected: 5000)",
  );
});

test("search lab developer shows the exact differing field and values", async ({
  page,
}) => {
  await page.goto("/#/lab/stale-search/developer");
  await button(page, "Run checks").click();
  await expect(page.getByText(/Some checks failed/)).toBeVisible();
  await expect(
    page.locator("details summary").filter({ hasText: /^Fail ·/ }).first(),
  ).toHaveText(
    'Fail · Newest response first · Step 4 · results.0 (actual: "ca #1", expected: "cat #2")',
  );
});

test("a hint does not cancel a running check and works when idle", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Hold the first real worker request until after the attempted activation.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let first = true;
  await page.route("**/src/runner/worker.ts*", async (route) => {
    if (first) {
      first = false;
      await gate;
    }
    await route.continue();
  });
  await page.goto(cart + "developer");
  const run = button(page, "Run checks");
  const hint = button(page, "Hint 1 of 3");
  const status = page.getByRole("status").filter({
    hasText: /Running JavaScript|Some checks failed/,
  });
  const running = page.getByText("Running JavaScript in isolation…", {
    exact: true,
  });
  try {
    await run.click();
    await expect(running).toBeVisible();
    await hint.scrollIntoViewIfNeeded();
    const bounds = (await hint.boundingBox())!;
    // Use the real pointer, not locator.click(), which waits for enabled.
    await page.mouse.click(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    await test.info().attach("after attempted Hint activation", {
      body: JSON.stringify({
        running: await running.isVisible(),
        stop: await button(page, "Stop").isVisible(),
        hint: await hint.isVisible(),
      }),
      contentType: "application/json",
    });
    await expect(running).toBeVisible();
    await expect(hint).toBeDisabled();
    await run.focus();
    await page.keyboard.press("Tab");
    await expect(hint).not.toBeFocused();
    await expect(button(page, "Stop")).toBeFocused();
  } finally {
    release();
  }
  await expect(status).toContainText("Some checks failed.");
  await expect(hint).toBeEnabled();
  await hint.focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Hint 2 of 3")).toBeVisible();
  await expect(status).toContainText("Some checks failed.");
});

test("abandoned reveal dialog leaves the answer hidden and hiding preserves evidence", async ({
  page,
  browser,
}) => {
  await page.goto(cart + "detective");
  const events = page.locator("ol li");
  await button(page, "Add notebook").press("Enter");
  await expect(events).toHaveCount(1);
  await button(page, "Reload shop").press("Enter");
  await expect(events).toHaveCount(2);
  const traceBefore = await events.allTextContents();

  const reveal = button(page, "Reveal solution");
  const hide = button(page, "Hide solution");
  const removed = page.getByText("Removed", { exact: true });
  const credit = page.getByText(/0 of 4 roles/);

  let dismissedMessage = "";
  page.once("dialog", async (dialog) => {
    dismissedMessage = dialog.message();
    await dialog.dismiss();
  });
  await reveal.focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(() => dismissedMessage)
    .toBe("Reveal the solution? This will not award credit.");
  await expect(reveal).toBeVisible();
  await expect(hide).toHaveCount(0);
  await expect(removed).toHaveCount(0);
  await expect(events).toHaveText(traceBefore);
  await expect(credit).toBeVisible();

  const freshContext = await browser.newContext();
  try {
    const fresh = await freshContext.newPage();
    await fresh.goto(cart + "detective");
    const freshEvents = fresh.locator("ol li");
    await button(fresh, "Add notebook").press("Enter");
    await expect(freshEvents).toHaveCount(1);
    await button(fresh, "Reload shop").press("Enter");
    await expect(freshEvents).toHaveCount(2);
    const freshTrace = await freshEvents.allTextContents();

    let acceptedMessage = "";
    fresh.once("dialog", async (dialog) => {
      acceptedMessage = dialog.message();
      await dialog.accept();
    });
    const freshReveal = button(fresh, "Reveal solution");
    const freshHide = button(fresh, "Hide solution");
    await freshReveal.focus();
    await fresh.keyboard.press("Enter");
    await expect
      .poll(() => acceptedMessage)
      .toBe("Reveal the solution? This will not award credit.");
    await expect(freshHide).toBeVisible();
    await expect(
      fresh.getByText("Removed", { exact: true }).first(),
    ).toBeVisible();
    await expect(fresh.getByText(/0 of 4 roles/)).toBeVisible();

    await freshHide.focus();
    await fresh.keyboard.press("Enter");
    await expect(freshReveal).toBeVisible();
    await expect(fresh.getByText("Removed", { exact: true })).toHaveCount(0);
    await expect(freshEvents).toHaveText(freshTrace);
    await expect(fresh.getByText(/0 of 4 roles/)).toBeVisible();
  } finally {
    await freshContext.close();
  }
});
