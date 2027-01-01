import { test, expect, type Page } from "@playwright/test";
import { files, id } from "./paise-lab";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.route("**/src/content/index.ts*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        `\ncatalog.push(...decodeCatalog(${JSON.stringify(files)}));`,
    });
  });
});

test("listed amounts work by keyboard and show paise on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/#/lab/${id}/detective`);
  // Subtotal, coupon, discount and total.
  const ticket = page
    .getByText("Checkout", { exact: true })
    .locator("xpath=..")
    .locator("b");
  const events = page.locator("#Evidence").getByRole("listitem");
  await expect(ticket).toHaveText(["₹499.99", "None", "₹0", "₹499.99"]);

  for (const [i, [name, discount, ...receipt]] of [
    ["₹500.01", "0 → 0", "₹500.01", "None", "₹0", "₹500.01"],
    ["SAVE10", "0 → 0", "₹500.01", "SAVE10", "₹0", "₹500.01"],
    ["Apply", "0 → 50", "₹500.01", "SAVE10", "₹50", "₹450.01"],
    ["₹501.99", "50 → 0", "₹501.99", "SAVE10", "₹0", "₹501.99"],
    ["Apply", "0 → 50.10", "₹501.99", "SAVE10", "₹50.10", "₹451.89"],
  ].entries()) {
    const target = button(page, name);
    await expect(target).toBeEnabled();
    for (
      let tabs = 0;
      tabs < 60 &&
      !(await target.evaluate((el) => el === document.activeElement));
      tabs++
    )
      await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(events.nth(i)).toHaveText(
      `${i + 1}. ${name}Discount ${discount}`,
    );
    await expect(ticket).toHaveText(receipt);
  }
  await expect(button(page, "₹501.99")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "₹500.01")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("the Tester and the debrief show paise with two decimals", async ({
  page,
}) => {
  await page.goto(`/#/lab/${id}/tester`);
  await button(page, "Load example").click();
  await page.getByLabel("Expected value").fill("50.20");
  await button(page, "Check test").click();
  await expect(page.getByRole("status")).toContainText(
    "Original ₹50.10, reference ₹50.20. Regression caught.",
  );

  // The debrief opens once the other roles are complete too.
  await page.evaluate((key) => {
    const progress = JSON.parse(localStorage.getItem(key)!);
    for (const role of Object.keys(progress.earned))
      progress.earned[role] = true;
    for (const review of Object.values<{ passed: boolean }>(progress.reviews))
      review.passed = true;
    localStorage.setItem(key, JSON.stringify(progress));
  }, `breaklab:v1:${id}:1`);
  await page.goto(`/#/lab/${id}/debrief`);
  await expect(page.getByText("Expected value: ₹50.20")).toBeVisible();
});
