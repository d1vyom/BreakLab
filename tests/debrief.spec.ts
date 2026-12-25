import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const cart = "/#/lab/vanishing-cart/";
const reference = readFileSync("labs/vanishing-cart/reference.js", "utf8");
const search = "/#/lab/stale-search/";
const searchReference = readFileSync("labs/stale-search/reference.js", "utf8");

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function completeCart(page: Page) {
  await page.goto(cart + "detective");
  await button(page, "Add notebook").click();
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await page.getByLabel("First unexpected event").selectOption("3");
  await page.getByLabel("Likely cause").selectOption("restore");
  await button(page, "Check diagnosis").click();
  await page.getByRole("link", { name: "Continue to Tester" }).click();
  await button(page, "Use replay").click();
  await page.getByLabel("Expected value").fill("2");
  await button(page, "Check test").click();
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(reference);
  await page.keyboard.press("Escape");
  await button(page, "Try draft").click();
  await button(page, "Run checks").click();
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();
  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("seed");
  await button(page, "Submit review").click();
  await button(page, "Run evidence").click();
  await button(page, "Submit review").click();
  await page.goto(cart + "debrief");
}

async function completeSearch(page: Page) {
  await page.goto(search + "detective");
  await button(page, "Search ca").click();
  await button(page, "Search cat").click();
  await button(page, "Deliver cat #2").click();
  await button(page, "Deliver ca #1").click();
  await page.getByLabel("First unexpected event").selectOption("4");
  await page.getByLabel("Likely cause").selectOption("stale");
  await button(page, "Check diagnosis").click();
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
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(searchReference);
  await page.keyboard.press("Escape");
  await button(page, "Try draft").click();
  await button(page, "Run checks").click();
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();

  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("repeat");
  await button(page, "Run evidence").click();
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

  await page.goto(cart + "tester");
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
