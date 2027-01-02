import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const cart = "/#/lab/vanishing-cart/";
const reference = readFileSync("labs/vanishing-cart/reference.js", "utf8");
const original = readFileSync("labs/vanishing-cart/original.js", "utf8");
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
  await expect(page.locator("details summary").filter({ hasText: "Your regression test" }))
    .toHaveText("Fail · Your regression test · Step 3 · Reload shop · cart.notebook (actual: 0, expected: 2)");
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
  await page.goto(cart + "reviewer");
  for (const field of ["Verdict", "Reason"]) {
    const select = page.getByRole("combobox", { name: field });
    const previous = await select.inputValue();
    await select.selectOption(field === "Verdict" ? "approve" : "");
    await expect(page.getByText(/3 of 4 roles/)).toBeVisible();
    await expect(page.getByText(/· Reviewed/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "View debrief" })).toHaveCount(
      0,
    );
    await select.selectOption(previous);
    await expect(page.getByText(/3 of 4 roles/)).toBeVisible();
    await button(page, "Run evidence").click();
    await waitForEvidence(page);
    await button(page, "Submit review").click();
    await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();
    await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
    await page.goto(cart + "reviewer");
  }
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
  const visibleHints = page.getByText(/^Hint \d+ · /);
  await expect(visibleHints).toHaveCount(0);
  const firstHint = button(page, "Reveal hint 1 of 3");
  await expect(firstHint).toHaveText("Hint 1 of 3");
  await firstHint.click();
  await expect(page.getByText(/Try adding two/)).toBeVisible();
  await expect(visibleHints).toHaveCount(1);
  await expect(button(page, "Reveal hint 2 of 3")).toHaveText("Hint 2 of 3");
  await page.reload();
  await expect(visibleHints).toHaveCount(1);
  const secondHint = button(page, "Reveal hint 2 of 3");
  await expect(secondHint).toHaveText("Hint 2 of 3");
  await secondHint.click();
  await expect(visibleHints).toHaveCount(2);
  const thirdHint = button(page, "Reveal hint 3 of 3");
  await expect(thirdHint).toHaveText("Hint 3 of 3");
  await thirdHint.click();
  await expect(visibleHints).toHaveCount(3);
  await expect(page.getByRole("button", { name: /hint/i })).toHaveCount(0);
  page.on("dialog", (d) => d.accept());
  await button(page, "Reveal solution").click();
  await expect(
    page.getByText("Removed", { exact: true }).first(),
  ).toBeVisible();
  await button(page, "Clear lab data").click();
  await expect(button(page, "Reveal hint 1 of 3")).toHaveText("Hint 1 of 3");
  await expect(visibleHints).toHaveCount(0);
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
  await other.getByLabel("JavaScript draft").fill(reference);
  await button(other, "Run checks").click();
  await expect(other.getByText(/1 of 4 roles/)).toBeVisible();
  await button(page, "Reload changes").click();
  await expect(page.getByLabel("JavaScript draft")).toHaveValue(
    reference.replaceAll("\r", ""),
  );
});

test("developer previews return after a refresh with their own source", async ({
  page,
}) => {
  const app = page.getByRole("region", { name: "Stationery shop" });
  const badge = app.getByText(/^(Draft|Original)$/);
  const quantity = app.getByText(/^Notebook quantity/).locator("b");
  const evidence = page.getByRole("region", { name: /^Evidence/ });
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  const draft = page.getByLabel("JavaScript draft");
  await draft.fill(reference);

  await button(page, "Load example").click();
  await expect(evidence).toContainText("Reload shop");
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("0");
  await page.reload();
  await expect(evidence).toContainText("Reload shop");
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("0");

  await button(page, "Try draft").click();
  await expect(badge).toHaveText("Draft");
  await expect(quantity).toHaveText("2");
  await page.reload();
  await expect(evidence).toContainText("Reload shop");
  await expect(badge).toHaveText("Draft");
  await expect(quantity).toHaveText("2");
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
});

