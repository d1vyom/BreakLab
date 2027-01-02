import { test, expect } from "@playwright/test";

test("directory search matches additional contributors and preserves existing search and difficulty filters", async ({
  page,
}) => {
  await page.route("**/src/content/index.ts*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        '\nconst __vc = catalog.find((l) => l.id === "vanishing-cart");' +
        '\nif (__vc) __vc.credits = [' +
        '{ name: "Riya Sen", url: "https://github.com/riya-sen", role: "Reviewer" }' +
        '];',
    });
  });

  await page.goto("/#/labs");

  const search = page.getByRole("searchbox", { name: "Search labs" });
  const cart = page.locator("article").filter({
    has: page.locator('a[href*="vanishing-cart"]'),
  });
  const coupon = page.locator("article").filter({
    has: page.locator('a[href*="coupon-boundary"]'),
  });

  await expect(cart).toBeVisible();
  await expect(coupon).toBeVisible();

  // Additional contributor search is case-insensitive.
  await search.fill("rIyA sEn");
  await expect(cart).toBeVisible();
  await expect(coupon).toHaveCount(0);

  // Difficulty filtering still applies to contributor searches.
  const difficulty = (
    await cart.getByText(/^(Easy|Intermediate)$/).textContent()
  )!.trim();
  const otherDifficulty =
    difficulty === "Easy" ? "Intermediate" : "Easy";

  await page.getByRole("button", {
    name: otherDifficulty,
    exact: true,
  }).click();
  await expect(cart).toHaveCount(0);

  await page.getByRole("button", {
    name: difficulty,
    exact: true,
  }).click();
  await expect(cart).toBeVisible();

  // Existing title and topic matching remain available.
  await search.fill("");
  const title = (await cart.getByRole("heading").textContent())!.trim();
  await search.fill(title);
  await expect(cart).toBeVisible();

  const metadata = await cart.locator('[class*="meta"]').innerText();
  const concept = metadata
    .replace(/\b(Easy|Intermediate)\b/, "")
    .trim();
  await search.fill(concept);
  await expect(cart).toBeVisible();

  // The primary author's name remains searchable.
  const author = (
    await cart.locator('a[href^="https://github.com/"]').first().textContent()
  )!.trim();
  await search.fill(author);
  await expect(cart).toBeVisible();

  // A single-author lab remains searchable by its primary author.
  const couponAuthor = (
    await coupon
      .locator('a[href^="https://github.com/"]')
      
      .first()
      .textContent()
  )!.trim();

  await search.fill(couponAuthor);
  await expect(coupon).toBeVisible();

  // An unrelated person's name must not match.
  await search.fill("NoSuchContributor987654");
  await expect(page.locator("article")).toHaveCount(0);
});
