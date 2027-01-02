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
    await expect(
      page.getByRole("link", { name: "Credits: Vanishing cart" }),
    ).toHaveAttribute("href", "#/lab/vanishing-cart/debrief");
    await expect(
      page.getByRole("link", { name: "Credits: Coupon boundary" }),
    ).toHaveCount(0);

    await page.goto("/#/labs");
    const vcCard = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Vanishing cart" }) });
    await expect(vcCard.getByRole("link", { name: "d1vyom" })).toHaveAttribute(
      "href",
      "https://github.com/d1vyom",
    );
    await expect(vcCard.getByText(/Riya Sen|Arun Rao|Mina Patel/)).toHaveCount(
      0,
    );
    const creditsLink = vcCard.getByRole("link", {
      name: "Credits: Vanishing cart",
    });
    await expect(creditsLink).toHaveAttribute(
      "href",
      "#/lab/vanishing-cart/debrief",
    );
    await expect(
      page.getByRole("link", { name: "Credits: Coupon boundary" }),
    ).toHaveCount(0);

    await creditsLink.click();
    await expect(page).toHaveURL(new RegExp(cart + "debrief$"));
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
    await expect(page.getByRole("heading", { name: "Patch review" })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("list", { name: "Accepted regression test steps" }),
    ).toHaveCount(0);
    await checkDebrief();

    await completeCart(page);
    await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Accepted regression test steps" }),
    ).toBeVisible();
    await checkDebrief();
  });
}

test("Contribute deduplicates contributor profiles case-insensitively while preserving lab credits", async ({
  page,
}) => {
  await page.route("**/src/content/index.ts*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        '\nconst __vc = catalog.find((l) => l.id === "vanishing-cart");' +
        '\nconst __cb = catalog.find((l) => l.id === "coupon-boundary");' +
        '\nif (__vc) {' +
        '\n  __vc.author = { name: "Asha Rao", url: "https://github.com/asha-rao" };' +
        '\n  __vc.credits = [' +
        '\n    { name: "Riya Sen", url: "https://github.com/riya-sen", role: "Reviewer" },' +
        '\n    { name: "Mina Patel", url: "https://github.com/mina-patel", role: "Editor" },' +
        '\n  ];' +
        '\n}' +
        '\nif (__cb) {' +
        '\n  __cb.author = { name: "ASHA RAO", url: "https://github.com/ASHA-RAO" };' +
        '\n  __cb.credits = [' +
        '\n    { name: "Riya (Co)", url: "https://github.com/RIYA-SEN", role: "Co-author" },' +
        '\n    { name: "Arun Dev", url: "https://github.com/arun-dev", role: "Reviewer" },' +
        '\n  ];' +
        '\n}',
    });
  });

  await page.goto("/#/contribute");
  const people = page.getByRole("list", {
    name: "Lab authors and contributors",
  });
  const links = people.locator('a[href^="https://"]');
  await expect(links.first()).toBeVisible();
  const hrefs = await links.evaluateAll((els) =>
    els.map((el) => el.getAttribute("href") ?? ""),
  );

  expect(hrefs.filter((h) => /^https:\/\/github\.com\/asha-rao$/i.test(h))).toEqual([
    "https://github.com/asha-rao",
  ]);
  expect(hrefs.filter((h) => /^https:\/\/github\.com\/riya-sen$/i.test(h))).toEqual([
    "https://github.com/riya-sen",
  ]);
  expect(hrefs).toContain("https://github.com/mina-patel");
  expect(hrefs).toContain("https://github.com/arun-dev");
  expect(hrefs).toContain("https://github.com/Bhavnoor9407");
  expect(new Set(hrefs.map((h) => h.toLowerCase())).size).toBe(hrefs.length);

  await expect(people.getByRole("link", { name: "Asha Rao", exact: true })).toHaveAttribute(
    "href",
    "https://github.com/asha-rao",
  );
  await expect(people.getByRole("link", { name: "Riya Sen", exact: true })).toHaveAttribute(
    "href",
    "https://github.com/riya-sen",
  );

  // One person holds different roles in the two labs, under either URL casing.
  const labsOf = (name: string) =>
    people.getByRole("list", { name: "Labs credited to " + name, exact: true });
  await expect(labsOf("Asha Rao").getByRole("listitem")).toHaveText([
    "Author: Vanishing cart, Coupon boundary",
  ]);
  await expect(labsOf("Riya Sen").getByRole("listitem")).toHaveText([
    "Reviewer: Vanishing cart",
    "Co-author: Coupon boundary",
  ]);
  await expect(labsOf("Mina Patel").getByRole("listitem")).toHaveText([
    "Editor: Vanishing cart",
  ]);
  await expect(labsOf("Arun Dev").getByRole("listitem")).toHaveText([
    "Reviewer: Coupon boundary",
  ]);
  const lesson = labsOf("Riya Sen").getByRole("link", {
    name: "Coupon boundary",
  });
  await expect(lesson).toHaveAttribute(
    "href",
    "#/lab/coupon-boundary/detective",
  );
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await lesson.click();
  await expect(
    page.getByRole("heading", { name: "Coupon boundary", level: 1 }),
  ).toBeVisible();

  await page.goto("/#/lab/vanishing-cart/debrief");
  const vcCredits = page.getByRole("region", { name: "Credits" });
  await expect(vcCredits.getByRole("link", { name: "Asha Rao" })).toHaveAttribute(
    "href",
    "https://github.com/asha-rao",
  );
  await expect(
    vcCredits.getByRole("list", { name: "Additional credits" }).getByRole("listitem"),
  ).toHaveText(["Reviewer: Riya Sen", "Editor: Mina Patel"]);
  await expect(vcCredits.getByRole("link", { name: "Riya Sen" })).toHaveAttribute(
    "href",
    "https://github.com/riya-sen",
  );

  await page.goto("/#/lab/coupon-boundary/debrief");
  const cbCredits = page.getByRole("region", { name: "Credits" });
  await expect(cbCredits.getByRole("link", { name: "ASHA RAO" })).toHaveAttribute(
    "href",
    "https://github.com/ASHA-RAO",
  );
  await expect(
    cbCredits.getByRole("list", { name: "Additional credits" }).getByRole("listitem"),
  ).toHaveText(["Co-author: Riya (Co)", "Reviewer: Arun Dev"]);
  await expect(cbCredits.getByRole("link", { name: "Riya (Co)" })).toHaveAttribute(
    "href",
    "https://github.com/RIYA-SEN",
  );
});
