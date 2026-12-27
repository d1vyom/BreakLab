import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const width of [320, 390, 1280]) {
  test("layouts fit at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of [
      "/",
      "/contribute",
      "/lab/vanishing-cart/detective",
      "/lab/coupon-boundary/tester",
      "/lab/stale-search/reviewer",
      "/lab/vanishing-cart/developer",
    ]) {
      await page.goto("/#" + path);
      await expect(page.locator("h1")).toBeFocused();
      if (path.endsWith("developer"))
        await expect(page.locator(".cm-content")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        path,
      ).toBeLessThanOrEqual(width);
      if (width === 1280)
        expect(
          (await new AxeBuilder({ page }).analyze()).violations,
          path,
        ).toEqual([]);
    }
  });
}

test("production headers allow keyboard grading and accessible results at double zoom", async ({
  page,
}) => {
  const response = await page.goto(
    "http://127.0.0.1:5318/#/lab/vanishing-cart/developer",
  );
  expect(response?.headers()["content-security-policy"]).toContain(
    "'wasm-unsafe-eval'",
  );
  await page.locator("html").evaluate((el) => (el.style.zoom = "2"));
  const run = page.getByRole("button", { name: "Run checks" });
  await expect(run).toBeVisible();
  for (
    let i = 0;
    i < 40 && !(await run.evaluate((el) => el === document.activeElement));
    i++
  )
    await page.keyboard.press("Tab");
  await expect(run).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("3 of 6 checks passed");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
