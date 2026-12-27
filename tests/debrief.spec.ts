import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const cart = "/#/lab/vanishing-cart/";
const reference = readFileSync("labs/vanishing-cart/reference.js", "utf8");
const coupon = "/#/lab/coupon-boundary/";
const couponReference = readFileSync(
  "labs/coupon-boundary/reference.js",
  "utf8",
);
const search = "/#/lab/stale-search/";
const searchReference = readFileSync("labs/stale-search/reference.js", "utf8");

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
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

async function completeCart(page: Page) {
  await page.goto(cart + "detective");
  await button(page, "Add notebook").click();
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await page.getByLabel("First unexpected event").selectOption("3");
  await page.getByLabel("Likely cause").selectOption("restore");
  await passRole(page, "Check diagnosis", "Tester");
  await page.getByRole("link", { name: "Continue to Tester" }).click();
  await button(page, "Use replay").click();
  await page.getByLabel("Expected value").fill("2");
  await passRole(page, "Check test", "Developer");
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(reference);
  await page.keyboard.press("Escape");
  await button(page, "Try draft").click();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await passRole(page, "Run checks", "Reviewer");
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();
  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("seed");
  await button(page, "Submit review").click();
  await runEvidence(page);
  await button(page, "Submit review").click();
  await page.goto(cart + "debrief");
}

async function completeCoupon(page: Page) {
  await page.goto(coupon + "detective");
  await button(page, "₹500").click();
  await button(page, "SAVE10").click();
  await button(page, "Apply").click();
  await page.getByLabel("First unexpected event").selectOption("3");
  await page.getByLabel("Likely cause").selectOption("threshold");
  await passRole(page, "Check diagnosis", "Tester");
  await page.getByRole("link", { name: "Continue to Tester" }).click();

  for (const step of ["₹500", "SAVE10", "Apply"]) {
    await page.getByLabel("Next step").selectOption({ label: step });
    await button(page, "Add step").click();
  }
  await page.getByLabel("Expected value").fill("50");
  await passRole(page, "Check test", "Developer");
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill(couponReference);
  await passRole(page, "Run checks", "Reviewer");
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();

  for (const [patch, verdict, reason] of [
    ["lower", "reject", "early"],
    ["strict", "approve", "integer"],
  ]) {
    await page.getByRole("combobox", { name: "Patch" }).selectOption(patch);
    await page.getByLabel("Verdict").selectOption(verdict);
    await page.getByRole("combobox", { name: "Reason" }).selectOption(reason);
    await runEvidence(page);
    await button(page, "Submit review").click();
  }
}

async function completeSearch(page: Page) {
  await page.goto(search + "detective");
  await button(page, "Search ca").click();
  await button(page, "Search cat").click();
  await button(page, "Deliver cat #2").click();
  await button(page, "Deliver ca #1").click();
  await page.getByLabel("First unexpected event").selectOption("4");
  await page.getByLabel("Likely cause").selectOption("stale");
  await passRole(page, "Check diagnosis", "Tester");
  await page.getByRole("link", { name: "Continue to Tester" }).click();

  await page.getByLabel("Next step").selectOption({ label: "Search ca" });
  await button(page, "Add step").click();
  await page.getByLabel("Next step").selectOption({ label: "Clear" });
  await button(page, "Add step").click();
  await page.getByLabel("Next step").selectOption({
    label: "Deliver ca #1",
  });
  await button(page, "Add step").click();
  await page.getByLabel("Expected value").fill("");
  await passRole(page, "Check test", "Developer");
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(searchReference);
  await page.keyboard.press("Escape");
  await button(page, "Try draft").click();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await passRole(page, "Run checks", "Reviewer");
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();

  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("repeat");
  await runEvidence(page);
  await button(page, "Submit review").click();
  await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();
}

