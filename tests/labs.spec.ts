import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Lab } from "../src/content";

const coupon = "coupon-boundary",
  search = "stale-search";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function passRole(page: Page, action: string, nextRole: string) {
  const next = page.getByRole("link", {
      name: new RegExp("Continue to " + nextRole),
    }),
    retry = button(page, "Retry");
  for (let attempt = 0; attempt < 3; attempt++) {
    await button(page, attempt === 0 ? action : "Retry").click();
    await expect
      .poll(async () => (await next.isVisible()) || (await retry.isVisible()))
      .toBe(true);
    if (await next.isVisible()) return;
  }
  throw new Error(action + " did not pass after retries.");
}
async function runEvidence(page: Page) {
  const summaries = page.locator("details summary"),
    retry = button(page, "Retry");
  for (let attempt = 0; attempt < 3; attempt++) {
    await button(page, attempt === 0 ? "Run evidence" : "Retry").click();
    await expect
      .poll(
        async () => (await summaries.count()) > 0 || (await retry.isVisible()),
      )
      .toBe(true);
    if ((await summaries.count()) > 0) {
      await expect(summaries.first()).toContainText(/^(Pass|Fail) ·/);
      return;
    }
  }
  throw new Error("Review evidence did not complete after retries.");
}

test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBe("http://127.0.0.1:5318");
});

async function failNextReplay(page: Page) {
  await page.evaluate(() => {
    const Worker = window.Worker;
    window.Worker = new Proxy(Worker, {
      construct() {
        window.Worker = Worker;
        throw new Error("Worker unavailable for one replay");
      },
    });
  });
}

test("replay initial snapshot stays read-only during keyboard navigation", async ({
  page,
}) => {
  await page.goto("/#/lab/vanishing-cart/detective");
  const app = page.getByRole("region", { name: "Stationery shop" });
  const snapshots = app.getByRole("group", { name: "Replay snapshot controls" });
  const previous = snapshots.getByRole("button", { name: "Previous snapshot" });
  const next = snapshots.getByRole("button", { name: "Next snapshot" });
  const live = snapshots.getByRole("button", { name: "Return to live" });
  const notebook = app.getByText(/^Notebook quantity/).locator("b");
  const pencil = app.getByText(/^Pencil quantity/).locator("b");
  const events = page.locator("#Evidence li");
  const addNotebook = button(page, "Add notebook");
  const addPencil = button(page, "Add pencil");

  await addNotebook.click();
  await addPencil.click();
  await expect(snapshots).toContainText("Live (step 2 of 2)");
  await expect(events).toHaveCount(2);
  const originalEvidence = await events.allTextContents();

  await previous.press("Enter");
  await expect(snapshots).toContainText("Viewing step 1 of 2");
  await previous.press("Enter");
  await expect(snapshots).toContainText("Viewing initial state");
  await expect(notebook).toHaveText("0");
  await expect(pencil).toHaveText("0");
  await expect(previous).toBeDisabled();
  for (const name of ["Add notebook", "Add pencil", "Reload shop", "Clear cart"])
    await expect(button(page, name)).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(live).toBeEnabled();

  // Attempt keyboard activation of a disabled action, then confirm that
  // tabbing through the simulation skips the read-only action controls.
  await app.focus();
  await addNotebook.press("Enter");
  await expect(snapshots).toContainText("Viewing initial state");
  await expect(notebook).toHaveText("0");
  await expect(pencil).toHaveText("0");
  await expect(events).toHaveText(originalEvidence);
  await app.focus();
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(snapshots).toContainText("Viewing step 1 of 2");
  await live.press("Space");
  await expect(snapshots).toContainText("Live (step 2 of 2)");
  await expect(notebook).toHaveText("1");
  await expect(pencil).toHaveText("1");
  await expect(events).toHaveText(originalEvidence);

  await expect(addNotebook).toBeEnabled();
  await addNotebook.press("Enter");
  await expect(snapshots).toContainText("Live (step 3 of 3)");
  await expect(notebook).toHaveText("2");
  await expect(events).toHaveCount(3);
});

test("Detective keeps evidence and the selected event when undo replay fails", async ({
  page,
}) => {
  await page.goto("/#/lab/" + coupon + "/detective");
  const events = page.locator("#Evidence ol li b");
  for (const [index, name] of ["₹500", "SAVE10", "Apply"].entries()) {
    await button(page, name).click();
    await expect(events).toHaveCount(index + 1);
  }

  const labels = ["1. ₹500", "2. SAVE10", "3. Apply"];
  const selected = page.getByLabel("First unexpected event");
  const retry = button(page, "Retry");
  await expect(events).toHaveText(labels);
  await selected.selectOption("3");

  await failNextReplay(page);
  await button(page, "Undo last event").click();
  await expect(retry).toBeVisible();
  await expect(events).toHaveText(labels);
  await expect(selected).toHaveValue("3");

  await retry.click();
  await expect(events).toHaveText(labels.slice(0, -1));
  await expect(selected).toHaveValue("");
  await expect(retry).toHaveCount(0);
});

