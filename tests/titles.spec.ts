import { readFileSync } from "node:fs";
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

for (const id of ["vanishing-cart", "stale-search"]) {
  test(`shows the manifest revision on direct links for ${id}`, async ({
    page,
  }) => {
    const { revision } = JSON.parse(
      readFileSync(`labs/${id}/manifest.json`, "utf8"),
    );
    await page.setViewportSize({ width: 320, height: 800 });
    for (const role of [
      "detective",
      "tester",
      "developer",
      "reviewer",
      "debrief",
    ]) {
      await page.goto("about:blank");
      await page.goto(`/#/lab/${id}/${role}`);
      const label = page.getByText(`Revision ${revision}`, { exact: true });
      await expect(label).toBeVisible();
      expect(
        await label.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return (
            rect.left >= 0 &&
            rect.right <= window.innerWidth &&
            el.scrollWidth <= el.clientWidth
          );
        }),
      ).toBe(true);
    }
  });
}