test("completed debrief keeps the accepted cart case across reload and later drafts", async ({
  page,
}) => {
  await completeCart(page);

  const steps = page.getByRole("list", {
    name: "Accepted regression test steps",
  });
  await expect(steps.getByRole("listitem")).toHaveText([
    "1. Add notebook",
    "2. Add notebook",
    "3. Reload shop",
  ]);
  await expect(
    page.getByText("Selected field: Notebook quantity"),
  ).toBeVisible();
  await expect(page.getByText("Expected value: 2")).toBeVisible();

  await page.goto(cart + "tester");
  await page.getByLabel("Expected value").fill("0");
  await page.goto(cart + "debrief");
  await expect(page.getByText("Expected value: 2")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Expected value: 2")).toBeVisible();

  await page.getByRole("link", { name: /Tester completed/ }).click();
  await expect(page).toHaveURL(/tester$/);
  await expect(page.getByLabel("Expected value")).toHaveValue("0");
  await page.getByLabel("Expected value").fill("2");
  await page.getByLabel("Next step").selectOption({ label: "Add pencil" });
  await button(page, "Add step").click();
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();
  await page.goto(cart + "debrief");
  await expect(
    page.getByRole("link", { name: "Resume Developer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Accepted regression test steps" }),
  ).toHaveCount(0);
});

test("empty search results and accepted no-result cases are explicit", async ({
  page,
}) => {
  await page.goto(search + "tester");
  await expect(page.getByText("No results", { exact: true })).toBeVisible();

  await page.goto(cart + "developer");
  await expect(page.getByText("0", { exact: true })).toHaveCount(2);

  await page.goto("/#/lab/coupon-boundary/tester");
  const checkout = page
    .getByText("Checkout", { exact: true })
    .locator("xpath=..");
  await expect(checkout.getByText("₹499", { exact: true })).toHaveCount(2);
  await expect(checkout.getByText("₹0", { exact: true })).toBeVisible();

  await completeSearch(page);
  const steps = page.getByRole("list", {
    name: "Accepted regression test steps",
  });
  await expect(steps.getByRole("listitem")).toHaveText([
    "1. Search ca",
    "2. Clear",
    "3. Deliver ca #1",
  ]);
  await expect(page.getByText("Selected field: First result")).toBeVisible();
  await expect(page.getByText("Expected value: No results")).toBeVisible();
});

test("completed coupon debrief displays the accepted rupee expectation", async ({
  page,
}) => {
  await completeCoupon(page);
  await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();

  const steps = page.getByRole("list", {
    name: "Accepted regression test steps",
  });
  await expect(steps.getByRole("listitem")).toHaveText([
    "1. ₹500",
    "2. SAVE10",
    "3. Apply",
  ]);
  await expect(page.getByText("Selected field: Discount")).toBeVisible();
  await expect(page.getByText("Expected value: ₹50")).toBeVisible();
});

test("debrief role links remain in a two-by-two grid on narrow screens", async ({
  page,
}) => {
  for (const width of [320, 360, 390, 400]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/lab/vanishing-cart/debrief");

    const paths = page.locator('nav[aria-label$=" roles"]');
    const links = paths.getByRole("link");

    await expect(links).toHaveCount(4);

    const layout = await paths.evaluate((nav) => {
      const style = getComputedStyle(nav);
      const links = Array.from(nav.querySelectorAll("a"));

      const boxes = links.map((link) => {
        const rect = link.getBoundingClientRect();

        return {
          top: Math.round(rect.top),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        };
      });

      const rowCounts = [
        ...new Set(boxes.map((box) => box.top)),
      ].map((top) => boxes.filter((box) => box.top === top).length);

      return {
        display: style.display,
        columns: style.gridTemplateColumns.split(" ").length,
        rows: new Set(boxes.map((box) => box.top)).size,
        rowCounts,
        boxes,
        pageWidth: document.documentElement.scrollWidth,
      };
    });

    if (width === 320) {
      console.log("Role tab bounding boxes at 320px:", layout.boxes);
    }

    expect(layout.display, `Display at ${width}px`).toBe("grid");
    expect(layout.columns, `Columns at ${width}px`).toBe(2);
    expect(layout.rows, `Rows at ${width}px`).toBe(2);
    expect(
      [...layout.rowCounts].sort(),
      `Links per row at ${width}px`,
    ).toEqual([2, 2]);

    expect(layout.pageWidth, `Page overflow at ${width}px`).toBeLessThanOrEqual(
      width,
    );

    for (const box of layout.boxes) {
      expect(box.left, `Left overflow at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box.right, `Right overflow at ${width}px`).toBeLessThanOrEqual(
        width,
      );
    }
  }
});