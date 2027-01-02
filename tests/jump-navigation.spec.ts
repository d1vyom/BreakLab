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

test("returns focus to Task from expanded result without changing route or step", async ({
  page,
}) => {
  const url = "/#/lab/vanishing-cart/developer";
  await page.goto(url);

  const returnBtn = page.getByRole("button", {
    name: "Return to task",
    exact: true,
  });
  await expect(returnBtn).toHaveCount(0);

  await page.getByRole("button", { name: "Run checks", exact: true }).click();
  await expect(returnBtn).toBeVisible();

  await page.getByRole("button", { name: "Jump to the first failing check" }).click();
  const expanded = page.locator("details[open]").first();
  await expect(expanded).toBeVisible();
  const summaryBefore = await expanded.locator("summary").innerText();

  await returnBtn.focus();
  await expect(returnBtn).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page.locator("#Task")).toBeFocused();
  await expect(page.locator("#task-heading")).toBeInViewport();
  expect(page.url()).toContain(url);
  await expect(expanded.locator("summary")).toHaveText(summaryBefore);
});