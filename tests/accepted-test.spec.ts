import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";

const cart = "/#/lab/vanishing-cart/";

async function savedProgress(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("breaklab:v1:vanishing-cart:1")!));
}

test("Tester compares pending edits with the accepted case after reload", async ({ page }) => {
  await page.goto(cart + "tester");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.getByLabel("Expected value").fill("2");
  await page.getByRole("button", { name: "Check test" }).click();
  await expect(page.getByRole("status")).toContainText("Regression caught");
  const accepted = (await savedProgress(page)).accepted;

  await page.goto(cart + "developer");
  await page.getByRole("button", { name: "Plain text" }).click();
  await page.getByLabel("JavaScript draft").fill(readFileSync("labs/vanishing-cart/reference.js", "utf8"));
  await page.getByRole("button", { name: "Run checks" }).click();
  await expect(page.getByRole("status")).toContainText("Every check passed");
  await page.goto(cart + "tester");

  await page.getByLabel("Expected value").fill("3");
  await page.getByLabel("Field").selectOption("cart.pencil");
  const summary = page.getByText("Accepted test (used by Developer)", { exact: true });
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(page.getByRole("list", { name: "Accepted regression test steps" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.locator("p").filter({ hasText: /^Selected field:/ })).toContainText("Notebook quantity");
  await expect(page.locator("p").filter({ hasText: /^Expected value:/ })).toContainText("2");
  await summary.click();
  await summary.click();
  await page.reload();

  await expect(page.getByLabel("Expected value")).toHaveValue("3");
  await summary.click();
  await expect(page.locator("p").filter({ hasText: /^Expected value:/ })).toContainText("2");
  const progress = await savedProgress(page);
  expect(progress.accepted).toEqual(accepted);
  expect(progress.test.value).toBe("3");
  expect(progress.test.field).toBe("cart.pencil");
  expect(progress.earned.tester).toBe(true);
  expect(progress.earned.developer).toBe(true);
});

test("Accepted search with no result is described explicitly", async ({ page }) => {
  await page.goto("/#/lab/stale-search/tester");
  for (const label of ["Search ca", "Clear", "Deliver ca #1"]) {
    await page.getByLabel("Next step").selectOption({ label });
    await page.getByRole("button", { name: "Add step" }).click();
  }
  await page.getByRole("button", { name: "Check test" }).click();
  await expect(page.getByRole("status")).toContainText("Regression caught");
  await page.getByLabel("Expected value").fill("different");
  await page.getByText("Accepted test (used by Developer)", { exact: true }).click();
  await expect(page.locator("p").filter({ hasText: /^Expected value:/ })).toContainText("No results");
});

test("Accepted receipt expectation is shown in rupees", async ({ page }) => {
  await page.goto("/#/lab/coupon-boundary/tester");
  await page.getByRole("button", { name: "Load example" }).click();
  await page.getByLabel("Expected value").fill("50");
  await page.getByRole("button", { name: "Check test" }).click();
  await expect(page.getByRole("status")).toContainText("Regression caught");
  await page.getByLabel("Expected value").fill("5");
  await page.getByText("Accepted test (used by Developer)", { exact: true }).click();
  await expect(page.locator("p").filter({ hasText: /^Expected value:/ })).toContainText(String.fromCharCode(0x20b9) + "50");
});
