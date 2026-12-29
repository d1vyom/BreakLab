import { test, expect, type Locator, type Page } from "@playwright/test";

// Tab forward, or Shift+Tab when the target is behind the focused element.
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 60; i++) {
    const where = await target.evaluate((el) => {
      const active = document.activeElement;
      if (el === active) return "here";
      if (!active || active === document.body) return "ahead";
      return active.compareDocumentPosition(el) &
        Node.DOCUMENT_POSITION_PRECEDING
        ? "behind"
        : "ahead";
    });
    if (where === "here") return;
    await page.keyboard.press(where === "behind" ? "Shift+Tab" : "Tab");
  }
  await expect(target).toBeFocused();
}
async function activate(page: Page, target: Locator) {
  await tabTo(page, target);
  await page.keyboard.press("Enter");
}
// Typing the option's text is how a closed select is chosen from the keyboard.
async function choose(page: Page, select: Locator, label: string) {
  await tabTo(page, select);
  await page.keyboard.type(label);
  await expect(select.locator("option:checked")).toHaveText(label);
}
async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
}

test("remove-cart Detective and Tester work by keyboard at 390px", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const steps = [
    "Add notebook",
    "Add pencil",
    "Remove notebook",
    "Reload shop",
  ];

  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/#/lab/remove-cart/detective");
  await expect(page.locator("h1")).toBeFocused();
  for (const step of steps) {
    // Focus is not asserted after Enter: the button is disabled while the step
    // runs, so the browser drops focus. Waiting for it to re-enable is stable.
    await activate(page, button(step));
    await expect(button(step)).toBeEnabled();
  }
  await choose(
    page,
    page.getByLabel("First unexpected event"),
    "4. Reload shop",
  );
  await choose(
    page,
    page.getByLabel("Likely cause"),
    "Remove changes the visible quantity but leaves the saved cart untouched.",
  );
  await expectNoOverflow(page);

  const next = page.getByRole("link", { name: /Continue to Tester/ });
  await activate(page, button("Check diagnosis"));
  await expect(next).toBeVisible();
  await activate(page, next);
  await expect(page.locator("h1")).toBeFocused();

  for (const step of steps) {
    await choose(page, page.getByLabel("Next step"), step);
    await activate(page, button("Add step"));
  }
  await tabTo(page, page.getByLabel("Expected value"));
  await page.keyboard.type("0");
  await activate(page, button("Check test"));
  await expect(
    page.getByRole("link", { name: /Continue to Developer/ }),
  ).toBeVisible();
  await expectNoOverflow(page);
});