test("Reviewer recovers pending requests and delivery controls after replay fails", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/lab/stale-search/reviewer");
  await button(page, "Search ca").click();
  const pending = page.getByText("Pending requests ca #1");
  const deliver = button(page, "Deliver ca #1");
  await expect(pending).toBeVisible();
  await expect(deliver).toBeEnabled();

  // This lab has one patch. Exercise the selection handler with the same candidate.
  await failNextReplay(page);
  await page.getByRole("combobox", { name: "Patch" }).dispatchEvent("change");
  await expect(button(page, "Replay steps")).toBeVisible();
  await expect(deliver).toHaveCount(0);
  await expect(page.getByText("Pending requests None")).toHaveCount(0);
  await expect(page.locator("#App")).toContainText("Replay steps to restore");
  await button(page, "Replay steps").press("Enter");
  await expect(pending).toBeVisible();
  await expect(deliver).toBeEnabled();
  await expect(page.locator("#Evidence li")).toContainText(["Search ca"]);
});

test("Reviewer retries the selected patch rather than the previous one", async ({
  page,
}) => {
  await page.goto("/#/lab/coupon-boundary/reviewer");
  const patch = page.getByRole("combobox", { name: "Patch" });
  await patch.selectOption("lower");
  await button(page, "SAVE10").click();
  await button(page, "Apply").click();
  await expect(page.locator("#Evidence li")).toHaveCount(2);
  await expect(page.locator("#App")).toContainText("Discount ₹49.9");
  await failNextReplay(page);
  await patch.selectOption("strict");
  await expect(page.locator("#App")).not.toContainText("Discount");
  await button(page, "Replay steps").click();
  await expect(patch).toHaveValue("strict");
  await expect(page.locator("#Evidence li")).toContainText(["SAVE10", "Apply"]);
  await expect(page.getByText("Discount ₹0", { exact: true })).toBeVisible();
});

test("Reviewer leaves snapshot history when another patch is replayed", async ({
  page,
}) => {
  await page.goto("/#/lab/" + coupon + "/reviewer");
  const app = page.locator("#App");
  const badge = app.locator('[class*="badge"]');
  const patch = page.getByRole("combobox", { name: "Patch" });
  const controls = page.getByRole("group", { name: "Replay snapshot controls" });
  const position = controls.locator('[aria-live="polite"]');
  const events = page.locator("#Evidence li");

  await patch.selectOption("lower");
  await button(page, "SAVE10").click();
  await button(page, "Apply").click();
  await expect(events).toHaveCount(2);
  await expect(app.getByText("Discount ₹49.9", { exact: true })).toBeVisible();

  await button(page, "Previous snapshot").click();
  await expect(position).toHaveText("Viewing step 1 of 2: SAVE10");
  await expect(app.getByText("Discount ₹0", { exact: true })).toBeVisible();
  await expect(button(page, "Apply")).toBeDisabled();

  await patch.selectOption("strict");
  await expect(badge).toHaveText("Patch B · Shift by one paisa");
  await expect(position).toHaveText("Live (step 2 of 2): Apply");
  await expect(button(page, "Return to live")).toHaveCount(0);
  await expect(button(page, "Next snapshot")).toBeDisabled();
  await expect(app.getByText("Discount ₹0", { exact: true })).toBeVisible();
  await expect(events.nth(1)).toContainText("Discount 0 → 0");

  // At ₹499 only the previous patch grants a discount, so this runs the new one.
  await expect(button(page, "Apply")).toBeEnabled();
  await button(page, "Apply").click();
  await expect(position).toHaveText("Live (step 3 of 3): Apply");
  await expect(events.locator("b")).toHaveText([
    "1. SAVE10",
    "2. Apply",
    "3. Apply",
  ]);
  await expect(events.nth(2)).toContainText("Discount 0 → 0");
  await expect(app.getByText("Discount ₹0", { exact: true })).toBeVisible();
});

