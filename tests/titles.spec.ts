import { expect, test, type Page } from "@playwright/test";

const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main" });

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

for (const [route, heading, title, activeNav] of [
  ["/#/", "Debugging labs", "Debugging labs · BreakLab", "Labs"],
  ["/#//", "Debugging labs", "Debugging labs · BreakLab", "Labs"],
  ["/#/contribute", "Contribute a lab", "Contribute a lab · BreakLab", "Contribute"],
  ["/#/contribute/", "Contribute a lab", "Contribute a lab · BreakLab", "Contribute"],
  [
    "/#/lab/vanishing-cart/detective",
    "Lab 01 Vanishing cart",
    "Detective · Vanishing cart · BreakLab",
    null,
  ],
  [
    "/#/lab/vanishing-cart/detective/",
    "Lab 01 Vanishing cart",
    "Detective · Vanishing cart · BreakLab",
    null,
  ],
  [
    "/#/lab/vanishing-cart/debrief",
    "Vanishing cart · Debrief",
    "Vanishing cart · Debrief · BreakLab",
    null,
  ],
  [
    "/#/lab/vanishing-cart/debrief/",
    "Vanishing cart · Debrief",
    "Vanishing cart · Debrief · BreakLab",
    null,
  ],
] as const) {
  test(`route ${route} renders heading, title, focus, and active nav`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveTitle(title);
    const h1 = page.locator("h1");
    await expect(h1).toHaveText(heading);
    await expect(h1).toBeFocused();
    const nav = mainNav(page);
    if (activeNav) {
      await expect(nav.getByRole("link", { name: activeNav, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    } else {
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
    }
    if (route.includes("/detective")) {
      await expect(page.getByRole("link", { name: "Detective", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
    if (route.includes("/debrief")) {
      await expect(page.getByRole("link", { name: "Resume Detective", exact: true })).toBeVisible();
    }
  });
}

test("copy link shares the current role and opens it in a fresh context", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as Window & { copiedText?: string }).copiedText = text;
        },
      },
    });
  });
  await page.goto("/#/lab/vanishing-cart/developer");
  await page.getByRole("button", { name: "Plain text", exact: true }).click();
  const draft = "function step(state, action) { return state; }";
  await page.getByLabel("JavaScript draft").fill(draft);
  const copy = page.getByRole("button", { name: /Copy link/ });
  await copy.focus();
  await copy.press("Enter");
  const expected = new URL("/#/lab/vanishing-cart/developer", page.url()).href;
  const copied = await page.evaluate(
    () => (window as Window & { copiedText?: string }).copiedText,
  );
  expect(copied).toBe(expected);
  expect(new URL(copied!).search).toBe("");
  expect(new URL(copied!).hash).toBe("#/lab/vanishing-cart/developer");
  const status = page.locator('[aria-live="polite"]');
  await expect(status).toContainText("Link copied");
  await expect(status).toContainText(expected);
  await expect(page.getByLabel("JavaScript draft")).toHaveValue(draft);

  const fresh = await browser.newContext();
  const freshPage = await fresh.newPage();
  await freshPage.goto(copied!);
  await expect(freshPage).toHaveTitle("Developer · Vanishing cart · BreakLab");
  await expect(
    freshPage.getByRole("link", { name: "Developer", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(freshPage.getByText("0 of 4 roles complete")).toBeVisible();
  await freshPage
    .getByRole("button", { name: "Plain text", exact: true })
    .click();
  await expect(freshPage.getByLabel("JavaScript draft")).not.toHaveValue(draft);
  await fresh.close();
});

test("copy link falls back when clipboard access is rejected", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () => Promise.reject(new Error("Clipboard denied")),
      },
    });
  });
  await page.goto("/#/lab/vanishing-cart/detective");
  await page.getByRole("button", { name: /Copy link/ }).click();
  const expected = new URL("/#/lab/vanishing-cart/detective", page.url()).href;
  const status = page.locator('[aria-live="polite"]');
  await expect(status).toContainText("Clipboard unavailable");
  await expect(status).toContainText(expected);
});

test("invalid routes and extra segments remain unavailable", async ({ page }) => {
  for (const route of [
    "/#///",
    "/#/contribute//",
    "/#/lab/vanishing-cart/detective//",
    "/#/lab/vanishing-cart/debrief//",
    "/#/lab/unknown-lab/detective",
    "/#/lab/unknown-lab/detective/",
    "/#/lab/unknown-lab/debrief/",
    "/#/lab/vanishing-cart/unknown",
    "/#/lab/vanishing-cart/unknown/",
    "/#/lab/vanishing-cart",
    "/#/lab/vanishing-cart/",
    "/#/contribute/extra",
    "/#/contribute/extra/",
    "/#/lab/vanishing-cart/detective/extra",
    "/#/lab/vanishing-cart/detective/extra/",
    "/#/lab/vanishing-cart/debrief/extra/",
  ]) {
    await page.goto(route);
    await expect(page, route).toHaveTitle("Lab or role unavailable · BreakLab");
    const h1 = page.locator("h1");
    await expect(h1, route).toHaveText("Lab or role unavailable");
    await expect(h1, route).toBeFocused();
    await expect(mainNav(page).locator('[aria-current="page"]'), route).toHaveCount(0);
  }
});
