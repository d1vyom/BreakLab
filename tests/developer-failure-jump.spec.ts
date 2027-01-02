import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const developer = "/#/lab/vanishing-cart/developer";
const reference = readFileSync("labs/vanishing-cart/reference.js", "utf8");
const original = readFileSync("labs/vanishing-cart/original.js", "utf8");

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function draft(page: Page, source: string) {
  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(source);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
}

test("jump to the first failing check opens it without taking focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto(developer);
  await draft(page, original);
  await button(page, "Load example").click();
  await button(page, "Run checks").click();

  const rows = page.locator("details summary");
  await expect(rows.first()).toContainText(/^(Pass|Fail) ·/);
  const summaries = await rows.allInnerTexts();
  expect(summaries.some((s) => s.startsWith("Fail"))).toBe(true);

  const jump = button(page, "Jump to the first failing check");
  await expect(jump).toBeVisible();

  // The narrow layout keeps the control inside the viewport.
  const jumpBox = (await jump.boundingBox())!;
  expect(jumpBox.x).toBeGreaterThanOrEqual(-0.5);
  expect(jumpBox.x + jumpBox.width).toBeLessThanOrEqual(361);
  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);

  const firstFailing = page.locator("details", { has: page.locator("summary", { hasText: /^Fail ·/ }) }).first();
  await expect(firstFailing).not.toHaveAttribute("open", /.*/);

  await jump.click();
  await expect(firstFailing).toHaveAttribute("open", /.*/);
  await expect(jump).toBeFocused();
  // The row is scrolled into view.
  const box = await firstFailing.boundingBox();
  expect(box).not.toBeNull();
  const inView = await firstFailing.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top < window.innerHeight && r.bottom > 0;
  });
  expect(inView).toBe(true);

  const preview = button(page, "Preview Two notebooks through step 3");
  await expect(preview).toBeVisible();
  const evidence = page.locator("#Evidence");
  await expect(evidence).toContainText("1. Add notebook");
  const evidenceBefore = await evidence.innerText();
  const failingSummary = await firstFailing.locator("summary").innerText();
  const credit = page.getByText("0 of 4 roles complete", { exact: true });
  const creditBefore = await credit.innerText();
  await preview.click();

  const app = page.getByRole("region", { name: "Stationery shop" });
  await expect(
    app.getByRole("group", { name: "Developer test preview" }),
  ).toContainText("Two notebooks through step 3: Reload shop");
  await expect(
    app.getByText("Live (step 3 of 3): Reload shop"),
  ).toBeVisible();
  await expect(app.getByText(/^Notebook quantity/).locator("b")).toHaveText("0");
  expect(await evidence.innerText()).toBe(evidenceBefore);
  expect(await firstFailing.locator("summary").innerText()).toBe(
    failingSummary,
  );
  await expect(credit).toHaveText(creditBefore);

  await button(page, "Restart simulation").click();
  await expect(
    app.getByRole("group", { name: "Developer test preview" }),
  ).toHaveCount(0);
  await expect(button(page, "Add notebook")).toBeEnabled();

  const throwsOnReload = `function step(state, action) {
    if (action.type === "reload") throw new Error("Preview-only failure");
    return state;
  }`;
  await draft(page, throwsOnReload);
  await button(page, "Preview Two notebooks through step 3").click();
  await expect(app.getByRole("alert")).toContainText(
    "Preview failed: Step 3",
  );
  await expect(button(page, "Retry preview")).toBeVisible();

  const controlCase = page
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: /^Pass · Add and clear · Step 2/ }) });
  await controlCase.locator("summary").click();
  await button(page, "Preview Add and clear through step 2").click();
  await expect(
    app.getByRole("group", { name: "Developer test preview" }),
  ).toContainText("Add and clear through step 2: Clear cart");
  await expect(app.getByRole("alert")).toHaveCount(0);
  await expect(button(page, "Retry preview")).toHaveCount(0);

  // A rerun where everything passes removes the jump.
  await draft(page, reference);
  await button(page, "Run checks").click();
  await expect(rows.first()).toContainText(/^Pass ·/);
  await expect(page.getByRole("button", { name: "Jump to the first failing check" })).toHaveCount(0);
});