test("Reviewer verdict control describes the evidence each verdict needs", async ({
  page,
}) => {
  await page.goto("/#/lab/" + coupon + "/reviewer");
  const verdict = page.getByRole("combobox", { name: "Verdict", exact: true });
  await expect(verdict).toHaveAccessibleDescription(
    "Approve needs a passing full suite. Request changes needs a failing test case.",
  );

  // Missing evidence is still reported by the result, not by the control.
  await page
    .getByRole("combobox", { name: "Patch" })
    .selectOption("strict");
  await verdict.selectOption("approve");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("integer");
  await button(page, "Submit review").click();
  await expect(
    page.getByText("Approval needs a passing full suite."),
  ).toBeVisible();

  await runEvidence(page);
  await button(page, "Submit review").click();
  await expect(
    page.getByText("Your review matches the evidence."),
  ).toBeVisible();
});

test("Coupon boundary Reviewer requires fresh evidence when switching back to a reviewed patch", async ({
  page,
}) => {
  await page.goto("/#/lab/" + coupon + "/reviewer");
  const patch = page.getByRole("combobox", { name: "Patch" });
  const reviewed = patch.locator('option[value="strict"]');
  const testCase = page.getByLabel("Test case");
  const results = page.locator("details summary");
  const submit = button(page, "Submit review");

  await patch.selectOption("strict");
  await page.getByLabel("Verdict").selectOption("approve");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("integer");
  await runEvidence(page);
  await submit.click();
  await expect(reviewed).toContainText(" · Reviewed");

  await patch.selectOption("lower");
  await expect(results).toHaveCount(0);
  await testCase.selectOption("below");
  await runEvidence(page);
  await expect(results).toHaveText([/^Fail · Below the minimum · Step 2/]);

  await patch.selectOption("strict");
  await expect(patch).toHaveValue("strict");
  await expect(reviewed).toContainText(" · Reviewed");
  await expect(testCase).toHaveValue("below");
  await expect(results).toHaveCount(0);
  await submit.click();
  await expect(page.getByRole("status")).toHaveText(
    "Approval needs a passing full suite.",
  );

  await runEvidence(page);
  await expect(results).toHaveText(["Pass · Below the minimum · Step 2"]);
});

async function addStep(page: Page, label: string) {
  await page.getByLabel("Next step").selectOption({ label });
  await button(page, "Add step").press("Enter");
}

test("Tester inserts a cart step and resumes appending at narrow width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/lab/remove-cart/tester");
  await addStep(page, "Add notebook");
  await addStep(page, "Remove notebook");
  await page
    .getByLabel("Insert position")
    .selectOption({ label: "Before step 2" });
  await addStep(page, "Add pencil");
  await addStep(page, "Reload shop");
  await expect(page.locator("#Task ol li span")).toHaveText([
    "1. Add notebook",
    "2. Add pencil",
    "3. Remove notebook",
    "4. Reload shop",
  ]);
  await page.getByLabel("Expected value").fill("0");
  await button(page, "Check test").click();
  await expect(
    page.getByText(/Original 1, reference 0. Regression caught/),
  ).toBeVisible();
});

test("Tester rejects an insertion that would deliver a request twice", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/lab/stale-search/tester");
  await addStep(page, "Search ca");
  await addStep(page, "Deliver ca #1");
  const next = page.getByLabel("Next step");
  await expect(next.locator("option")).not.toContainText(["Deliver ca #1"]);
  await page
    .getByLabel("Insert position")
    .selectOption({ label: "Before step 2" });
  await addStep(page, "Deliver ca #1");
  await expect(page.getByRole("alert")).toContainText("Invalid event 3");
  await expect(page.locator("#Task ol li span")).toHaveText([
    "1. Search ca",
    "2. Deliver ca #1",
  ]);
});

