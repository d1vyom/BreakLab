import { test, expect, type Page } from "@playwright/test";
import { readFileSync, readdirSync, existsSync } from "node:fs";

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

test("catalog discovers the receipt and search folders", async ({ page }) => {
  await page.goto("/");
  const links = page.locator("article h2 a");
  for (const [i, id] of ["vanishing-cart", coupon, search].entries()) {
    await expect(links.nth(i)).toHaveAttribute("href", "#/lab/" + id + "/detective");
  }
  const catalog: { id: string }[] = await page.evaluate(
    async (path) => (await import(path)).catalog,
    "/src/content/index.ts",
  );
  expect(catalog.map((l) => l.id)).toContain("stale-search");
  expect(catalog.map((l) => l.id)).toContain(coupon);
  const folders = readdirSync("labs").filter((id) =>
    existsSync("labs/" + id + "/manifest.json"),
  );
  expect(catalog.map((l) => l.id).sort()).toEqual(folders.sort());
  for (const id of folders) {
    for (const role of ["detective", "tester", "developer", "reviewer"]) {
      await expect(
        page.locator('article a[href="#/lab/' + id + "/" + role + '"]').first(),
      ).toBeVisible();
    }
  }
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
      await page.getByLabel("Expected value").fill(lab.value);
      await passRole(page, "Check test", "Developer");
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
  for (const name of ["Search ca", "Clear", "Deliver ca #1"])
    await button(page, name).click();
  await expect(page.getByText("Results ca #1", { exact: true })).toBeVisible();
  await expect(button(page, "Deliver ca #1")).toHaveCount(0);
  await button(page, "Use replay").click();
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();
});

test("earlier shop folder preserves the built-in library order", async ({
  page,
}) => {
  await page.route("**/src/content/index.ts*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        '\ncatalog.unshift({...catalog.find(l => l.id === "vanishing-cart"), id: "basket"});',
    });
  });
  await page.goto("/");
  const cards = page.locator("article h2 a");
  await expect(cards.first()).toBeVisible();
  const ids = await cards.evaluateAll((links) =>
    links.map((a) => a.getAttribute("href")?.split("/")[2]),
  );
  expect(ids.slice(0, 3)).toEqual(["vanishing-cart", coupon, search]);
  expect(ids).toContain("basket");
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
