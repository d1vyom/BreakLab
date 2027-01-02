import { expect, test, type Page } from "@playwright/test";

const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main" });

test("direct role links identify the role and lab", async ({ page }) => {
  for (const role of ["Detective", "Tester", "Developer", "Reviewer"]) {
    await page.goto("/#/lab/stale-search/" + role.toLowerCase());
    await expect(page).toHaveTitle(role + " · Stale search · BreakLab");
  }
});

test("workbench links to the current lab source folder", async ({ page }) => {
  const metadata = page.getByRole("group", { name: "Lab metadata", exact: true });
  const source = metadata.getByRole("link", { name: "View lab source", exact: true });

  await page.goto("/#/lab/vanishing-cart/detective");
  await expect(metadata).toBeVisible();
  await expect(metadata).not.toHaveAttribute("tabindex");
  await expect(metadata.locator("[tabindex]")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lab 01 Vanishing cart");
  await expect(source).toBeVisible();
  await expect(source).toHaveAttribute(
    "href",
    "https://github.com/D1VYOM/BreakLab/tree/main/labs/vanishing-cart",
  );
  await expect(metadata.getByText("Revision 1", { exact: true })).toBeVisible();

  await page.goto("/#/lab/coupon-boundary/detective");
  await expect(metadata).toBeVisible();
  await expect(metadata).not.toHaveAttribute("tabindex");
  await expect(metadata.locator("[tabindex]")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(source).toBeVisible();
  await expect(source).toHaveAttribute(
    "href",
    "https://github.com/D1VYOM/BreakLab/tree/main/labs/coupon-boundary",
  );
  await expect(metadata.getByText("Revision 2", { exact: true })).toBeVisible();
});

test("workbench displays the correct lab ID at mobile width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });

  await page.goto("/#/lab/vanishing-cart/detective");
  await expect(
    page.getByText("Lab ID: vanishing-cart", { exact: true }),
  ).toBeVisible();

  await page.goto("/#/lab/coupon-boundary/detective");
  await expect(
    page.getByText("Lab ID: coupon-boundary", { exact: true }),
  ).toBeVisible();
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

for (const [section, title] of [
  ["how", "How it works"],
  ["faq", "FAQ"],
] as const) {
  test(`direct ${section} links identify the section`, async ({ page }) => {
    await page.goto("/#/" + section);
    await expect(page).toHaveTitle(title + " · BreakLab");
    await expect(page.locator("#" + section)).toBeFocused();
    await expect(page.locator("#" + section)).toBeInViewport();
  });
}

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
  ["/#/", "Learn to debug by fixing broken apps.", "Debugging labs · BreakLab", "Home"],
  ["/#//", "Learn to debug by fixing broken apps.", "Debugging labs · BreakLab", "Home"],
  ["/#/labs", "Debugging labs", "Debugging labs · BreakLab", "Labs"],
  ["/#/contribute", "Contribute a lab", "Contribute a lab · BreakLab", "Contribute"],
  ["/#/contribute/", "Contribute a lab", "Contribute a lab · BreakLab", "Contribute"],
  [
    "/#/lab/vanishing-cart/detective",
    "Lab 01 Vanishing cart",
    "Detective · Vanishing cart · BreakLab",
    "Labs",
  ],
  [
    "/#/lab/vanishing-cart/detective/",
    "Lab 01 Vanishing cart",
    "Detective · Vanishing cart · BreakLab",
    "Labs",
  ],
  [
    "/#/lab/vanishing-cart/debrief",
    "Vanishing cart · Debrief",
    "Vanishing cart · Debrief · BreakLab",
    "Labs",
  ],
  [
    "/#/lab/vanishing-cart/debrief/",
    "Vanishing cart · Debrief",
    "Vanishing cart · Debrief · BreakLab",
    "Labs",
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

test("header navigation moves the single aria-current marker (#51)", async ({ page }) => {
  await page.goto("/#/labs");
  const nav = mainNav(page);
  await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await nav.getByRole("link", { name: "Contribute", exact: true }).click();
  await expect(page).toHaveTitle("Contribute a lab · BreakLab");
  await expect(nav.getByRole("link", { name: "Contribute", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.getByRole("link", { name: "Labs", exact: true })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(nav.getByRole("link", { name: /GitHub/ })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("copying a role link shares a clean route and opens the same role in a fresh context", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => {
    const copied: string[] = [];
    (window as unknown as { __copiedLinks: string[] }).__copiedLinks = copied;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied.push(text);
        },
      },
    });
  });

  await page.goto("/#/lab/vanishing-cart/developer");
  await page.getByRole("button", { name: "Reveal hint 1 of 3" }).click();
  await expect(page.getByText(/Hint 1 ·/)).toBeVisible();
  await page.getByRole("button", { name: "Plain text" }).click();
  const draft = page.getByRole("textbox", { name: "JavaScript draft" });
  const customDraft = "function step(state, action) { return state; }";
  await draft.fill(customDraft);

  const expectedHash = "#/lab/vanishing-cart/developer";
  await expect(page.getByText(/Share link:/)).toContainText(expectedHash);

  await page.getByRole("button", { name: "Copy role link", exact: true }).click();
  await expect(
    page.getByText("Copied link for Developer (Vanishing cart).", { exact: true }),
  ).toBeVisible();

  const copiedLinks = await page.evaluate(
    () => (window as unknown as { __copiedLinks: string[] }).__copiedLinks,
  );
  expect(copiedLinks).toHaveLength(1);
  const copiedUrl = new URL(copiedLinks[0]);
  expect(copiedUrl.search).toBe("");
  expect(copiedUrl.hash).toBe(expectedHash);

  // Local session remains intact after copying.
  await expect(draft).toHaveValue(customDraft);
  await expect(page.getByText(/Hint 1 ·/)).toBeVisible();

  const freshContext = await browser.newContext();
  try {
    const freshPage = await freshContext.newPage();
    await freshPage.goto(copiedLinks[0]);
    await expect(freshPage).toHaveTitle("Developer · Vanishing cart · BreakLab");
    await expect(freshPage.locator("h1")).toHaveText("Lab 01 Vanishing cart");
    await expect(
      freshPage.getByRole("link", { name: "Developer", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(freshPage.getByText("0 of 4 roles complete")).toBeVisible();
    await expect(freshPage.getByText(/Hint 1 ·/)).toHaveCount(0);
  } finally {
    await freshContext.close();
  }
});

test("copying a role link shows a fallback message when clipboard access is rejected or unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () => Promise.reject(new Error("Permission denied")),
      },
    });
  });

  await page.goto("/#/lab/coupon-boundary/tester");
  await page.getByRole("button", { name: "Copy role link", exact: true }).click();
  await expect(
    page.getByText(/Could not copy automatically\. Copy this link manually:/),
  ).toContainText("/#/lab/coupon-boundary/tester");

  const unavailableContext = await page.context().browser()!.newContext();
  try {
    const unavailablePage = await unavailableContext.newPage();
    await unavailablePage.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: undefined,
      });
    });

    await unavailablePage.goto("/#/lab/stale-search/reviewer");
    await unavailablePage
      .getByRole("button", { name: "Copy role link", exact: true })
      .click();
    await expect(
      unavailablePage.getByText(/Clipboard unavailable\. Copy this link manually:/),
    ).toContainText("/#/lab/stale-search/reviewer");
  } finally {
    await unavailableContext.close();
  }
});
