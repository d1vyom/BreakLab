import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const cart = "/#/lab/vanishing-cart/";
const reference = readFileSync("labs/vanishing-cart/reference.js", "utf8");

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function runEvidence(page: Page) {
  const summaries = page.locator("details summary"),
    retry = button(page, "Retry");
  for (let attempt = 0; attempt < 3; attempt++) {
    await button(page, attempt === 0 ? "Run evidence" : "Retry").click();
    await expect
      .poll(
        async () => (await summaries.count()) > 0 || (await retry.isVisible()),
      )
      .toBe(true);
    if ((await summaries.count()) > 0) {
      await expect(summaries.first()).toContainText(/^(Pass|Fail) ·/);
      return;
    }
  }
  throw new Error("Review evidence did not complete after retries.");
}

async function passRole(page: Page, action: string, nextRole: string) {
  const next = page.getByRole("link", {
      name: new RegExp("Continue to " + nextRole),
    }),
    retry = button(page, "Retry");
  for (let attempt = 0; attempt < 3; attempt++) {
    await button(page, attempt === 0 ? action : "Retry").click();
    await expect
      .poll(async () => (await next.isVisible()) || (await retry.isVisible()))
      .toBe(true);
    if (await next.isVisible()) return;
  }
  throw new Error(action + " did not pass after retries.");
}

async function completeCart(page: Page) {
  await page.goto(cart + "detective");
  await button(page, "Add notebook").click();
  await button(page, "Add notebook").click();
  await button(page, "Reload shop").click();
  await page.getByLabel("First unexpected event").selectOption("3");
  await page.getByLabel("Likely cause").selectOption("restore");
  await passRole(page, "Check diagnosis", "Tester");
  await page.getByRole("link", { name: "Continue to Tester" }).click();
  await button(page, "Use replay").click();
  await page.getByLabel("Expected value").fill("2");
  await passRole(page, "Check test", "Developer");
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(reference);
  await page.keyboard.press("Escape");
  await button(page, "Try draft").click();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await passRole(page, "Run checks", "Reviewer");
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();
  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("seed");
  await button(page, "Submit review").click();
  await runEvidence(page);
  await button(page, "Submit review").click();
  await page.goto(cart + "debrief");
}

for (const width of [320, 1280]) {
  test(`Debrief credits render before and after completion at ${width}px`, async ({
    page,
  }) => {
    await page.route("**/src/content/index.ts*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body:
          (await response.text()) +
          '\nconst __vc = catalog.find((l) => l.id === "vanishing-cart");' +
          '\nconst __credits = [' +
          '{ name: "Riya Sen", url: "https://github.com/riya-sen", role: "Reviewer" },' +
          '{ name: "Arun Rao", url: "https://github.com/arunrao", role: "Co-author" },' +
          '{ name: "Mina Patel", url: "https://github.com/mina-patel", role: "Editor" }' +
          '];' +
          '\nif (__vc) __vc.credits = __credits;',
      });
    });
    await page.setViewportSize({ width, height: 800 });

    await page.goto("/");
    await expect(
      page.getByRole("link", { name: "d1vyom" }).first(),
    ).toBeVisible();
    await expect(page.getByText(/Riya Sen|Arun Rao|Mina Patel/)).toHaveCount(0);

    await page.goto(cart + "debrief");
    const credits = page.getByRole("region", { name: "Credits" });
    const items = credits
      .getByRole("list", { name: "Additional credits" })
      .getByRole("listitem");
    const expected = [
      ["Reviewer", "Riya Sen", "https://github.com/riya-sen"],
      ["Co-author", "Arun Rao", "https://github.com/arunrao"],
      ["Editor", "Mina Patel", "https://github.com/mina-patel"],
    ] as const;
    const checkDebrief = async () => {
      await expect(credits).toBeVisible();
      await expect(credits.getByRole("link")).toHaveCount(4);
      await expect(
        credits.getByRole("link", { name: "d1vyom" }),
      ).toHaveAttribute("href", "https://github.com/d1vyom");
      await expect(items).toHaveText(
        expected.map(([role, name]) => `${role}: ${name}`),
      );
      for (const [, name, url] of expected) {
        await expect(credits.getByRole("link", { name })).toHaveAttribute(
          "href",
          url,
        );
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    };

    await expect(page.getByRole("link", { name: /Resume / })).toBeVisible();
    await checkDebrief();

    await completeCart(page);
    await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Accepted regression test steps" }),
    ).toBeVisible();
    await checkDebrief();
  });
}