test("visiting another role keeps checks running until another tab edits progress", async ({
  page,
  context,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let intercepted = false;
  await page.route("**/assets/worker-*.js", async (route) => {
    intercepted = true;
    await gate;
    await route.continue();
  });
  await page.goto(cart + "developer");
  const run = button(page, "Run checks");
  const keep = button(page, "Keep this tab");
  const other = await context.newPage();
  try {
    await run.press("Enter");
    await expect.poll(() => intercepted).toBe(true);
    await other.goto(cart + "tester");
    await expect(other.getByLabel("Expected value")).toBeVisible();
    await expect(button(page, "Stop")).toBeVisible();
    await expect(keep).toHaveCount(0);
    await expect(run).toBeFocused();
  } finally {
    release();
  }
  await expect(page.getByText(/Some checks failed/)).toBeVisible();
  await expect(run).toBeFocused();
  await other.getByLabel("Expected value").fill("2");
  await expect(keep).toBeVisible();
});

test("editing a previewed draft never relabels its old results", async ({
  page,
}) => {
  const app = page.getByRole("region", { name: "Stationery shop" });
  const badge = app.getByText(/^(Draft|Original)$/);
  const quantity = app.getByText(/^Notebook quantity/).locator("b");
  const evidence = page.getByRole("region", { name: /^Evidence/ });
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  const draft = page.getByLabel("JavaScript draft");
  await draft.fill(reference);
  await button(page, "Try draft").click();
  await expect(quantity).toHaveText("2");

  await draft.fill(reference + "\n// edited");
  await expect(badge).toHaveText("Original");
  await expect(evidence).not.toContainText("Reload shop");
  await page.reload();
  await expect(evidence).toContainText("Reload shop");
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("0");
  await expect(draft).toHaveValue(/\/\/ edited$/);
});

test("a conflicted tab restores its own draft preview, not the other tab's", async ({
  page,
  context,
}) => {
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill(reference);
  await button(page, "Try draft").click();
  const app = page.getByRole("region", { name: "Stationery shop" });
  const quantity = app.getByText(/^Notebook quantity/).locator("b");
  await expect(quantity).toHaveText("2");

  const other = await context.newPage();
  await other.goto(cart + "developer");
  const draft = other.getByLabel("JavaScript draft");
  await draft.fill(original + "\n// other tab");
  await button(other, "Try draft").click();
  await expect(other.getByText("Draft", { exact: true })).toBeVisible();
  await expect(button(page, "Keep this tab")).toBeVisible();

  const roles = page.getByRole("navigation", { name: "Vanishing cart roles" });
  await roles.getByRole("link", { name: /Tester/ }).click();
  await roles.getByRole("link", { name: /Developer/ }).click();
  await expect(page.getByRole("region", { name: /^Evidence/ })).toContainText(
    "Reload shop",
  );
  await expect(app.getByText("Draft", { exact: true })).toBeVisible();
  await expect(quantity).toHaveText("2");
});

test("a conflicted reviewer tab replays its trace on its own patch", async ({
  page,
  context,
}) => {
  const reviewer = "/#/lab/coupon-boundary/reviewer";
  const app = page.getByRole("region", { name: "Coupon desk" });
  const discount = app.getByText(/^Discount/).locator("b");
  const evidence = page.getByRole("region", { name: /^Evidence/ });
  await page.goto(reviewer);
  await button(page, "SAVE10").click();
  await expect(evidence).toContainText("1. SAVE10");
  await button(page, "Apply").click();
  await expect(discount).toHaveText("₹49.9");

  const other = await context.newPage();
  await other.goto(reviewer);
  await other
    .getByRole("combobox", { name: "Patch" })
    .selectOption({ label: "Patch B · Shift by one paisa" });
  await expect(button(page, "Keep this tab")).toBeVisible();

  const roles = page.getByRole("navigation", { name: "Coupon boundary roles" });
  await roles.getByRole("link", { name: /Tester/ }).click();
  await roles.getByRole("link", { name: /Reviewer/ }).click();
  await expect(evidence).toContainText("2. Apply");
  await expect(app.getByText("Patch A · Shift the threshold")).toBeVisible();
  await expect(discount).toHaveText("₹49.9");
});

test("an open Library refreshes when another tab saves progress", async ({
  page,
  context,
}) => {
  await page.goto("/#/");
  const card = page.locator("article").filter({ hasText: "Vanishing cart" });
  const header = page.locator("header");
  await expect(card).toContainText("0 of 4 roles complete");
  await expect(header.getByRole("link", { name: "Start a lab" })).toBeVisible();
  const other = await context.newPage();
  await other.goto(cart + "detective");
  await button(other, "Add notebook").click();
  await button(other, "Reload shop").click();
  await other.getByLabel("First unexpected event").selectOption("2");
  await other.getByLabel("Likely cause").selectOption("restore");
  await button(other, "Check diagnosis").click();
  await expect(other.getByText(/1 of 4 roles/)).toBeVisible();
  await expect(card).toContainText("1 of 4 roles complete");
  await expect(
    card.getByRole("link", { name: "Resume Detective: Vanishing cart" }),
  ).toBeVisible();
  await expect(
    header.getByRole("link", { name: "Resume", exact: true }),
  ).toHaveAttribute("href", /vanishing-cart/);
  await other.goto("/#/lab/coupon-boundary/tester");
  await expect(
    page
      .locator("article")
      .first()
      .getByRole("link", { name: "Resume Tester: Coupon boundary" }),
  ).toBeVisible();
});

test("an open Debrief refreshes when another tab saves progress", async ({
  page,
  context,
}) => {
  await page.goto(cart + "debrief");
  await expect(
    page.getByRole("link", { name: "Resume Detective" }),
  ).toBeVisible();
  const other = await context.newPage();
  await other.goto(cart + "detective");
  await expect(button(other, "Add notebook")).toBeVisible();
  await other.evaluate(() => {
    const key = Object.keys(localStorage).find((k) =>
      k.startsWith("breaklab:v1:vanishing-cart:"),
    )!;
    const progress = JSON.parse(localStorage.getItem(key)!);
    progress.accepted = {
      actions: [{ type: "add", sku: "notebook" }, { type: "reload" }],
      field: "cart.notebook",
      value: "1",
    };
    for (const role of Object.keys(progress.earned))
      progress.earned[role] = true;
    for (const review of Object.values<{ passed: boolean }>(progress.reviews))
      review.passed = true;
    localStorage.setItem(key, JSON.stringify(progress));
  });
  await expect(page.getByText("4 of 4 roles complete")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Accepted regression test steps" }),
  ).toContainText("Reload shop");
  await other.evaluate(() => localStorage.clear());
  await expect(page.getByText("0 of 4 roles complete")).toBeVisible();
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
  await button(other, "Reveal hint 1 of 3").click();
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

for (const change of ["cause", "event", "trace", "restart"]) {
  test(`editing Detective evidence (${change}) requires a new diagnosis`, async ({
    page,
  }) => {
    await page.goto(cart + "detective");
    await diagnoseCart(page);
    const next = page.getByRole("link", { name: "Continue to Tester" });
    await expect(next).toBeVisible();
    await expect(page.getByText(/1 of 4 roles/)).toBeVisible();

    const cause = page.getByLabel("Likely cause");
    const event = page.getByLabel("First unexpected event");
    if (change === "cause") await cause.selectOption("add");
    if (change === "event") await event.selectOption("1");
    if (change === "trace") await button(page, "Add notebook").click();
    if (change === "restart") await button(page, "Restart simulation").click();

    await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
    await expect(next).toBeHidden();
    await page.reload();
    await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
    if (change === "restart") {
      await diagnoseCart(page);
    } else {
      await cause.selectOption("restore");
      await event.selectOption("2");
      await expect(next).toBeHidden();
      await button(page, "Check diagnosis").click();
    }
    await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
    await expect(next).toBeVisible();
  });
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
  await button(page, "Reveal hint 1 of 3").click();
  await expect(button(page, "Reveal hint 2 of 3")).toBeVisible();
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
  await button(other, "Reveal hint 1 of 3").click();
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
    page
      .locator("details summary")
      .filter({ hasText: /^Fail ·/ })
      .first(),
  ).toHaveText(
    "Fail · Two notebooks · Step 3 · Reload shop · cart.notebook (actual: 0, expected: 2)",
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
  const passed = page.getByText(
    /Every check passed\. \d+ of \d+ checks passed\./,
  );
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

test("a failed reviewer rerun clears stale evidence and requires a fresh suite", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/lab/coupon-boundary/reviewer");
  const patch = page.getByRole("combobox", { name: "Patch" });
  const verdict = page.getByLabel("Verdict");
  const reason = page.getByRole("combobox", { name: "Reason" });
  const run = button(page, "Run evidence");
  const submit = button(page, "Submit review");
  const results = page
    .locator("details summary")
    .filter({ hasText: /^(Pass|Fail) ·/ });
  const reviewed = patch.locator('option[value="lower"]');
  const candidate = patch.locator('option[value="strict"]');

  await verdict.selectOption("reject");
  await reason.selectOption("early");
  await run.click();
  await waitForEvidence(page);
  await submit.click();
  await expect(reviewed).toContainText(" · Reviewed");
  await patch.selectOption("strict");
  await verdict.selectOption("approve");
  await reason.selectOption("integer");
  await run.focus();
  await run.press("Enter");
  await waitForEvidence(page);
  const passingRows = await results.allTextContents();
  expect(passingRows.length).toBeGreaterThan(0);
  expect(passingRows.every((row) => row.startsWith("Pass ·"))).toBe(true);

  const worker = "**/assets/worker-*.js";
  await page.route(worker, (route) => route.abort());
  await run.press("Enter");
  const error = page.getByText(/The JavaScript interpreter could not start/);
  await expect(error).toBeVisible();
  await expect(results).toHaveCount(0);
  await expect(reviewed).toContainText(" · Reviewed");
  await expect(candidate).not.toContainText(" · Reviewed");
  await submit.click();
  await expect(
    page.getByText("Approval needs a passing full suite."),
  ).toBeVisible();
  await expect(candidate).not.toContainText(" · Reviewed");

  await page.unroute(worker);
  await button(page, "Retry").press("Enter");
  await expect(results).toHaveText(passingRows);
  await expect(button(page, "Retry")).toHaveCount(0);
  await submit.click();
  await expect(page.getByRole("status")).toContainText(
    "Your review matches the evidence.",
  );
  await expect(reviewed).toContainText(" · Reviewed");
  await expect(candidate).toContainText(" · Reviewed");
});

test("reviewer shows the first differing field on failed evidence", async ({
  page,
}) => {
  await page.goto(cart + "reviewer");
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await expect(
    page
      .locator("details summary")
      .filter({ hasText: /^Fail ·/ })
      .first(),
  ).toHaveText(
    "Fail · Two notebooks · Step 3 · Reload shop · cart.notebook (actual: 1, expected: 2)",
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
    "Fail · Both products and repeated reload · Step 4 · Reload shop · cart.pencil (actual: 0, expected: 2)",
  );
});

test("coupon lab developer shows the exact differing field and values", async ({
  page,
}) => {
  await page.goto("/#/lab/coupon-boundary/developer");
  await button(page, "Run checks").click();
  await expect(page.getByText(/Some checks failed/)).toBeVisible();
  await expect(
    page
      .locator("details summary")
      .filter({ hasText: /^Fail ·/ })
      .first(),
  ).toHaveText(
    "Fail · Exactly ₹500 · Step 3 · Apply · discount (actual: 0, expected: 5000)",
  );
});

test("search lab developer shows the exact differing field and values", async ({
  page,
}) => {
  await page.goto("/#/lab/stale-search/developer");
  await button(page, "Run checks").click();
  await expect(page.getByText(/Some checks failed/)).toBeVisible();
  await expect(
    page
      .locator("details summary")
      .filter({ hasText: /^Fail ·/ })
      .first(),
  ).toHaveText(
    'Fail · Newest response first · Step 4 · Deliver ca #1 · results.0 (actual: "ca #1", expected: "cat #2")',
  );
});

test("a hint does not cancel a running check and works when idle", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The preview server serves Vite’s hashed worker bundle, not the dev source.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let intercepted = false;
  await page.route("**/assets/worker-*.js", async (route) => {
    if (!intercepted) {
      intercepted = true;
      await gate;
    }
    await route.continue();
  });
  await page.goto(cart + "developer");
  const run = button(page, "Run checks");
  const hint = button(page, "Reveal hint 1 of 3");
  const status = page.getByRole("status").filter({
    hasText: /Running JavaScript|Some checks failed/,
  });
  const running = page.getByText("Running JavaScript in isolation…", {
    exact: true,
  });
  try {
    await run.click();
    await expect.poll(() => intercepted).toBe(true);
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
    // Option-Tab includes buttons in macOS WebKit's keyboard navigation.
    const macWebKit = browserName === "webkit" && process.platform === "darwin";
    await page.keyboard.press(macWebKit ? "Alt+Tab" : "Tab");
    await expect(hint).not.toBeFocused();
    await expect(button(page, "Stop")).toBeFocused();
  } finally {
    release();
  }
  await expect(status).toContainText("Some checks failed.");
  await expect(hint).toBeEnabled();
  await hint.focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Reveal hint 2 of 3")).toHaveText("Hint 2 of 3");
  await expect(status).toContainText("Some checks failed.");
});

test("invalid quantity expected value marks, describes, and focuses input", async ({
  page,
}) => {
  await page.goto(cart + "tester");
  await button(page, "Load example").click();
  const input = page.getByLabel("Expected value");
  const status = page.getByRole("status");
  await input.fill("2px");
  await button(page, "Check test").click();
  await expect(status).toHaveText(
    "Add steps and enter a valid expected value for this field.",
  );
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription(
    "Enter the number of items. Add steps and enter a valid expected value for this field.",
  );

  // Repeated invalid submission restores focus again.
  await button(page, "Check test").focus();
  await button(page, "Check test").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");

  // Changing expected value clears stale invalid state.
  await input.fill("2");
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription("Enter the number of items.");
});

test("invalid rupee expected value marks, describes, and focuses input", async ({
  page,
}) => {
  await page.goto("/#/lab/coupon-boundary/tester");
  await button(page, "Load example").click();
  const input = page.getByLabel("Expected value");
  const status = page.getByRole("status");
  await input.fill("₹50");
  await button(page, "Check test").click();
  await expect(status).toHaveText(
    "Add steps and enter a valid expected value for this field.",
  );
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription(
    "Enter an amount in rupees, without the ₹ sign. Add steps and enter a valid expected value for this field.",
  );
});

test("changing field or succeeding clears invalid expected state", async ({
  page,
}) => {
  await page.goto(cart + "tester");
  await button(page, "Load example").click();
  const input = page.getByLabel("Expected value");
  const field = page.getByLabel("Field");
  const status = page.getByRole("status");

  await input.fill("2px");
  await button(page, "Check test").click();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toBeFocused();

  await field.selectOption("cart.pencil");
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription("Enter the number of items.");

  await field.selectOption("cart.notebook");
  await input.fill("2px");
  await button(page, "Check test").click();
  await expect(input).toHaveAttribute("aria-invalid", "true");

  await input.fill("2");
  await button(page, "Check test").click();
  await expect(status).toContainText("Regression caught.");
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription("Enter the number of items.");
});

test("missing steps keep guidance in status without marking or focusing input", async ({
  page,
}) => {
  await page.goto(cart + "tester");
  const input = page.getByLabel("Expected value");
  const status = page.getByRole("status");
  const check = button(page, "Check test");
  await input.fill("2px");
  await check.focus();
  await check.click();
  await expect(status).toHaveText(
    "Add steps and enter a valid expected value for this field.",
  );
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(input).not.toBeFocused();
});

test("search lab preserves hint and keeps empty and text expectations valid", async ({
  page,
}) => {
  await page.goto("/#/lab/stale-search/tester");
  await button(page, "Load example").click();
  const input = page.getByLabel("Expected value");
  const hintId = await input.getAttribute("aria-describedby");
  expect(hintId).toBeTruthy();
  await expect(page.locator(`[id="${hintId}"]`)).toHaveText(
    "Leave blank for no result.",
  );

  await input.fill("");
  await button(page, "Check test").click();
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAttribute("aria-describedby", hintId!);

  await input.fill("cat #2");
  await button(page, "Check test").click();
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAttribute("aria-describedby", hintId!);
});

test("announces session-only storage fallback once without blocking edits", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage unavailable", "QuotaExceededError");
    };
    const log: string[] = [];
    (window as unknown as { __statusAdditions: string[] }).__statusAdditions =
      log;
    const observeStatus = (el: Element) => {
      const mo = new MutationObserver((records) => {
        for (const r of records) {
          if (r.type === "childList") {
            for (const node of r.addedNodes) {
              const text = node.textContent?.trim();
              if (text) log.push(text);
            }
          } else if (r.type === "characterData") {
            const text = r.target.textContent?.trim();
            if (text) log.push(text);
          }
        }
      });
      mo.observe(el, { childList: true, characterData: true, subtree: true });
    };
    const docObserver = new MutationObserver(() => {
      const el = document.querySelector('[role="status"]');
      if (el) {
        observeStatus(el);
        docObserver.disconnect();
      }
    });
    docObserver.observe(document, { childList: true, subtree: true });
  });

  await page.goto(cart + "detective");
  const status = page.getByRole("status");
  await expect(status).toHaveCount(1);
  await expect(status).toHaveAttribute("aria-atomic", "false");
  await expect(status).toHaveText("Session only · Storage unavailable");
  await expect(
    page.getByText("Session only · Storage unavailable").first(),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Edits remain functional in session memory and do not re-announce the warning.
  await button(page, "Add notebook").click();
  await expect(
    page.getByRole("heading", { name: "Evidence · 1 event" }),
  ).toBeVisible();

  // Trigger a subsequent verdict/status update while storage remains unavailable.
  await page.getByLabel("First unexpected event").selectOption("1");
  await page.getByLabel("Likely cause").selectOption("add");
  await button(page, "Check diagnosis").click();
  await expect(status).toContainText("Reproduce the reported symptom first.");
  await expect(status).toContainText("Session only · Storage unavailable");
  await expect(status).toHaveCount(1);
  await expect(
    page.getByText("Session only · Storage unavailable").first(),
  ).toBeVisible();

  const additions = await page.evaluate(
    () =>
      (window as unknown as { __statusAdditions: string[] }).__statusAdditions,
  );
  const warningAdditions = additions.filter((t) =>
    t.includes("Session only · Storage unavailable"),
  );
  expect(warningAdditions).toHaveLength(1);
  expect(
    additions.some((t) => t.includes("Reproduce the reported symptom first.")),
  ).toBe(true);
});
test("developer reports passed and total checks including learner case", async ({
  page,
}) => {
  await page.goto(cart + "developer");

  const status = page.getByRole("status");
  const results = page
    .locator("details summary")
    .filter({ hasText: /^(Pass|Fail) ·/ });

  async function checkSummary() {
    await button(page, "Run checks").click();
    await expect(status).toContainText(/\d+ of \d+ checks passed\./);

    const rows = await results.allTextContents();
    const passed = rows.filter((row) => row.startsWith("Pass ·")).length;

    expect(rows.length).toBeGreaterThan(0);
    await expect(status).toContainText(
      `${passed} of ${rows.length} checks passed.`,
    );

    return { passed, total: rows.length };
  }

  // Original draft
  const originalResult = await checkSummary();
  expect(originalResult.passed).toBeLessThan(originalResult.total);
  // Fixed draft
  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill(reference);

  const fixed = await checkSummary();
  expect(fixed.passed).toBe(fixed.total);
  expect(fixed.total).toBe(originalResult.total);

  // Accept a learner regression case
  await page.goto(cart + "tester");
  await button(page, "Load example").click();
  await page.getByLabel("Expected value").fill("2");
  await button(page, "Check test").click();
  await expect(status).toContainText("Regression caught.");

  await page.goto(cart + "developer");
  await page.getByLabel("JavaScript draft").fill(original);

  const acceptedOriginal = await checkSummary();
  expect(acceptedOriginal.total).toBe(originalResult.total + 1);
  expect(acceptedOriginal.passed).toBe(originalResult.passed);

  await page.getByLabel("JavaScript draft").fill(reference);
  const accepted = await checkSummary();
  expect(accepted.total).toBe(fixed.total + 1);
  expect(accepted.passed).toBe(accepted.total);
});

