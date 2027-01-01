import { test, expect } from "@playwright/test";

for (const [id, body, message] of [
  ["vanishing-cart", "delete state.cart.pencil", "Missing field cart.pencil."],
  ["coupon-boundary", 'state.discount = "oops"', "discount must be a number."],
]) {
  test(`Developer identifies malformed ${id} state`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/#/lab/${id}/developer`);
    await page.getByRole("button", { name: "Load example" }).click();

    for (const name of ["Try draft", "Run checks"]) {
      await page
        .getByLabel("JavaScript draft")
        .fill(`function step(state) { ${body}; return state; } // ${name}`);
      await expect(
        page.getByText(`Step 1 · ${message}`, { exact: true }),
      ).toHaveCount(0);
      await page.getByRole("button", { name, exact: true }).press("Enter");
      await expect(
        page.getByText(`Step 1 · ${message}`, { exact: true }),
      ).toBeVisible();
    }
  });
}
