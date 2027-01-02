import { expect, test, type Page } from "@playwright/test";
import { labs, labCount } from "./expected-labs";

for (const width of [1440, 390]) {
  test(`every lab's role strip fits its card at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });

    for (const path of ["/#/", "/#/labs"]) {
      await page.goto(path);
      const cards = page.getByRole("article");
      await expect(cards).toHaveCount(labCount);
      for (const card of await cards.all()) {
        const strip = card.getByRole("navigation", { name: / roles$/ });
        const cardBox = (await card.boundingBox())!;
        const stripBox = (await strip.boundingBox())!;
        expect(stripBox.x - cardBox.x).toBeCloseTo(1, 0);
        expect(
          cardBox.x + cardBox.width - stripBox.x - stripBox.width,
        ).toBeCloseTo(1, 0);

        const links = strip.getByRole("link");
        await expect(links).toHaveCount(4);
        const first = (await links.first().boundingBox())!;
        const lowerLeft = width === 390 ? links.nth(2) : links.first();
        const last = (await links.last().boundingBox())!;
        expect(last.y > first.y).toBe(width === 390);
        await expect(lowerLeft).not.toHaveCSS(
          "border-bottom-left-radius",
          "0px",
        );
        await expect(links.last()).not.toHaveCSS(
          "border-bottom-right-radius",
          "0px",
        );
        for (const role of await links.all()) {
          expect((await role.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      }
    }
  });
}

for (const [view, path] of [
  ["homepage", "/#/"],
  ["directory", "/#/labs"],
]) {
  test(`role icons pop without underlining labels on each ${view} card`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(path);
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(labCount);

    for (const [index, card] of (await cards.all()).entries()) {
      const role = card
        .getByRole("navigation", { name: / roles$/ })
        .getByRole("link")
        .nth(index % 4);
      const icon = role.locator("svg");
      await icon.hover();
      await expect(role).toHaveCSS("text-decoration-line", "none");
      await expect(icon).toHaveCSS(
        "transform",
        "matrix(1.12, 0, 0, 1.12, 0, -5)",
      );
    }
  });
}

test("card role icons show a static shadow with reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#/labs");
  const role = page
    .getByRole("navigation", { name: "Vanishing cart roles" })
    .getByRole("link", { name: "Detective" });
  const icon = role.locator("svg");
  const shadow = await icon.evaluate(
    (element) => getComputedStyle(element).boxShadow,
  );

  await page.keyboard.press("Tab");
  await role.focus();
  await expect(role).toHaveCSS("outline-style", "solid");
  await expect(icon).not.toHaveCSS("box-shadow", shadow);
  await expect(icon).toHaveCSS("transform", "none");
  await expect(role).toHaveCSS("text-decoration-line", "none");
});

test("lab role tabs lift each icon without underlining the labels", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.emulateMedia({ reducedMotion: "no-preference" });

  for (const [id, title] of Object.entries(labs)) {
    await page.goto(`/#/lab/${id}/detective`);
    const tabs = page.getByRole("navigation", { name: title + " roles" });
    const links = tabs.getByRole("link");
    await expect(links).toHaveCount(4);
    for (const role of await links.all()) {
      const icon = role.locator("svg");
      await icon.hover();
      await expect(role).toHaveCSS("text-decoration-line", "none");
      await expect(icon).toHaveCSS(
        "transform",
        "matrix(1.12, 0, 0, 1.12, 0, -5)",
      );
    }
    await expect(tabs.getByRole("link", { name: "Detective" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
});

test("lab role tabs keep static keyboard feedback with reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });

  for (const route of ["detective", "debrief"]) {
    await page.goto(`/#/lab/vanishing-cart/${route}`);
    const tester = page
      .getByRole("navigation", { name: "Vanishing cart roles" })
      .getByRole("link", { name: "Tester" });
    const icon = tester.locator("svg");
    const shadow = await icon.evaluate(
      (element) => getComputedStyle(element).boxShadow,
    );

    await page.keyboard.press("Tab");
    await tester.focus();
    await expect(tester).toHaveCSS("outline-style", "solid");
    await expect(tester).toHaveCSS("outline-offset", "-3px");
    await expect(tester).toHaveCSS("text-decoration-line", "none");
    await expect(icon).not.toHaveCSS("box-shadow", shadow);
    await expect(icon).toHaveCSS("transform", "none");
  }
});

// Each card's main action link, found by its destination.
function action(page: Page, id: string, target: string) {
  return page
    .locator("article")
    .locator(`a[href="#/lab/${id}/${target}"]`)
    .filter({ hasText: /Resume|Debrief|debrief|Open lab|Start/ });
}

async function visit(page: Page, id: string, role: string) {
  await page.goto(`/#/lab/${id}/${role}`);
  // A hash transition can still show the previous page's heading.
  await expect(page.locator('main a[aria-current="page"]')).toHaveAttribute(
    "href",
    `#/lab/${id}/${role}`,
  );
  await page.goto("/#/");
  await expect(
    page.getByRole("tablist", { name: "Explore roles" }),
  ).toBeVisible();
}

async function expectUniqueNames(page: Page, names: string[]) {
  expect(new Set(names).size).toBe(names.length);
  for (const name of names)
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(1);
}

// Marks every visited lab complete in saved progress.
async function completeVisited(page: Page) {
  const saved = {
    "cart-capacity": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
      value: "20",
    },
    "coupon-boundary": {
      field: "discount",
      action: { type: "subtotal", value: 50000 },
      value: "50",
    },
    "coupon-toggle-clear": {
      field: "discount",
      action: { type: "subtotal", value: 50000 },
      value: "0",
    },
    "invalid-coupon": {
      field: "discount",
      action: { type: "subtotal", value: 50100 },
      value: "0",
    },
    "discount-precision": {
      field: "discount",
      action: { type: "subtotal", value: 50100 },
      value: "50.1",
    },
    "mixed-cart": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
      value: "1",
    },
    "replace-cart-item": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
      value: "1",
    },
    "pencil-removal": {
      field: "cart.pencil",
      action: { type: "remove", sku: "pencil" },
      value: "0",
    },
    "remove-cart": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
      value: "0",
    },
    "remove-underflow": {
      field: "cart.notebook",
      action: { type: "remove", sku: "notebook" },
      value: "0",
    },
    "premature-search-result": {
      field: "results",
      action: { type: "search", id: 1, query: "ca" },
      value: "",
    },
    "stale-results-on-search": {
      field: "results",
      action: { type: "search", id: 1, query: "ca" },
      value: "",
    },
    "stale-search": {
      field: "results",
      action: { type: "search", id: 1, query: "ca" },
      value: "0",
    },
    "vanishing-cart": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
      value: "0",
    },
    "receipt-coupon-selection": { field: "total", action: { type: "subtotal", value: 50100 }, value: "501" },
    "receipt-reset-basket": {
      field: "discount",
      action: { type: "subtotal", value: 50100 },
      value: "5010",
    },
    "search-count-duplicate": {
      field: "results.length",
      action: { type: "search", id: 1, query: "dune" },
      value: "0",
    },
    "search-placeholder-match": {
      field: "results",
      action: { type: "search", id: 1, query: "cat" },
      value: "",
    },
    "search-query-reset": {
      field: "query",
      action: { type: "search", id: 1, query: "pine" },
      value: "",
    },
    "cart-spill": {
      field: "cart.pencil",
      action: { type: "add", sku: "notebook" },
      value: "19",
    },
    "mixed-cart-clear": {
      field: "cart.pencil",
      action: { type: "clear" },
      value: "0",
    },
    "zero-line-reload": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
      value: "1",
    },
    "reload-swap": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
      value: "1",
    },

    "search-empty-pending": {
      field: "pending.length",
      action: { type: "search", id: 1, query: "moss" },
      value: "1",
    },

  };
  await page.evaluate((saved) => {
    for (const key of Object.keys(localStorage)) {
      const progress = JSON.parse(localStorage.getItem(key)!);
      const { field, action, value } = saved[progress.id as keyof typeof saved];
      progress.accepted = { actions: [action], field, value };
      for (const role of Object.keys(progress.earned))
        progress.earned[role] = true;
      for (const review of Object.values<{ passed: boolean }>(progress.reviews))
        review.passed = true;
      localStorage.setItem(key, JSON.stringify(progress));
    }
  }, saved);
  await page.reload();
}