for (const lab of [
  {
    id: "remove-cart",
    steps: ["Add notebook", "Add pencil", "Remove notebook", "Reload shop"],
    cause: "storage",
    value: "0",
    reviews: [["discard", "reject", "last"]],
  },
  {
    id: coupon,
    steps: ["₹500", "SAVE10", "Apply"],
    cause: "threshold",
    value: "50",
    reviews: [
      ["lower", "reject", "early"],
      ["strict", "approve", "integer"],
    ],
  },
  {
    id: search,
    steps: ["Search ca", "Search cat", "Deliver cat #2", "Deliver ca #1"],
    cause: "stale",
    value: "cat #2",
    reviews: [["query", "reject", "repeat"]],
  },
  {
    id: "replace-cart-item",
    steps: ["Add notebook", "Add pencil"],
    cause: "replace",
    value: "1",
    reviews: [["one-each", "reject", "one"]],
  },
  {
    id: "premature-search-result",
    steps: ["Search ca"],
    cause: "early",
    value: "",
    reviews: [["hide", "reject", "empty"]],
  },
]) {
  test(
    lab.id + " earns all roles with independent evidence",
    async ({ page }) => {
      await page.goto("/#/lab/" + lab.id + "/detective");
      for (const step of lab.steps) await button(page, step).click();
      await page
        .getByLabel("First unexpected event")
        .selectOption(String(lab.steps.length));
      await page.getByLabel("Likely cause").selectOption(lab.cause);
      await passRole(page, "Check diagnosis", "Tester");
      await page.getByRole("link", { name: /Continue to Tester/ }).click();
      for (const step of lab.steps) {
        await page.getByLabel("Next step").selectOption({ label: step });
        await button(page, "Add step").click();
      }
      if (lab.id === coupon) {
        await page.getByLabel("Expected value").fill("0");
        await button(page, "Check test").click();
        await expect(
          page.getByText(/Original ₹0, reference ₹50. Expected value must match/),
        ).toBeVisible();
      }
      await page.getByLabel("Expected value").fill(lab.value);
      await passRole(page, "Check test", "Developer");
      if (lab.id === coupon)
        await expect(page.getByText(/Original ₹0, reference ₹50. Regression caught/)).toBeVisible();
      if (lab.id === "remove-cart")
        await expect(page.getByText(/Original 1, reference 0. Regression caught/)).toBeVisible();
      await page.getByRole("link", { name: /Continue to Developer/ }).click();
      await button(page, "Plain text").click();
      await page
        .getByLabel("JavaScript draft")
        .fill(readFileSync("labs/" + lab.id + "/reference.js", "utf8"));
      await passRole(page, "Run checks", "Reviewer");
      await page.getByRole("link", { name: /Continue to Reviewer/ }).click();
      for (const [patch, verdict, reason] of lab.reviews) {
        await page.getByRole("combobox", { name: "Patch" }).selectOption(patch);
        await page.getByLabel("Verdict").selectOption(verdict);
        await page
          .getByRole("combobox", { name: "Reason" })
          .selectOption(reason);

        if (lab.id === coupon && patch === "strict") {
          await page.getByLabel("Test case").selectOption("boundary");

          await runEvidence(page);
          const results = page.locator("details summary");
          await expect(results).toHaveCount(1);
          await expect(results).toContainText(/^Pass/);
          await button(page, "Submit review").click();

          await expect(
            page.getByText("Approval needs a passing full suite."),
          ).toBeVisible();
          await expect(page).not.toHaveURL(/debrief$/);

          await page.getByLabel("Test case").selectOption("");
        }

        await runEvidence(page);
        await button(page, "Submit review").click();

        if (patch === "lower")
          await expect(page.getByText(/Select another patch/)).toBeVisible();
      }
      await expect(page).toHaveURL(/debrief$/);
      await page.reload();
      await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
    },
  );
}

test("receipt applies once per subtotal and resets when code changes", async ({
  page,
}) => {
  await page.goto("/#/lab/" + coupon + "/detective");
  await button(page, "SAVE10").click();
  for (const [amount, total] of [
    ["499", "499"],
    ["500", "500"],
    ["501", "450.9"],
  ]) {
    await button(page, "₹" + amount).click();
    await button(page, "Apply").click();
    await button(page, "Apply").click();
    await expect(
      page.getByText("Total ₹" + total, { exact: true }),
    ).toBeVisible();
  }
  await button(page, "INVALID").click();
  await expect(page.getByText("Total ₹501", { exact: true })).toBeVisible();
});

