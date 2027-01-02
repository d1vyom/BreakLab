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

  // A rerun where everything passes removes the jump.
  await draft(page, reference);
  await button(page, "Run checks").click();
  await expect(rows.first()).toContainText(/^Pass ·/);
  await expect(page.getByRole("button", { name: "Jump to the first failing check" })).toHaveCount(0);
});
