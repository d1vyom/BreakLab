import { test, expect, type Page } from "@playwright/test";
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
  await expect(page.getByRole("status")).toContainText("Some checks failed");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

for (const { name, width, zoom } of [
  { name: "320px", width: 320, zoom: "1" },
  { name: "double zoom", width: 1280, zoom: "2" },
]) {
  test(`a long result panel scrolls by keyboard at ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/#/lab/stale-search/developer");
    await page.locator("html").evaluate((el, z) => (el.style.zoom = z), zoom);
    await page.getByRole("button", { name: "Plain text" }).click();
    await page
      .getByLabel("JavaScript draft")
      .fill(
        'function step(state) { return { ...state, results: ["x".repeat(100)] }; }',
      );
    await page.getByRole("button", { name: "Run checks" }).click();
    const results = page
      .locator("details")
      .filter({ has: page.locator("summary", { hasText: /^Fail ·/ }) });
    const first = results.nth(0).locator("summary");
    const next = results.nth(1).locator("summary");
    await first.focus();
    await page.keyboard.press("Enter");
    const panel = results.nth(0).getByRole("group", {
      name: /^Actual and expected state · /,
    });
    await expect(panel).toBeVisible();

    await page.keyboard.press("Tab");
    await expect(panel).toBeFocused();
    await expect(panel).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => panel.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
  });
}

test("a short result panel adds no tab stop until it overflows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/lab/vanishing-cart/developer");
  await page.getByRole("button", { name: "Run checks" }).click();
  const results = page
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: /^(Pass|Fail) ·/ }) });
  const panel = results.nth(0).locator("pre");
  await results.nth(0).locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute("tabindex");
  await page.keyboard.press("Tab");
  await expect(results.nth(1).locator("summary")).toBeFocused();

  await panel.evaluate((el) => (el.style.width = "100px"));
  await expect(panel).toHaveAttribute("tabindex", "0");
  await panel.evaluate((el) => (el.style.width = ""));
  await expect(panel).not.toHaveAttribute("tabindex");
});

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

test("preview loads role artwork after a direct lab visit", async ({
  page,
  baseURL,
}) => {
  await page.goto("/#/lab/vanishing-cart/detective");
  await expect(button(page, "Check diagnosis")).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).click();

  const tabs = page.getByRole("tablist", { name: "Explore roles" });
  const art = page.getByRole("img", { name: /Illustration/ });
  const link = page.getByRole("tabpanel").getByRole("link");

  for (const name of ["Detective", "Tester", "Developer", "Reviewer"]) {
    const role = name.toLowerCase();
    await tabs.getByRole("tab", { name: new RegExp(name) }).click();
    const path = "/roles/" + role + ".webp";
    await expect(art).toHaveAttribute("src", path);
    await expect(art).toBeVisible();
    const source = await art.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return img.currentSrc;
    });
    expect(source).toBe(new URL(path, baseURL).href);
    await expect(link).toHaveAttribute("href", "#/lab/vanishing-cart/" + role);
  }

  await link.click();
  await expect(page).toHaveURL("/#/lab/vanishing-cart/reviewer");
  await expect(button(page, "Run evidence")).toBeVisible();
});

test("release preview stays same-origin and completes a role", async ({
  page,
}) => {
  const baseURL = test.info().project.use.baseURL;
  expect(
    baseURL,
    "this spec needs a baseURL to know what same-origin means",
  ).toBeTruthy();
  const origin = new URL(baseURL!).origin;

  const blocked: string[] = [];
  const sameOrigin: string[] = [];

  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (new URL(url).origin !== origin) {
      blocked.push(url);
      return route.abort();
    }
    sameOrigin.push(url);
    return route.continue();
  });

  await page.goto("/");

  const art = page.getByRole("img", { name: /Illustration/ });
  await expect(art).toBeVisible();
  await expect
    .poll(() => art.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  

  await page.getByRole("link", { name: /Start investigating/ }).click();
  await button(page, "Add notebook").click();
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await page.getByLabel("First unexpected event").selectOption("3");
  await page.getByLabel("Likely cause").selectOption("restore");
  await button(page, "Check diagnosis").click();
  await expect(page.getByRole("status")).toContainText(
    "Roles complete: 1 of 4",
  );

  expect(sameOrigin.some((u) => u.endsWith(".wasm"))).toBe(true);
  expect(sameOrigin.some((u) => /worker/i.test(u))).toBe(true);

  const hrefs = await page
    .getByRole("link")
    .evaluateAll((els) => els.map((el) => el.getAttribute("href")));
  expect(hrefs.length).toBeGreaterThan(0);
  expect(hrefs.every((h) => h && h !== "#")).toBe(true);
  await expect(
    page.getByRole("link", { name: /Continue to Tester/ }),
  ).toHaveAttribute("href", /.+/);

  expect(blocked).toEqual([]);
});