test("Clear keeps the pending request deliverable and the empty result testable", async ({
  page,
}) => {
  await page.goto("/#/lab/" + search + "/tester");
  const expected = page.getByLabel("Expected value");
  await expect(expected).toHaveAccessibleDescription(
    "Leave blank for no result.",
  );
  await expect(
    page.getByText("Leave blank for no result.", { exact: true }),
  ).toBeVisible();
  const hintId = await expected.getAttribute("aria-describedby");
  expect(hintId).toBeTruthy();
  await expect(page.locator(`[id="${hintId}"]`)).toHaveCount(1);
  await expect(expected).not.toHaveAttribute("required");
  for (const name of ["Search ca", "Clear", "Deliver ca #1"])
    await button(page, name).click();
  await expect(page.getByText("Results ca #1", { exact: true })).toBeVisible();
  await expect(button(page, "Deliver ca #1")).toHaveCount(0);
  await button(page, "Use replay").click();
  await button(page, "Check test").click();
  await expect(page.getByText(/reference No results. Regression caught/)).toBeVisible();

  await page.goto("/#/lab/vanishing-cart/tester");
  const quantity = page.getByLabel("Expected value");
  await expect(quantity).toHaveAttribute("required", "");
  await expect(quantity).toHaveAccessibleDescription(
    "Enter the number of items.",
  );
  await expect(
    page.getByText("Enter the number of items.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Leave blank for no result.")).toHaveCount(0);

  await page.goto("/#/lab/" + coupon + "/tester");
  const discount = page.getByLabel("Expected value");
  await expect(discount).toHaveAttribute("required", "");
  await expect(discount).toHaveAccessibleDescription(
    "Enter an amount in rupees, without the ₹ sign.",
  );
  await expect(
    page.getByText("Enter an amount in rupees, without the ₹ sign.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("Leave blank for no result.")).toHaveCount(0);
});

test("snapshot controls announce the selected event when stepping by keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/lab/stale-search/detective");
  const events = ["Search ca", "Search cat", "Deliver cat #2", "Deliver ca #1"];
  for (const [index, action] of events.entries()) {
    await button(page, action).click();
    await expect(page.locator("#Evidence li")).toHaveCount(index + 1);
  }

  const controls = page.getByRole("group", { name: "Replay snapshot controls" });
  const announcement = controls.locator('[aria-live="polite"]');
  const previous = button(page, "Previous snapshot");
  const next = button(page, "Next snapshot");
  await previous.press("Enter");
  await expect(announcement).toHaveText("Viewing step 3 of 4: Deliver cat #2");
  await expect(announcement).toHaveAttribute("aria-atomic", "true");
  await expect(previous).toBeFocused();
  await previous.press("Space");
  await expect(announcement).toHaveText("Viewing step 2 of 4: Search cat");
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(announcement).toHaveText("Viewing step 3 of 4: Deliver cat #2");
  await page.keyboard.press("Tab");
  await expect(button(page, "Return to live")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(announcement).toHaveText("Live (step 4 of 4): Deliver ca #1");
  await expect(next).toBeDisabled();
});

async function openOtherTab(page: Page) {
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(button(other, "Restart simulation")).toBeVisible();
  await expect(button(page, "Reload changes")).toHaveCount(0);
  return other;
}

test("Reload changes replays a pending search before delivery", async ({
  page,
  context,
}) => {
  // Opening a second tab shouldn't create a conflict just from its visit time.
  await context.clock.setFixedTime(Date.now());
  await page.goto("/#/lab/stale-search/detective");
  const other = await openOtherTab(page);
  await button(other, "Search ca").click();
  const pending = "Pending requests ca #1";
  await expect(other.getByText(pending, { exact: true })).toBeVisible();

  // Give any accidental write-back a distinct timestamp.
  await context.clock.setFixedTime(Date.now());
  await button(page, "Reload changes").click();
  await expect(page.getByText(pending, { exact: true })).toBeVisible();
  await expect(page.locator("#Evidence li b")).toHaveText("1. Search ca");
  await expect(button(other, "Reload changes")).toHaveCount(0);

  await button(other, "Search cat").click();
  await expect(button(page, "Reload changes")).toBeVisible();
  const saved = await page.evaluate(() => ({ ...localStorage }));
  await context.clock.setFixedTime(Date.now());
  await button(page, "Reload changes").click();
  await expect(
    page.getByText("Pending requests ca #1, cat #2", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("#Evidence li b")).toHaveText([
    "1. Search ca",
    "2. Search cat",
  ]);
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual(saved);
  await button(page, "Deliver cat #2").click();
  await expect(page.getByText("Results cat #2", { exact: true })).toBeVisible();
  await expect(page.getByText(pending, { exact: true })).toBeVisible();
  await expect(page.locator("#Evidence li")).toHaveCount(3);
});

test("Reload changes replays a completed search without pending delivery controls", async ({
  page,
  context,
}) => {
  await context.clock.setFixedTime(Date.now());
  await page.goto("/#/lab/stale-search/detective");
  const other = await openOtherTab(page);
  await button(other, "Search ca").click();
  await button(other, "Deliver ca #1").click();
  await expect(other.getByText("Results ca #1", { exact: true })).toBeVisible();
  await expect(
    other.getByText("Pending requests None", { exact: true }),
  ).toBeVisible();
  await expect(other.locator("#Evidence li")).toHaveCount(2);

  const reload = button(page, "Reload changes");
  await expect(reload).toBeVisible();
  const saved = await page.evaluate(() => ({ ...localStorage }));
  await context.clock.setFixedTime(Date.now());
  await reload.click();

  await expect(page.getByText("Results ca #1", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Pending requests None", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Evidence · 2 events" }),
  ).toBeVisible();
  await expect(page.locator("#Evidence li")).toHaveCount(2);
  await expect(page.locator("#Evidence li b")).toHaveText([
    "1. Search ca",
    "2. Deliver ca #1",
  ]);
  await expect(page.getByRole("button", { name: /^Deliver / })).toHaveCount(0);
  await expect(button(other, "Reload changes")).toHaveCount(0);
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual(saved);
});

test("Reload changes hides delivery controls until a failed replay recovers", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await context.clock.setFixedTime(Date.now());
  await page.goto("/#/lab/stale-search/detective");
  const other = await openOtherTab(page);
  await button(other, "Search ca").click();
  const reload = button(page, "Reload changes");
  await expect(reload).toBeVisible();
  const saved = await page.evaluate(() => ({ ...localStorage }));
  await context.clock.setFixedTime(Date.now());
  await failNextReplay(page);
  await reload.press("Enter");

  const replay = button(page, "Replay steps");
  const deliver = button(page, "Deliver ca #1");
  await expect(replay).toBeVisible();
  const status = page.getByRole("status");
  await expect(status).toHaveCount(1);
  await expect(status).toContainText("The JavaScript interpreter could not start.");
  await expect(deliver).toHaveCount(0);
  await expect(page.getByText("Pending requests None")).toHaveCount(0);
  await expect(page.locator("#Evidence li")).toHaveCount(0);
  await replay.press("Enter");
  await expect(page.getByText("Pending requests ca #1")).toBeVisible();
  await expect(page.locator("#Evidence li b")).toHaveText("1. Search ca");
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual(saved);
  await deliver.press("Enter");
  await expect(page.getByText("Results ca #1", { exact: true })).toBeVisible();
});