test("Restart simulation is disabled until the first event and after undoing it", async ({
  page,
}) => {
  await page.goto(cart + "detective");
  const restart = button(page, "Restart simulation");
  await expect(restart).toBeDisabled();
  await expect(restart).toHaveAccessibleDescription("Evidence · 0 events");
  await button(page, "Add notebook").click();
  await expect(restart).toBeEnabled();
  await expect(restart).toHaveAccessibleDescription("Evidence · 1 event");
  await button(page, "Undo last event").click();
  await expect(restart).toBeDisabled();
  await expect(restart).toHaveAccessibleDescription("Evidence · 0 events");
});

test("Restart simulation describes the current trace and clears it by keyboard", async ({
  page,
}) => {
  await page.goto(cart + "detective");
  await diagnoseCart(page);
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
  const restart = button(page, "Restart simulation");
  await expect(restart).toHaveAccessibleDescription("Evidence · 2 events");
  await button(page, "Undo last event").press("Tab");
  await expect(restart).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(restart).toBeDisabled();
  await expect(restart).toHaveAccessibleDescription("Evidence · 0 events");
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
});

test("Restart simulation keeps the Developer draft and earned credit", async ({
  page,
}) => {
  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  const draft = page.getByLabel("JavaScript draft");
  await draft.fill(reference);
  await button(page, "Run checks").click();
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
  await button(page, "Add notebook").click();
  const restart = button(page, "Restart simulation");
  await expect(restart).toHaveAccessibleDescription("Evidence · 1 event");
  await restart.press("Space");
  await expect(restart).toBeDisabled();
  await expect(draft).toHaveValue(reference);
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
});

