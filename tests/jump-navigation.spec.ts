import { expect, test } from "@playwright/test";

test("jump navigation focuses accessible App, Task and Evidence sections", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/lab/vanishing-cart/detective");

  for (const label of ["App", "Task", "Evidence"]) {
    const target = page.locator(`#${label}`);
    const heading = target.locator("h2");

    await expect(target).toHaveAccessibleName(await heading.innerText());

    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(target).toBeFocused();
  }
});