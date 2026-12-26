import { expect, test, type Page } from "@playwright/test";

const labs = {
  "coupon-boundary": "Coupon boundary",
  "remove-cart": "The returning notebook",
  "stale-search": "Stale search",
  "vanishing-cart": "Vanishing cart",
};

// Each card's main action link, found by its destination.
function action(page: Page, id: string, target: string) {
  return page
    .locator("article")
    .locator(`a[href="#/lab/${id}/${target}"]`)
    .filter({ hasText: /Resume|Debrief|debrief|Open lab|Start/ });
}

async function visit(page: Page, id: string, role: string) {
  await page.goto(`/#/lab/${id}/${role}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/#/");
}

async function expectUniqueNames(page: Page, names: string[]) {
  expect(new Set(names).size).toBe(names.length);
  for (const name of names)
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(1);
}

test("unvisited lab actions name the role and lab", async ({ page }) => {
  await page.goto("/#/");
  await expect(page.locator("article")).toHaveCount(4);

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

  // Mark both visited labs complete in saved progress.
  // The Tester role counts as complete only with a saved accepted test.
  const saved = {
    "vanishing-cart": {
      field: "cart.notebook",
      action: { type: "add", sku: "notebook" },
    },
    "coupon-boundary": {
      field: "discount",
      action: { type: "subtotal", value: 49900 },
    },
  };
  await page.evaluate((saved) => {
    for (const key of Object.keys(localStorage)) {
      const progress = JSON.parse(localStorage.getItem(key)!);
      const { field, action } = saved[progress.id as keyof typeof saved];
      progress.accepted = { actions: [action], field, value: "0" };
      for (const role of Object.keys(progress.earned))
        progress.earned[role] = true;
      for (const review of Object.values<{ passed: boolean }>(progress.reviews))
        review.passed = true;
      localStorage.setItem(key, JSON.stringify(progress));
    }
  }, saved);
  await page.reload();

  // One of these is the featured card, the other a smaller one.
  for (const [id, title] of [
    ["vanishing-cart", "Vanishing cart"],
    ["coupon-boundary", "Coupon boundary"],
  ]) {
    await expect(action(page, id, "debrief")).toHaveAccessibleName(
      new RegExp(`^(View debrief|Debrief): ${title}$`),
    );
  }
});