test("simulation enforces the 20-event cap and recovers on restart", async ({
  page,
}) => {
  await page.goto(cart + "detective");
  const app = page.getByRole("region", { name: "Stationery shop" });
  const evidence = page.getByRole("region", { name: /^Evidence/ });
  const heading = evidence.getByRole("heading", { level: 2 });
  const entries = evidence.locator("ol > li");
  const quantity = app.getByText(/^Notebook quantity/).locator("b");
  const limitMessage = app.getByText(
    "20 event limit reached. Restart to try again.",
    { exact: true },
  );
  const controlNames = [
    "Add notebook",
    "Add pencil",
    "Reload shop",
    "Clear cart",
  ];

  for (let i = 0; i < 10; i++) {
    await app
      .getByRole("button", { name: "Add notebook", exact: true })
      .click();
    await expect(entries).toHaveCount(i * 2 + 1);
    await expect(quantity).toHaveText("1");
    await app.getByRole("button", { name: "Reload shop", exact: true }).click();
    await expect(entries).toHaveCount(i * 2 + 2);
    await expect(quantity).toHaveText("0");
  }

  await expect(heading).toHaveText("Evidence · 20 events");
  await expect(entries).toHaveCount(20);
  await expect(entries.first()).toContainText("1. Add notebook");
  await expect(entries.last()).toContainText("20. Reload shop");
  await expect(limitMessage).toBeVisible();
  for (const name of controlNames) {
    await expect(app.getByRole("button", { name, exact: true })).toHaveCount(0);
  }

  await button(page, "Restart simulation").click();
  await expect(limitMessage).toHaveCount(0);
  for (const name of controlNames) {
    await expect(app.getByRole("button", { name, exact: true })).toBeEnabled();
  }
  await expect(heading).toHaveText("Evidence · 0 events");
  await expect(entries).toHaveCount(0);
  await expect(
    evidence.getByText(
      "Use the app to record an event. Watch how the values change here.",
      { exact: true },
    ),
  ).toBeVisible();

  await app.getByRole("button", { name: "Add notebook", exact: true }).click();
  await expect(heading).toHaveText("Evidence · 1 event");
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText("1. Add notebook");
  await expect(quantity).toHaveText("1");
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
  await expect(reveal).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("region", { name: "Solution" })).toHaveCount(0);
  await expect(hide).toHaveCount(0);
  await expect(removed).toHaveCount(0);
  await expect(events).toHaveText(traceBefore);
  await expect(events.first()).toBeVisible();
  await expect(events.nth(1)).toBeVisible();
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
    await expect(freshHide).toHaveAttribute("aria-expanded", "true");
    const solution = fresh.getByRole("region", { name: "Solution" });
    await expect(solution).toBeVisible();
    await expect(freshHide).toHaveAttribute(
      "aria-controls",
      (await solution.getAttribute("id"))!,
    );
    await expect(
      fresh.getByText("Removed", { exact: true }).first(),
    ).toBeVisible();
    await expect(fresh.getByText(/0 of 4 roles/)).toBeVisible();

    await freshHide.focus();
    await fresh.keyboard.press("Enter");
    await expect(freshReveal).toBeVisible();
    await expect(freshReveal).toHaveAttribute("aria-expanded", "false");
    await expect(solution).toHaveCount(0);
    await expect(fresh.getByText("Removed", { exact: true })).toHaveCount(0);
    await expect(freshEvents).toHaveText(freshTrace);
    await expect(freshEvents.first()).toBeVisible();
    await expect(freshEvents.nth(1)).toBeVisible();
    await expect(fresh.getByText(/0 of 4 roles/)).toBeVisible();
  } finally {
    await freshContext.close();
  }
});

