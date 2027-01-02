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

test("jump to selected diagnosis evidence focuses its numbered row at 390px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/#/lab/vanishing-cart/detective");

  const jump = page.getByRole("button", {
    name: "Jump to selected evidence event",
  });
  await expect(jump).toBeDisabled();

  await page.getByRole("button", { name: "Add notebook" }).click();
  await page.getByRole("button", { name: "Add notebook" }).click();
  await page.getByRole("button", { name: "Reload shop" }).click();
  await page.getByLabel("First unexpected event").selectOption("2");

  await expect(jump).toBeEnabled();
  await jump.click();
  const selectedRow = page.locator("#evidence-event-2");
  await expect(selectedRow).toBeFocused();
  await expect(selectedRow.locator("b")).toContainText("2.");

  await page.getByRole("button", { name: "Restart simulation" }).click();
  await expect(jump).toBeDisabled();
  await expect(page.locator("#evidence-event-2")).toHaveCount(0);
});
