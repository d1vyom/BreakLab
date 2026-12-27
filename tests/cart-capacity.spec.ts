import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const lab = "/#/lab/cart-capacity/";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("cart capacity: all four roles unlock the debrief", async ({ page }) => {
  await page.goto(lab + "detective");
  for (const name of ["Add notebook", "Add notebook"])
    await button(page, name).click();
  await page.getByLabel("First unexpected event").selectOption("2");
  await page.getByLabel("Likely cause").selectOption("wrap");
  await button(page, "Check diagnosis").click();
  await page.getByRole("link", { name: /Continue to Tester/ }).click();

  await button(page, "Use replay").click();
  await page.getByLabel("Field").selectOption("cart.notebook");
  await page.getByLabel("Expected value").fill("20");
  await button(page, "Check test").click();
  await page.getByRole("link", { name: /Continue to Developer/ }).click();

  await button(page, "Plain text").click();
  await page
    .getByLabel("JavaScript draft")
    .fill(readFileSync("labs/cart-capacity/reference.js", "utf8"));
  await button(page, "Run checks").click();
  await page.getByRole("link", { name: /Continue to Reviewer/ }).click();

  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("total");
  await page.getByLabel("Test case").selectOption("pencil");
  await button(page, "Run evidence").click();
  await expect(page.locator("details summary").first()).toContainText("Fail");
  await button(page, "Submit review").click();

  await expect(page).toHaveURL(/debrief$/);
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
  await expect(page.getByText(/Adding at 20 wrapped/)).toBeVisible();
});