test("Restore original keeps the draft when dismissed and persists when accepted", async ({
  page,
}) => {
  const prompt = "Replace this draft with the original function?";
  const expectedOriginal = original.replaceAll("\r", "");
  const edited = "// custom draft\n" + expectedOriginal;
  const saved = page.getByText("Saved on this device", { exact: true });

  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  const draft = page.getByLabel("JavaScript draft");
  await draft.fill(edited);
  await expect(draft).toHaveValue(edited);
  await expect(saved).toBeVisible();

  const dialogs: Array<{ type: string; message: string }> = [];
  page.once("dialog", async (dialog) => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    await dialog.dismiss();
  });
  await button(page, "Restore original").click();
  expect(dialogs).toEqual([{ type: "confirm", message: prompt }]);
  await expect(draft).toHaveValue(edited);
  await expect(saved).toBeVisible();

  page.once("dialog", async (dialog) => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    await dialog.accept();
  });
  await button(page, "Restore original").click();
  expect(dialogs).toEqual([
    { type: "confirm", message: prompt },
    { type: "confirm", message: prompt },
  ]);
  await expect(draft).toHaveValue(expectedOriginal);
  await expect(saved).toBeVisible();

  await page.reload();
  await expect(draft).toHaveValue(expectedOriginal);
});