for (const choice of ["Reload changes", "Keep this tab"]) {
  test(choice + " with an incoming empty trace", async ({ page, context }) => {
    await context.clock.setFixedTime(Date.now());
    await page.goto("/#/lab/stale-search/detective");
    await button(page, "Search ca").click();
    await expect(page.locator("#Evidence li")).toHaveCount(1);
    const other = await openOtherTab(page);
    await expect(other.locator("#Evidence li")).toHaveCount(1);
    await button(other, "Restart simulation").click();
    await expect(other.locator("#Evidence li")).toHaveCount(0);
    await button(page, choice).click();

    const keep = choice === "Keep this tab";
    const pending = keep ? "ca #1" : "None";
    await expect(page.getByText("Pending requests " + pending)).toBeVisible();
    await expect(button(page, "Deliver ca #1")).toHaveCount(keep ? 1 : 0);
    await expect(page.locator("#Evidence li")).toHaveCount(keep ? 1 : 0);
  });
}

test("Reload changes replays the incoming Developer draft", async ({
  page,
  context,
}) => {
  await context.clock.setFixedTime(Date.now());
  await page.goto("/#/lab/vanishing-cart/developer");
  const other = await openOtherTab(page);
  await button(other, "Plain text").click();
  await other
    .getByLabel("JavaScript draft")
    .fill(readFileSync("labs/vanishing-cart/reference.js", "utf8"));
  await button(other, "Try draft").click();
  const quantity = (tab: Page) =>
    tab.getByText(/^Notebook quantity/).locator("b");
  await expect(quantity(other)).toHaveText("2");

  await button(page, "Reload changes").click();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await expect(quantity(page)).toHaveText("2");
  await expect(page.locator("#Evidence")).toContainText("Reload shop");
});

test("Reload changes replays the incoming review patch", async ({
  page,
  context,
}) => {
  await context.clock.setFixedTime(Date.now());
  await page.goto("/#/lab/coupon-boundary/reviewer");
  const patch = page.getByRole("combobox", { name: "Patch" });
  await patch.selectOption("strict");
  const other = await openOtherTab(page);
  await other.getByRole("combobox", { name: "Patch" }).selectOption("lower");
  await button(other, "SAVE10").click();
  await button(other, "Apply").click();
  const discount = "Discount ₹49.9";
  await expect(other.getByText(discount, { exact: true })).toBeVisible();

  await button(page, "Reload changes").click();
  await expect(patch).toHaveValue("lower");
  await expect(page.getByText(discount, { exact: true })).toBeVisible();
});

for (const reset of ["Clear lab data", "Reload changes"]) {
  test(
    "tester resets pending delivery after " + reset,
    async ({ page, context }) => {
      const path = "/#/lab/stale-search/tester";
      await page.goto(path);
      const step = page.getByLabel("Next step");
      await step.selectOption({ label: "Search ca" });
      await button(page, "Add step").click();
      await step.selectOption({ label: "Deliver ca #1" });
      const target =
        reset === "Reload changes" ? await context.newPage() : page;
      if (target !== page) await target.goto(path);
      target.once("dialog", (dialog) => dialog.accept());
      await button(target, "Clear lab data").click();
      if (target !== page) await button(page, reset).click();
      await expect(button(page, "Clear steps")).toHaveCount(0);
      await button(page, "Add step").click();
      await expect(button(page, "Remove step 1")).toBeVisible({
        timeout: 1500,
      });
    },
  );
}

