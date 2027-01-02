import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const original = readFileSync("labs/vanishing-cart/original.js", "utf8");
const edited = original.replace(/\n/, "\n  // edited by the learner\n");

test("compare with original shows the draft's changed lines", async ({
  page,
}) => {
  await page.goto("/#/lab/vanishing-cart/developer");
  await page.getByRole("button", { name: "Plain text" }).click();
  const draft = page.getByLabel("JavaScript draft");
  await draft.fill(edited);

  const compare = page
    .locator("details")
    .filter({ hasText: "Compare with original" });
  await compare.locator("summary").click();
  await expect(
    compare.locator("span", { hasText: /^Original code$/ }),
  ).toBeVisible();
  await expect(
    compare.locator("span", { hasText: /^Your draft$/ }),
  ).toBeVisible();
  await expect(
    compare.locator("pre", { hasText: "// edited by the learner" }),
  ).toHaveCount(1);

  // The draft stays editable and the comparison follows it.
  await draft.fill(
    edited.replace("// edited by the learner", "// changed again"),
  );
  await expect(
    compare.locator("pre", { hasText: "// changed again" }),
  ).toHaveCount(1);
});

test("both panes stay visible on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/lab/vanishing-cart/developer");
  await page.getByRole("button", { name: "Plain text" }).click();
  await page.getByLabel("JavaScript draft").fill(edited);
  const compare = page
    .locator("details")
    .filter({ hasText: "Compare with original" });
  await compare.locator("summary").click();
  const panes = compare.locator("pre");
  await expect(panes).toHaveCount(2);
  await expect(panes.nth(0)).toBeVisible();
  await expect(panes.nth(1)).toBeVisible();
  for (const i of [0, 1]) {
    const box = await panes.nth(i).boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(375);
  }
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
});
