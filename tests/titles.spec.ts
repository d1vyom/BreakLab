import { expect, test } from "@playwright/test";

test("direct role links identify the role and lab", async ({ page }) => {
  for (const role of ["Detective", "Tester", "Developer", "Reviewer"]) {
    await page.goto("/#/lab/stale-search/" + role.toLowerCase());
    await expect(page).toHaveTitle(role + " · Stale search · BreakLab");
  }
});

test("titles follow keyboard navigation and browser history", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/lab/vanishing-cart/detective");
  const detective = "Detective · Vanishing cart · BreakLab";
  const developer = "Developer · Vanishing cart · BreakLab";
  await expect(page).toHaveTitle(detective);
  await page.getByRole("link", { name: "Developer", exact: true }).press("Enter");
  await expect(page).toHaveTitle(developer);
  const heading = page.locator("h1");
  await expect(heading).toHaveText("Lab 01 Vanishing cart");
  await expect(heading).toBeFocused();
  await page.goBack();
  await expect(page).toHaveTitle(detective);
  await page.goForward();
  await expect(page).toHaveTitle(developer);
});

test("other routes keep their heading titles", async ({ page }) => {
  for (const [route, heading] of [
    ["/", "Debugging labs"],
    ["/contribute", "Contribute a lab"],
    ["/lab/vanishing-cart/debrief", "Vanishing cart · Debrief"],
    ["/lab/vanishing-cart/unknown", "Lab or role unavailable"],
  ]) {
    await page.goto("/#" + route);
    await expect(page).toHaveTitle(heading + " · BreakLab");
  }
});