test("unvisited lab actions name the role and lab", async ({ page }) => {
  await page.goto("/#/");
  await expect(page.locator("article")).toHaveCount(labCount);

  const names = [];
  for (const [id, title] of Object.entries(labs)) {
    const link = action(page, id, "detective");
    const verb = (await link.innerText()).includes("Start")
      ? "Start investigating"
      : "Open lab";
    const name = `${verb}: Detective: ${title}`;
    await expect(link).toHaveAccessibleName(name);
    names.push(name);
  }
  await expectUniqueNames(page, names);
});

test("action names follow visited and complete state", async ({ page }) => {
  await visit(page, "coupon-boundary", "developer");
  await visit(page, "vanishing-cart", "tester");

  await expect(action(page, "vanishing-cart", "tester")).toHaveAccessibleName(
    "Resume Tester: Vanishing cart",
  );
  await expect(
    action(page, "coupon-boundary", "developer"),
  ).toHaveAccessibleName("Resume Developer: Coupon boundary");

  await completeVisited(page);

  // Unfinished labs are featured first, so both of these are smaller cards.
  for (const [id, title] of [
    ["vanishing-cart", "Vanishing cart"],
    ["coupon-boundary", "Coupon boundary"],
  ]) {
    await expect(action(page, id, "debrief")).toHaveAccessibleName(
      new RegExp(`^(View debrief|Debrief): ${title}$`),
    );
  }
});

