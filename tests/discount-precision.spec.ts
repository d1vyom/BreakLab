import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const lab = "/#/lab/discount-precision/";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("discount precision: all four roles unlock the debrief", async ({
  page,
}) => {
  await page.goto(lab + "detective");
  for (const name of ["₹501", "SAVE10", "Apply"])
    await button(page, name).click();
  await expect(page.getByText("Discount ₹50", { exact: true })).toBeVisible();
  await expect(page.getByText("Total ₹451", { exact: true })).toBeVisible();
  await page.getByLabel("First unexpected event").selectOption("3");
  await page.getByLabel("Likely cause").selectOption("precision");
  await button(page, "Check diagnosis").click();
  await page.getByRole("link", { name: /Continue to Tester/ }).click();

  await button(page, "Use replay").click();
  await page.getByLabel("Expected value").fill("50");
  await button(page, "Check test").click();
  await expect(
    page.getByText(/Original ₹50, reference ₹50\.1\. Expected value must match/),
  ).toBeVisible();
  await page.getByLabel("Expected value").fill("50.10");
  await button(page, "Check test").click();
  await expect(
    page.getByText(/Original ₹50, reference ₹50\.1\. Regression caught/),
  ).toBeVisible();
  await page.getByRole("link", { name: /Continue to Developer/ }).click();

  await button(page, "Plain text").click();
  await page
    .getByLabel("JavaScript draft")
    .fill(readFileSync("labs/discount-precision/reference.js", "utf8"));
  await button(page, "Run checks").click();
  await page.getByRole("link", { name: /Continue to Reviewer/ }).click();

  await page.getByLabel("Verdict").selectOption("reject");
  await page
    .getByRole("combobox", { name: "Reason" })
    .selectOption("round-up");
  await page.getByLabel("Test case").selectOption("fractional");
  await button(page, "Run evidence").click();
  await expect(page.locator("details summary").first()).toContainText("Fail");
  await button(page, "Submit review").click();

  await expect(page).toHaveURL(/debrief$/);
  await page.reload();
  await expect(page.getByText(/4 of 4 roles/)).toBeVisible();
  await expect(page.getByText(/Truncating to whole rupees/)).toBeVisible();
});