async function completeCartLab(page: Page) {
  await diagnoseCart(page);
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
  await page.getByRole("link", { name: /Continue to Tester/ }).click();
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();

  await button(page, "Load example").click();
  await page.getByLabel("Expected value").fill("2");
  await button(page, "Check test").click();
  await expect(page.getByText(/2 of 4 roles/)).toBeVisible();
  await page.getByRole("link", { name: /Continue to Developer/ }).click();
  await expect(page.getByText(/2 of 4 roles/)).toBeVisible();

  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill(reference);
  await button(page, "Run checks").click();
  await expect(page.getByText(/3 of 4 roles/)).toBeVisible();
  await page.getByRole("link", { name: /Continue to Reviewer/ }).click();
  await expect(page.getByText(/3 of 4 roles/)).toBeVisible();

  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("seed");
  await button(page, "Run evidence").click();
  await waitForEvidence(page);
  await button(page, "Submit review").click();

  await expect(page).toHaveURL(/debrief$/);
  const debriefHeading = page.getByRole("heading", { name: /debrief/i });
  await expect(debriefHeading).toBeVisible();
  await expect(debriefHeading).toBeFocused();
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();

  await page.goto(cart + "detective");
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
  await page.goto(cart + "debrief");
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
}

test("completes a lab across hash navigation when localStorage is blocked", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
  });
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.goto(cart + "detective");
  await expect(
    page.getByText("Session only · Storage unavailable").first(),
  ).toBeVisible();
  await completeCartLab(page);

  await page.reload();
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("normal storage keeps a completed lab across reload (control)", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.goto(cart + "detective");
  await completeCartLab(page);

  await page.reload();
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("developer cannot continue saved steps after a draft edit until they are replayed", async ({
  page,
}) => {
  const app = page.getByRole("region", { name: "Stationery shop" });
  const badge = app.getByText(/^(Draft|Original)$/);
  const quantity = app.getByText(/^Notebook quantity/).locator("b");
  const evidenceItems = page
    .getByRole("region", { name: /^Evidence/ })
    .locator("ol > li");
  const notice = app.getByText("Replay steps to restore the simulation for Original.");

  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  const draft = page.getByLabel("JavaScript draft");
  await draft.fill(reference);
  await button(page, "Try draft").click();
  await expect(quantity).toHaveText("2");
  await expect(evidenceItems).toHaveCount(3);

  await draft.fill(reference + "\n// changed");
  await expect(notice).toBeVisible();
  await expect(quantity).toHaveCount(0);
  await expect(button(page, "Add notebook")).toHaveCount(0);
  await expect(button(page, "Reload shop")).toHaveCount(0);

  await button(page, "Replay steps").click();
  await expect(quantity).toHaveText("0");
  await expect(evidenceItems).toHaveCount(3);
  await expect(button(page, "Add notebook")).toBeEnabled();
  await button(page, "Try draft").click();
  await expect(badge).toHaveText("Draft");
  await expect(quantity).toHaveText("2");
  await button(page, "Add notebook").click();
  await expect(quantity).toHaveText("3");
  await expect(evidenceItems).toHaveCount(4);

  // A draft that cannot run keeps its message, and Original is still one click away.
  await draft.fill("function step( {");
  await expect(notice).toBeVisible();
  await button(page, "Try draft").click();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(notice).toBeVisible();
  await expect(button(page, "Add notebook")).toHaveCount(0);
  await button(page, "Try original").click();
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("1");
  await expect(evidenceItems).toHaveCount(4);

  // Editing the draft leaves a preview of Original alone.
  await draft.fill(reference);
  await expect(quantity).toHaveText("1");
  await expect(button(page, "Add notebook")).toBeEnabled();
});

test("developer can switch the same trace between Draft and Original without losing progress", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const app = page.getByRole("region", { name: "Stationery shop" });
  const badge = app.getByText(/^(Draft|Original)$/);
  const quantity = app.getByText(/^Notebook quantity/).locator("b");
  const evidence = page.getByRole("region", { name: /^Evidence/ });
  const results = page
    .locator("details summary")
    .filter({ hasText: /^(Pass|Fail) ·/ });
  const expectedReference = reference.replaceAll("\r", "");
  const evidenceItems = evidence.locator("ol > li");
  const originalTrace = [
    /1\. Add notebook.*0 → 1.*0 → 0/,
    /2\. Add notebook.*1 → 2.*0 → 0/,
    /3\. Reload shop.*2 → 0.*0 → 0/,
  ];
  const draftTrace = [
    /1\. Add notebook.*0 → 1.*0 → 0/,
    /2\. Add notebook.*1 → 2.*0 → 0/,
    /3\. Reload shop.*2 → 2.*0 → 0/,
  ];

  await page.goto(cart + "developer");
  await button(page, "Plain text").click();
  const draft = page.getByLabel("JavaScript draft");
  await draft.fill(reference);
  await button(page, "Run checks").click();
  await expect(page.getByText(/Every check passed\./)).toBeVisible();
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
  const firstRun = await results.allTextContents();
  expect(firstRun.length).toBeGreaterThan(0);

  await button(page, "Add notebook").click();
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("0");
  await expect(evidenceItems).toHaveText(originalTrace);

  await button(page, "Try draft").click();
  await expect(badge).toHaveText("Draft");
  await expect(quantity).toHaveText("2");
  await expect(evidenceItems).toHaveText(draftTrace);

  const tryOriginal = button(page, "Try original");
  await tryOriginal.focus();
  await tryOriginal.press("Enter");
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("0");
  await expect(evidenceItems).toHaveText(originalTrace);
  await expect(draft).toHaveValue(expectedReference);
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
  await expect(results).toHaveText(firstRun);
  await expect(page.getByText(/Stale results/)).toHaveCount(0);

  await button(page, "Load example").click();
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("0");

  await page.reload();
  await expect(badge).toHaveText("Original");
  await expect(quantity).toHaveText("0");
  await expect(evidence).toContainText("Reload shop");
  await expect(draft).toHaveValue(expectedReference);
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();

  await button(page, "Try draft").click();
  await expect(badge).toHaveText("Draft");
  await expect(quantity).toHaveText("2");
  await page.reload();
  await expect(badge).toHaveText("Draft");
  await expect(quantity).toHaveText("2");
  await expect(draft).toHaveValue(expectedReference);
  await expect(page.getByText(/1 of 4 roles/)).toBeVisible();
});