test("the featured completed lab names its debrief on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const id of Object.keys(labs)) await visit(page, id, "detective");
  await completeVisited(page);

  const names = [];
  for (const [id, title] of Object.entries(labs)) {
    const link = action(page, id, "debrief");
    const featured = (await link.innerText()).includes("View debrief");
    const name = `${featured ? "View debrief" : "Debrief"}: ${title}`;
    await expect(link).toHaveAccessibleName(name);
    names.push(name);
  }
  expect(names.filter((n) => n.startsWith("View debrief"))).toHaveLength(1);
  await expectUniqueNames(page, names);

  await page.goto("/#/lab/coupon-boundary/tester");
  await expect(
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Resume", exact: true }),
  ).toHaveAttribute("href", "#/lab/coupon-boundary/debrief");
});

test("workbench bookmark toggles preserve role completion and saved drafts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/lab/vanishing-cart/detective");
  await page.getByRole("button", { name: "Add notebook", exact: true }).click();
  await page.getByRole("button", { name: "Reload shop", exact: true }).click();
  await page.getByLabel("First unexpected event").selectOption("2");
  await page.getByLabel("Likely cause").selectOption("restore");
  await page.getByRole("button", { name: "Check diagnosis" }).click();
  await expect(
    page.getByText("1 of 4 roles complete", { exact: true }),
  ).toBeVisible();

  const roles = page.getByRole("navigation", { name: "Vanishing cart roles" });
  await roles.getByRole("link", { name: "Developer" }).click();
  await page.getByRole("button", { name: "Plain text" }).click();
  const draft = page.getByLabel("JavaScript draft");
  const edited = "// keep this draft\n" + (await draft.inputValue());
  await draft.fill(edited);
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  const progress = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith("breaklab:v1:"))
        .sort()
        .map((key) => [key, localStorage.getItem(key)]),
    );
  const before = await progress();
  const bookmark = page.getByRole("button", {
    name: "Bookmark: Vanishing cart",
    exact: true,
  });

  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  await bookmark.focus();
  await page.keyboard.press("Space");
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await expect(bookmark).toBeFocused();
  await expect(draft).toHaveValue(edited);
  expect(await progress()).toEqual(before);

  await page.goto("/#/labs");
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  const filter = page.getByRole("button", { name: "Bookmarks", exact: true });
  await filter.click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.goto("/#/lab/vanishing-cart/developer");
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await expect(draft).toHaveValue(edited);
  await expect(
    page.getByText("1 of 4 roles complete", { exact: true }),
  ).toBeVisible();
  const resumed = await progress();
  await bookmark.click();
  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  expect(await progress()).toEqual(resumed);
  await page.goto("/#/labs");
  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  await filter.click();
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("workbench bookmark follows directory changes in another tab and across roles", async ({
  page,
  context,
}) => {
  await page.goto("/#/lab/coupon-boundary/detective");
  const name = "Bookmark: Coupon boundary";
  const bookmark = page.getByRole("button", { name, exact: true });
  const directory = await context.newPage();
  await directory.goto("/#/labs");
  const cardBookmark = directory.getByRole("button", { name, exact: true });

  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  await cardBookmark.click();
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  const roles = page.getByRole("navigation", { name: "Coupon boundary roles" });
  for (const role of ["Tester", "Developer", "Reviewer"]) {
    await roles.getByRole("link", { name: role }).click();
    await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  }
  await bookmark.click();
  await expect(cardBookmark).toHaveAttribute("aria-pressed", "false");
  await directory.reload();
  await expect(cardBookmark).toHaveAttribute("aria-pressed", "false");
});