test("review evidence locks the selected test case during execution", async ({
  page,
}) => {
  await page.goto("/#/lab/vanishing-cart/reviewer");
  const run = button(page, "Run evidence");
  const selector = page.getByLabel("Test case");
  const state = await run.evaluate(
    async (button, select) => {
      (button as HTMLButtonElement).click();
      await Promise.resolve();
      return [
        button.getAttribute("aria-disabled"),
        select.matches(":disabled"),
      ];
    },
    await selector.elementHandle(),
  );
  expect(state).toEqual(["true", true]);
  await expect(run).toBeEnabled();
  await expect(selector).toBeEnabled();
});

test("tester explains the 20-step limit and recovers when steps are removed or cleared", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/#/lab/vanishing-cart/tester");

  const add = button(page, "Add step");
  const next = page.getByLabel("Next step");
  const notice = page.getByRole("status").filter({ hasText: /Step limit/i });

  for (let i = 0; i < 19; i++) await add.click();
  await expect(add).toBeVisible();
  await expect(next).toBeVisible();
  await expect(notice).toHaveCount(0);

  await add.click();
  await expect(add).toHaveCount(0);
  await expect(next).toHaveCount(0);
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(/20/);
  await expect(notice).toContainText(/remove/i);
  await expect(notice).toContainText(/clear/i);

  const box = await notice.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);

  await expect(button(page, "Remove step 20")).toBeVisible();
  await page.getByLabel("Field").selectOption("cart.notebook");
  await page.getByLabel("Expected value").fill("1");

  await button(page, "Remove step 20").click();
  await expect(notice).toHaveCount(0);
  await expect(add).toBeVisible();
  await expect(next).toBeVisible();

  await button(page, "Clear steps").click();
  await expect(button(page, "Remove step 1")).toHaveCount(0);
  await expect(button(page, "Clear steps")).toHaveCount(0);
  await expect(add).toBeVisible();
});

for (const count of [2, 20]) {
  test(`clearing ${count} steps returns keyboard focus to the picker`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/#/lab/vanishing-cart/tester");
    for (let i = 0; i < count; i++) await button(page, "Add step").click();

    await button(page, "Clear steps").press("Enter");
    await expect(page.getByLabel("Next step")).toBeFocused();
    await expect(page.getByRole("button", { name: /^Remove step / })).toHaveCount(0);
    await expect(button(page, "Clear steps")).toHaveCount(0);
  });
}

test("copies a receipt replay from Detective into a fresh Tester form", async ({
  page,
}) => {
  const expectedLabels = ["1. ₹500", "2. SAVE10", "3. Apply"];

  await page.goto("/#/lab/" + coupon + "/detective");
  for (const name of ["₹500", "SAVE10", "Apply"])
    await button(page, name).click();
  await expect(
    page.getByRole("heading", { name: "Evidence · 3 events" }),
  ).toBeVisible();
  await expect(page.locator("#Evidence ol li b")).toHaveText(expectedLabels);

  await page.goto("/#/lab/" + coupon + "/tester");
  await expect(
    page.getByRole("heading", { name: "Evidence · 0 events" }),
  ).toBeVisible();
  await expect(page.locator("#Task ol li")).toHaveCount(0);
  await button(page, "Use replay").click();
  await expect(page.locator("#Task ol li span")).toHaveText(expectedLabels);

  await page.getByLabel("Expected value").fill("50");
  await passRole(page, "Check test", "Detective");
  await expect(
    page.getByText(/Original ₹0, reference ₹50. Regression caught/),
  ).toBeVisible();

  await page.goto("/#/lab/" + coupon + "/detective");
  await expect(
    page.getByRole("heading", { name: "Evidence · 3 events" }),
  ).toBeVisible();
  await expect(page.locator("#Evidence ol li b")).toHaveText(expectedLabels);
});
test("reviewer displays reviewed and remaining patch counts and persists them", async ({
  page,
}) => {
  await page.goto("/#/lab/" + coupon + "/reviewer");

  // 0 of 2 initially
  await expect(
    page.getByText("0 of 2 patches reviewed · 2 remaining"),
  ).toBeVisible();

  // Review first patch (lower)
  await page.getByRole("combobox", { name: "Patch" }).selectOption("lower");
  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("early");
  await runEvidence(page);
  await button(page, "Submit review").click();

  await expect(
    page.getByText("1 of 2 patches reviewed · 1 remaining"),
  ).toBeVisible();
  await expect(
    page.getByRole("option", { name: /· Reviewed/ }),
  ).toHaveCount(1);

  // Reload to confirm persistence
  await page.reload();
  await expect(
    page.getByText("1 of 2 patches reviewed · 1 remaining"),
  ).toBeVisible();

  // Review second patch (strict)
  await page.getByRole("combobox", { name: "Patch" }).selectOption("strict");
  await page.getByLabel("Verdict").selectOption("approve");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("integer");
  await runEvidence(page);
  await button(page, "Submit review").click();

  await expect(
    page.getByText("2 of 2 patches reviewed · 0 remaining"),
  ).toBeVisible();
  await expect(
    page.getByRole("option", { name: /· Reviewed/ }),
  ).toHaveCount(2);
});