for (const destination of ["Library", "browser Back"] as const) {
  test(`a pending Developer draft survives navigation to ${destination}`, async ({
    page,
  }) => {
    const otherSource = "function step(state) { return state; } // second lab";
    const source = "function step(state) { return state; } // first lab";
    const key = (id: string) => `breaklab:v1:${id}:`;
    const saved = (id: string) =>
      page.evaluate((prefix) => {
        const k = Object.keys(localStorage).find((name) => name.startsWith(prefix));
        return k ? JSON.parse(localStorage.getItem(k)!) : null;
      }, key(id));

    await page.goto("/#/lab/coupon-boundary/developer");
    await button(page, "Plain text").click();
    await page.getByLabel("JavaScript draft").fill(otherSource);
    await expect.poll(async () => (await saved("coupon-boundary"))?.source).toBe(otherSource);
    await page.getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Labs", exact: true }).click();
    const otherBefore = await saved("coupon-boundary");
    expect(otherBefore.source).toBe(otherSource);

    // Hold only the draft debounce so navigation always happens while saving.
    await page.evaluate(() => {
      const timeout = window.setTimeout.bind(window);
      window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) =>
        timeout(handler, delay === 300 ? 60000 : delay, ...args)) as typeof window.setTimeout;
      location.hash = "/lab/vanishing-cart/developer";
    });
    await expect(page.getByLabel("JavaScript draft")).toBeVisible();
    const editor = page.getByLabel("JavaScript draft");
    const previous = (await saved("vanishing-cart")).source;
    await editor.fill(source);
    expect((await saved("vanishing-cart")).source).toBe(previous);

    if (destination === "Library") {
      await page.getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Labs", exact: true }).click();
    } else {
      await page.goBack();
    }
    await expect(page).toHaveURL(/#\/labs$/);
    await expect.poll(async () => (await saved("vanishing-cart"))?.source).toBe(source);
    await page.evaluate(() => { location.hash = "/lab/vanishing-cart/developer"; });
    await expect(page.getByLabel("JavaScript draft")).toBeVisible();
    await expect(page.getByLabel("JavaScript draft")).toHaveValue(source);
    expect(await saved("coupon-boundary")).toEqual(otherBefore);
    await page.evaluate(() => { location.hash = "/lab/coupon-boundary/developer"; });
    await expect(page.getByLabel("JavaScript draft")).toBeVisible();
    await expect(page.getByLabel("JavaScript draft")).toHaveValue(otherSource);
  });
}
test("Developer says whether the exact draft has passed", async ({ page }) => {
  const untouched = page.getByText(/^This is the original code\./);
  const pending = page.getByText(/^This draft has no passing result\./);
  const passed = page.getByText("This code has passed every check.");
  await page.goto(cart + "developer");
  await expect(untouched).toBeVisible();
  // A failing run is no result to keep.
  await button(page, "Run checks").click();
  await waitForEvidence(page);
  await expect(untouched).toBeVisible();

  await button(page, "Plain text").click();
  const editor = page.getByLabel("JavaScript draft");
  await editor.fill(reference);
  await expect(pending).toBeVisible();
  await expect(untouched).toHaveCount(0);
  await button(page, "Run checks").click();
  await expect(passed).toBeVisible();
  await expect(button(page, "Run checks")).toHaveAccessibleDescription(
    "This code has passed every check.",
  );

  // The result belongs to this code, also after a reload, and not to the next edit.
  await page.reload();
  await expect(passed).toBeVisible();
  await editor.fill(reference + "\n// one more line");
  await expect(pending).toBeVisible();
  await button(page, "Run checks").click();
  await expect(passed).toBeVisible();

  // Accepting another test takes it back.
  await page.goto(cart + "tester");
  await button(page, "Load example").click();
  await page.getByLabel("Expected value").fill("2");
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();
  await page.goto(cart + "developer");
  await expect(pending).toBeVisible();
  await expect(passed).toHaveCount(0);
});
