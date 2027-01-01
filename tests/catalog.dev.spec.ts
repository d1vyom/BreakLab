import { test, expect } from "@playwright/test";
import { readdirSync, existsSync } from "node:fs";

const coupon = "coupon-boundary",
  search = "stale-search";

test("catalog discovers the receipt and search folders", async ({ page }) => {
  await page.goto("/");
  const catalog: { id: string }[] = await page.evaluate(
    async (path) => (await import(path)).catalog,
    "/src/content/index.ts",
  );
  expect(catalog.map((l) => l.id)).toContain("stale-search");
  expect(catalog.map((l) => l.id)).toContain(coupon);
  const folders = readdirSync("labs").filter((id) =>
    existsSync("labs/" + id + "/manifest.json"),
  );
  expect(catalog.map((l) => l.id).sort()).toEqual(folders.sort());
  for (const id of folders) {
    for (const role of ["detective", "tester", "developer", "reviewer"]) {
      await expect(
        page.locator('article a[href="#/lab/' + id + "/" + role + '"]').first(),
      ).toBeVisible();
    }
  }
});

test("earlier shop folder preserves the built-in library order", async ({
  page,
}) => {
  await page.route("**/src/content/index.ts*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        '\ncatalog.unshift({...catalog.find(l => l.id === "vanishing-cart"), id: "basket"});',
    });
  });
  await page.goto("/");
  const cards = page
    .getByRole("article")
    .getByRole("heading", { level: 3 })
    .getByRole("link");
  await expect(cards.first()).toBeVisible();
  const ids = await cards.evaluateAll((links) =>
    links.map((a) => a.getAttribute("href")?.split("/")[2]),
  );
  expect(ids.slice(0, 3)).toEqual(["vanishing-cart", coupon, search]);
  expect(ids).toContain("basket");
});