test("tester restores the accepted case into all four pending fields without losing credit", async ({
  page,
}) => {
  const manifest: Pick<Lab, "revision" | "example" | "cause"> = JSON.parse(
    readFileSync("labs/vanishing-cart/manifest.json", "utf8"),
  );
  const candidates: Lab["candidates"] = JSON.parse(
    readFileSync("labs/vanishing-cart/candidates.json", "utf8"),
  );
  const accepted = {
    actions: [
      { type: "add", sku: "notebook" },
      { type: "add", sku: "notebook" },
      { type: "reload" },
    ],
    field: "cart.notebook",
    value: "2",
    event: 2,
  };
  const progress = {
    id: "vanishing-cart",
    revision: manifest.revision,
    lastRole: "tester",
    visited: 1,
    source: readFileSync("labs/vanishing-cart/reference.js", "utf8"),
    traces: { detective: [], tester: [], developer: [], reviewer: [] },
    hints: { detective: 0, tester: 0, developer: 0, reviewer: 0 },
    cause: manifest.cause,
    event: 0,
    test: {
      actions: [
        { type: "add", sku: "pencil" },
        { type: "clear" },
        { type: "reload" },
      ],
      field: "cart.pencil",
      value: "9",
      event: 1,
    },
    accepted,
    candidate: candidates[0].id,
    earned: { detective: true, tester: true, developer: true, reviewer: false },
    reviews: Object.fromEntries(
      candidates.map((c) => [c.id, { approve: null, reason: "", passed: false }]),
    ),
  };

  await page.goto("/#/");
  await page.evaluate(({ key, saved }) => localStorage.setItem(key, saved), {
    key: `breaklab:v1:vanishing-cart:${manifest.revision}`,
    saved: JSON.stringify(progress),
  });
  await page.goto("/#/lab/vanishing-cart/tester");

  // Pending draft differs across all four fields before restoring.
  await expect(page.locator("ol li span")).toHaveText([
    "1. Add pencil",
    "2. Clear cart",
    "3. Reload shop",
  ]);
  await expect(page.getByRole("combobox", { name: "Event" })).toHaveValue("1");
  await expect(page.getByLabel("Field")).toHaveValue("cart.pencil");
  await expect(page.getByLabel("Expected value")).toHaveValue("9");

  await button(page, "Restore accepted case").click();

  await expect(page.locator("ol li span")).toHaveText([
    "1. Add notebook",
    "2. Add notebook",
    "3. Reload shop",
  ]);
  await expect(page.getByRole("combobox", { name: "Event" })).toHaveValue("2");
  await expect(page.getByLabel("Field")).toHaveValue("cart.notebook");
  await expect(page.getByLabel("Expected value")).toHaveValue("2");

  const stored = await page.evaluate((key) =>
    JSON.parse(localStorage.getItem(key)!),
  `breaklab:v1:vanishing-cart:${manifest.revision}`);
  expect(stored.accepted).toEqual(accepted);
  expect(stored.earned.tester).toBe(true);
  expect(stored.earned.developer).toBe(true);
});

test("reviewer previews the selected fixture actions before running", async ({
  page,
}) => {
  await page.goto("/#/lab/" + search + "/reviewer");
  const selector = page.getByLabel("Test case");
  const preview = page.getByRole("region", { name: "Fixture actions" });

  await expect(selector).toHaveValue("");
  await expect(preview).toHaveCount(0);

  await selector.selectOption("reverse");
  await expect(preview).toBeVisible();
  await expect(preview.locator("ol li")).toHaveText([
    "1. Search ca",
    "2. Search cat",
    "3. Deliver cat #2",
    "4. Deliver ca #1",
  ]);

  await selector.selectOption("normal");
  await expect(preview.locator("ol li")).toHaveText([
    "1. Search ca",
    "2. Deliver ca #1",
    "3. Search cat",
    "4. Deliver cat #2",
  ]);

  await selector.selectOption("");
  await expect(preview).toHaveCount(0);
});
