import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Lab } from "../src/content";
import type { Progress } from "../src/session";

const cart = "/#/lab/vanishing-cart/";
const cartManifest: Pick<Lab, "debrief"> = JSON.parse(
  readFileSync("labs/vanishing-cart/manifest.json", "utf8"),
);
const reference = readFileSync("labs/vanishing-cart/reference.js", "utf8");
const coupon = "/#/lab/coupon-boundary/";
const couponReference = readFileSync(
  "labs/coupon-boundary/reference.js",
  "utf8",
);
const search = "/#/lab/stale-search/";
const searchReference = readFileSync("labs/stale-search/reference.js", "utf8");

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function runEvidence(page: Page, action = "Run evidence") {
  const summaries = page.locator("details summary"),
    retry = button(page, "Retry");
  for (let attempt = 0; attempt < 3; attempt++) {
    await button(page, attempt === 0 ? action : "Retry").click();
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
  throw new Error(action + " did not complete after retries.");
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

async function diagnoseCoupon(page: Page) {
  await page.goto(coupon + "detective");
  await button(page, "₹500").click();
  await button(page, "SAVE10").click();
  await button(page, "Apply").click();
  await page.getByLabel("First unexpected event").selectOption("3");
  await page.getByLabel("Likely cause").selectOption("threshold");
  await passRole(page, "Check diagnosis", "Tester");
}

async function completeCoupon(page: Page) {
  await diagnoseCoupon(page);
  await page.getByRole("link", { name: "Continue to Tester" }).click();

  for (const step of ["₹500", "SAVE10", "Apply"]) {
    await page.getByLabel("Next step").selectOption({ label: step });
    await button(page, "Add step").click();
  }
  await page.getByLabel("Expected value").fill("50");
  await passRole(page, "Check test", "Developer");
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  await button(page, "Plain text").click();
  await page.getByLabel("JavaScript draft").fill(couponReference);
  await passRole(page, "Run checks", "Reviewer");
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();

  for (const [patch, verdict, reason] of [
    ["lower", "reject", "early"],
    ["strict", "approve", "integer"],
  ]) {
    await page.getByRole("combobox", { name: "Patch" }).selectOption(patch);
    await page.getByLabel("Verdict").selectOption(verdict);
    await page.getByRole("combobox", { name: "Reason" }).selectOption(reason);
    await runEvidence(page);
    await button(page, "Submit review").click();
  }
}

async function completeSearch(page: Page) {
  await page.goto(search + "detective");
  await button(page, "Search ca").click();
  await button(page, "Search cat").click();
  await button(page, "Deliver cat #2").click();
  await button(page, "Deliver ca #1").click();
  await page.getByLabel("First unexpected event").selectOption("4");
  await page.getByLabel("Likely cause").selectOption("stale");
  await passRole(page, "Check diagnosis", "Tester");
  await page.getByRole("link", { name: "Continue to Tester" }).click();

  await page.getByLabel("Next step").selectOption({ label: "Search ca" });
  await button(page, "Add step").click();
  await page.getByLabel("Next step").selectOption({ label: "Clear" });
  await button(page, "Add step").click();
  await page.getByLabel("Next step").selectOption({
    label: "Deliver ca #1",
  });
  await button(page, "Add step").click();
  await page.getByLabel("Expected value").fill("");
  await passRole(page, "Check test", "Developer");
  await page.getByRole("link", { name: "Continue to Developer" }).click();

  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(searchReference);
  await page.keyboard.press("Escape");
  await button(page, "Try draft").click();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await passRole(page, "Run checks", "Reviewer");
  await page.getByRole("link", { name: "Continue to Reviewer" }).click();

  await page.getByLabel("Verdict").selectOption("reject");
  await page.getByRole("combobox", { name: "Reason" }).selectOption("repeat");
  await runEvidence(page);
  await button(page, "Submit review").click();
  await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();
}

async function expectAcceptedCart(page: Page) {
  const steps = page.getByRole("list", {
    name: "Accepted regression test steps",
  });
  await expect(steps.getByRole("listitem")).toHaveText([
    "1. Add notebook",
    "2. Add notebook",
    "3. Reload shop",
  ]);
  await expect(
    page.getByText("Selected field: Notebook quantity"),
  ).toBeVisible();
  await expect(page.getByText("Expected value: 2")).toBeVisible();
}

async function expectCartDebrief(page: Page) {
  const debrief = page.getByRole("article");
  await expect(
    debrief.getByRole("heading", { name: "Vanishing cart · Debrief" }),
  ).toBeVisible();
  await expect(
    debrief.getByText(cartManifest.debrief, { exact: true }),
  ).toBeVisible();
  await expectAcceptedCart(page);
  return debrief;
}

test("completed cart hands off to the first unfinished role in the next lab", async ({
  page,
}) => {
  await diagnoseCoupon(page);
  await completeCart(page);
  const debrief = await expectCartDebrief(page);
  const next = debrief.getByRole("link", {
    name: "Next lab · Coupon boundary",
  });
  await expect(next).toHaveAttribute("href", "#/lab/coupon-boundary/tester");
  await expect(next).toHaveAccessibleDescription("Opens Tester");
  await expect(debrief.getByRole("link", { name: "Contribute" })).toHaveCount(
    0,
  );
  await next.click();
  await expect(page).toHaveURL(coupon + "tester");
  await expect(
    page.getByRole("heading", { name: "Write a regression test" }),
  ).toBeVisible();
  await expect(page.getByText("1 of 4 roles complete")).toBeVisible();
});

test("completed cart describes Detective for an untouched next lab", async ({
  page,
}) => {
  await completeCart(page);
  const debrief = await expectCartDebrief(page);
  const next = debrief.getByRole("link", {
    name: "Next lab · Coupon boundary",
  });
  await expect(next).toHaveAttribute("href", "#/lab/coupon-boundary/detective");
  await expect(next).toHaveAccessibleDescription("Opens Detective");
});

// Use each lab's own regression fixture and reviewed candidates for the remaining labs.
async function completeOtherLabs(page: Page) {
  await page.goto("/#/");
  const cases = [
    ["cart-capacity", "cart.notebook", "20"],
    ["coupon-boundary", "discount", "50"],
    ["coupon-toggle-clear", "discount", "50"],
    ["discount-precision", "discount", "50.1"],
    ["invalid-coupon", "discount", "0"],
    ["stale-results-on-search", "results", ""],
    ["stale-search", "results", "cat #2"],
    ["mixed-cart", "cart.pencil", "1"],
    ["pencil-removal", "cart.pencil", "0"],
    ["remove-cart", "cart.notebook", "0"],
    ["remove-underflow", "cart.notebook", "0"],
    ["replace-cart-item", "cart.notebook", "1"],
    ["premature-search-result", "results", ""],
    ["receipt-reset-basket", "discount", "5010"],
    ["search-count-duplicate", "results.length", "1"],
    ["search-query-reset", "query", "pine"],
    ["cart-spill", "cart.pencil", "19"],
    ["mixed-cart-clear", "cart.pencil", "0"],
    ["reload-swap", "cart.notebook", "2"],
  ];
  for (const [id, field, value] of cases) {
    const read = (name: string) => readFileSync(`labs/${id}/${name}`, "utf8");
    const manifest: Pick<Lab, "revision" | "example" | "cause"> = JSON.parse(
      read("manifest.json"),
    );
    const fixtures: Lab["fixtures"] = JSON.parse(read("fixtures.json"));
    const candidates: Lab["candidates"] = JSON.parse(read("candidates.json"));
    const { actions } = fixtures.find(
      (fixture) => fixture.id === manifest.example,
    )!;
    const accepted = { actions, field, value };
    const progress: Progress = {
      id,
      revision: manifest.revision,
      lastRole: "reviewer",
      visited: 1,
      source: read("reference.js"),
      traces: { detective: actions, tester: [], developer: [], reviewer: [] },
      hints: { detective: 0, tester: 0, developer: 0, reviewer: 0 },
      cause: manifest.cause,
      event: actions.length,
      test: accepted,
      accepted,
      candidate: candidates[0].id,
      earned: {
        detective: true,
        tester: true,
        developer: true,
        reviewer: true,
      },
      reviews: Object.fromEntries(
        candidates.map(({ id, approve, reason }) => [
          id,
          { approve, reason, passed: true },
        ]),
      ),
    };
    await page.evaluate(
      ({ key, saved }) => localStorage.setItem(key, saved),
      {
        key: `breaklab:v1:${id}:${manifest.revision}`,
        saved: JSON.stringify(progress),
      },
    );
  }
}

test("completed library offers Contribute from the cart Debrief", async ({
  page,
}) => {
  await completeOtherLabs(page);
  await completeCart(page);
  const debrief = await expectCartDebrief(page);
  await expect(debrief.getByRole("link", { name: /Next lab/ })).toHaveCount(0);
  const contribute = debrief.getByRole("link", {
    name: "Contribute",
    exact: true,
  });
  await expect(contribute).toHaveAttribute("href", "#/contribute");
  await contribute.click();
  await expect(page).toHaveURL("/#/contribute");
  await expect(
    page.getByRole("heading", { name: "Contribute a lab" }),
  ).toBeVisible();
});

test("completed debrief keeps the accepted cart case across reload and later drafts", async ({
  page,
}) => {
  await completeCart(page);
  await expectAcceptedCart(page);

  await page.goto(cart + "tester");
  await page
    .getByLabel("Insert position")
    .selectOption({ label: "Before step 2" });
  await page.getByLabel("Next step").selectOption({ label: "Add pencil" });
  await button(page, "Add step").click();
  await expect(page.locator("#Task ol li span").nth(1)).toHaveText(
    "2. Add pencil",
  );
  await page.goto(cart + "debrief");
  await expectAcceptedCart(page);

  await page.goto(cart + "tester");
  await button(page, "Clear steps").press("Enter");
  await expect(page.getByLabel("Next step")).toBeFocused();
  await page.goto(cart + "debrief");
  await expectAcceptedCart(page);
  await page.goto(cart + "tester");
  await button(page, "Use replay").click();
  await page.getByLabel("Expected value").fill("0");
  await page.goto(cart + "debrief");
  await expect(page.getByText("Expected value: 2")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Expected value: 2")).toBeVisible();

  await page.getByRole("link", { name: /Tester completed/ }).click();
  await expect(page).toHaveURL(/tester$/);
  await expect(page.getByLabel("Expected value")).toHaveValue("0");
  await page.getByLabel("Expected value").fill("2");
  await page.getByLabel("Next step").selectOption({ label: "Add pencil" });
  await button(page, "Add step").click();
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();
  await page.goto(cart + "debrief");
  await expect(
    page.getByRole("link", { name: "Resume Developer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Accepted regression test steps" }),
  ).toHaveCount(0);
});

test("empty search results and accepted no-result cases are explicit", async ({
  page,
}) => {
  await page.goto(search + "tester");
  await expect(page.getByText("No results", { exact: true })).toBeVisible();

  await page.goto(cart + "developer");
  await expect(page.getByText("0", { exact: true })).toHaveCount(2);

  await page.goto("/#/lab/coupon-boundary/tester");
  const checkout = page
    .getByText("Checkout", { exact: true })
    .locator("xpath=..");
  await expect(checkout.getByText("₹499", { exact: true })).toHaveCount(2);
  await expect(checkout.getByText("₹0", { exact: true })).toBeVisible();

  await completeSearch(page);
  const steps = page.getByRole("list", {
    name: "Accepted regression test steps",
  });
  await expect(steps.getByRole("listitem")).toHaveText([
    "1. Search ca",
    "2. Clear",
    "3. Deliver ca #1",
  ]);
  await expect(page.getByText("Selected field: First result")).toBeVisible();
  await expect(page.getByText("Expected value: No results")).toBeVisible();
});

test("completed coupon debrief displays the accepted rupee expectation", async ({
  page,
}) => {
  await completeCoupon(page);
  await expect(page.getByRole("heading", { name: /debrief/i })).toBeVisible();

  const steps = page.getByRole("list", {
    name: "Accepted regression test steps",
  });
  await expect(steps.getByRole("listitem")).toHaveText([
    "1. ₹500",
    "2. SAVE10",
    "3. Apply",
  ]);
  await expect(page.getByText("Selected field: Discount")).toBeVisible();
  await expect(page.getByText("Expected value: ₹50")).toBeVisible();
});

test("returning preserves progress until restarting clears only Detective credit", async ({
  page,
}) => {
  await completeCart(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.getByText(/Choose Restart simulation/)).toBeVisible();
  await page.getByRole("link", { name: "Return to Detective" }).press("Enter");
  await expect(page).toHaveURL(/vanishing-cart\/detective$/);
  await expect(page.getByText("Evidence · 3 events")).toBeVisible();
  await expect(page.getByLabel("First unexpected event")).toHaveValue("3");
  await expect(page.getByRole("link", { name: /completed/ })).toHaveCount(4);
  const debrief = page.getByRole("link", { name: "View debrief" });
  await expect(debrief).toBeVisible();
  await button(page, "Restart simulation").press("Enter");
  await expect(page.getByText("Evidence · 0 events")).toBeVisible();
  await expect(page.getByText(/3 of 4 roles/)).toBeVisible();
  await expect(debrief).toBeHidden();
  await expect(page.getByRole("link", { name: /completed/ })).toHaveText([
    "Tester completed",
    "Developer completed",
    "Reviewer completed",
  ]);
  await page.goto(cart + "debrief");
  await expect(
    page.getByRole("link", { name: "Resume Detective" }),
  ).toBeVisible();
});

test("the accepted test can be exported, and a failed replay says so", async ({
  page,
}) => {
  await completeCart(page);
  const exportButton = button(page, "Export test case");
  const stored = () => page.evaluate(() => JSON.stringify(localStorage));
  const before = await stored();

  const downloading = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("vanishing-cart-case.json");
  const data = JSON.parse(readFileSync(await download.path(), "utf8"));
  expect(Object.keys(data)).toEqual(["id", "actions", "expected"]);
  expect(data.expected).toHaveLength(data.actions.length);

  // Without its worker the reference cannot run.
  await page.route(/worker/i, (route) => route.abort());
  let downloads = 0;
  page.on("download", () => downloads++);
  await exportButton.click();
  await expect(page.getByRole("alert")).toContainText("nothing was downloaded");
  await expect(exportButton).toBeEnabled();
  expect(downloads).toBe(0);
  expect(await stored()).toBe(before);
});

test("leaving the Debrief during export cancels it without a download or stale error", async ({
  page,
}) => {
  await openCompletedCartDebrief(page);
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let intercepted = false;
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.route("**/assets/worker-*.js", async (route) => {
    if (!intercepted) {
      intercepted = true;
      await gate;
      await route.continue().catch(() => {});
      return;
    }
    await route.continue();
  });

  try {
    await button(page, "Export test case").click();
    await expect(button(page, "Exporting…")).toBeDisabled();
    await expect.poll(() => intercepted).toBe(true);

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Labs", exact: true })
      .click();
    await expect(page.getByRole("searchbox")).toBeVisible();
  } finally {
    release();
  }
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(downloads).toBe(0);

  await page.goto(cart + "debrief");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const exportButton = button(page, "Export test case");
  await expect(exportButton).toBeEnabled();
  const downloading = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("vanishing-cart-case.json");
  expect(downloads).toBe(1);
});

function completedCart(): Progress {
  const manifest: Pick<Lab, "revision" | "example" | "cause"> = JSON.parse(
    readFileSync("labs/vanishing-cart/manifest.json", "utf8"),
  );
  const fixtures: Lab["fixtures"] = JSON.parse(
    readFileSync("labs/vanishing-cart/fixtures.json", "utf8"),
  );
  const candidates: Lab["candidates"] = JSON.parse(
    readFileSync("labs/vanishing-cart/candidates.json", "utf8"),
  );
  const { actions } = fixtures.find(
    (fixture) => fixture.id === manifest.example,
  )!;
  const accepted = { actions, field: "cart.notebook", value: "2" };
  return {
    id: "vanishing-cart",
    revision: manifest.revision,
    lastRole: "reviewer",
    visited: 1,
    source: reference,
    traces: { detective: actions, tester: [], developer: [], reviewer: [] },
    hints: { detective: 0, tester: 0, developer: 0, reviewer: 0 },
    cause: manifest.cause,
    event: actions.length,
    test: accepted,
    accepted,
    candidate: candidates[0].id,
    earned: { detective: true, tester: true, developer: true, reviewer: true },
    reviews: Object.fromEntries(
      candidates.map(({ id, approve, reason }) => [
        id,
        { approve, reason, passed: true },
      ]),
    ),
  };
}

async function seedCart(page: Page, progress: Progress) {
  await page.goto("/#/");
  await page.evaluate(({ key, saved }) => localStorage.setItem(key, saved), {
    key: `breaklab:v1:${progress.id}:${progress.revision}`,
    saved: JSON.stringify(progress),
  });
}

// Printing concerns the saved Debrief, not the QuickJS grading deadline.
async function openCompletedCartDebrief(page: Page) {
  await seedCart(page, completedCart());
  await page.goto(cart + "debrief");
}

test("an accepted test saved without an event still uses its final snapshot", async ({
  page,
}) => {
  const add = { type: "add", sku: "notebook" };
  // The notebook count is 1, 2, 2 and then 3, so only the final event matches.
  // Records from before intermediate-event assertions have no event key.
  const accepted = {
    actions: [add, add, { type: "reload" }, add],
    field: "cart.notebook",
    value: "3",
  };
  await seedCart(page, { ...completedCart(), test: accepted, accepted });

  await page.goto(cart + "tester");
  await expect(
    page.getByText("Checked after the last step, 4: Add notebook"),
  ).toBeVisible();
  // The original shows 1 here. Any earlier step would reject the value 3.
  await expect(async () => {
    await button(page, "Check test").click();
    await expect(
      page.getByText("Original 1, reference 3. Regression caught."),
    ).toBeVisible({ timeout: 4000 });
  }).toPass({ timeout: 15000 });

  await page.goto(cart + "developer");
  await runEvidence(page, "Run checks");
  await expect(page.getByText("Every check passed.")).toBeVisible();
  const result = page
    .locator("details")
    .filter({ hasText: "Your regression test" });
  await expect(result.locator("summary")).toHaveText(
    "Pass · Your regression test · Step 4",
  );
  await result.locator("summary").click();
  const final = JSON.stringify(
    {
      cart: { notebook: 3, pencil: 0 },
      saved: { notebook: 3, pencil: 0 },
    },
    null,
    2,
  );
  await expect(result.locator("pre")).toHaveText(
    `Actual\n${final}\nExpected\n${final}`,
  );

  await page.goto(cart + "debrief");
  const expectFinal = async () => {
    await expect(page.getByText("4 of 4 roles complete")).toBeVisible();
    await expect(
      page
        .getByRole("list", { name: "Accepted regression test steps" })
        .getByRole("listitem"),
    ).toHaveText([
      "1. Add notebook",
      "2. Add notebook",
      "3. Reload shop",
      "4. Add notebook",
    ]);
    await expect(page.getByText("Expected value: 3")).toBeVisible();
  };
  await expectFinal();
  await page.reload();
  await expectFinal();
});

test("a completed Debrief removes its bookmark without changing evidence", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCompletedCartDebrief(page);
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  const filter = library.getByRole("button", {
    name: "Bookmarks",
    exact: true,
  });
  const bookmark = (title: string) =>
    library.getByRole("button", { name: "Bookmark: " + title, exact: true });
  await bookmark("Vanishing cart").click();
  await bookmark("Coupon boundary").click();
  await filter.click();
  await expect(library.getByRole("article")).toHaveCount(2);
  await library
    .getByRole("link", { name: "Debrief: Vanishing cart", exact: true })
    .click();

  const debrief = await expectCartDebrief(page);
  const toggle = debrief.getByRole("button", {
    name: "Bookmark: Vanishing cart",
    exact: true,
  });
  const credits = debrief.getByRole("region", { name: "Credits" });
  const progress = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith("breaklab:v1:"))
        .sort()
        .map((key) => [key, localStorage.getItem(key)]),
    );
  const before = await progress();
  const creditText = await credits.innerText();
  await expect(debrief.getByText("4 of 4 roles complete")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toBeFocused();

  // A bookmark is independent of accepted evidence, credits and completion.
  await expectCartDebrief(page);
  await expect(credits).toHaveText(creditText);
  await expect(debrief.getByText("4 of 4 roles complete")).toBeVisible();
  expect(await progress()).toEqual(before);
  await expect(
    debrief
      .getByRole("navigation", { name: "Vanishing cart roles" })
      .getByRole("link", { name: /completed/ }),
  ).toHaveCount(4);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expectCartDebrief(page);
  await expect(credits).toHaveText(creditText);
  expect(await progress()).toEqual(before);
  // Screen-only controls stay out of the printable lesson.
  await page.emulateMedia({ media: "print" });
  await expect(toggle).toBeHidden();
  await expectCartDebrief(page);
  await expect(credits).toHaveText(creditText);
  await page.emulateMedia({ media: "screen" });
  await expect(toggle).toBeVisible();

  // The same toggle can restore the bookmark; only the chosen lab changes.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.goBack();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(library.getByRole("article")).toHaveCount(1);
  await expect(bookmark("Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(bookmark("Vanishing cart")).toHaveCount(0);
  await page.reload();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(library.getByRole("article")).toHaveCount(1);
  expect(
    await page.evaluate(() => localStorage.getItem("breaklab:bookmarks")),
  ).toBe(JSON.stringify(["coupon-boundary"]));
  expect(await progress()).toEqual(before);
});

test("completed Debrief prints the lesson, not the interactive controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCompletedCartDebrief(page);
  const debrief = await expectCartDebrief(page);
  const mainNav = page.getByRole("navigation", { name: "Main" });
  const roleNav = page.getByRole("navigation", {
    name: "Vanishing cart roles",
  });
  const nextLab = debrief.getByRole("link", { name: /Next lab/ });
  const credits = debrief.getByRole("region", { name: "Credits" });
  const exportButton = button(page, "Export test case");
  const exportHelp = debrief.getByText(/The file has the actions/);
  const restartHelp = debrief.getByText(/Choose Restart simulation/);
  const removed = debrief.getByText("Removed", { exact: true });
  const added = debrief.getByText("Added", { exact: true });

  // Screen interactions and keyboard navigation remain available at narrow widths.
  await expect(mainNav).toBeVisible();
  await expect(roleNav).toBeVisible();
  await expect(nextLab).toBeVisible();
  await debrief
    .getByRole("heading", { name: "Vanishing cart · Debrief" })
    .focus();
  await page.keyboard.press("Tab");
  await expect(exportButton).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(exportHelp).toBeVisible();
  await expect(restartHelp).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expectCartDebrief(page);
  await expect(
    debrief.getByRole("heading", { name: "Patch review" }),
  ).toBeVisible();
  await expect(removed).toBeVisible();
  await expect(added).toBeVisible();
  await expect(credits.getByRole("link", { name: "d1vyom" })).toBeVisible();
  await expect(mainNav).toBeHidden();
  await expect(roleNav).toBeHidden();
  await expect(nextLab).toBeHidden();
  await expect(
    debrief.getByRole("link", { name: "Return to Detective" }),
  ).toBeHidden();
  await expect(exportButton).toBeHidden();
  await expect(exportHelp).toBeHidden();
  await expect(restartHelp).toBeHidden();
  await expect(page.getByRole("contentinfo")).toBeHidden();
  for (const block of await debrief.locator("pre").all()) {
    await expect(block).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(block).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(block).toHaveCSS("overflow", "visible");
    await expect(block).toHaveCSS("white-space", "pre-wrap");
  }

  await page.emulateMedia({ media: "screen" });
  await expect(mainNav).toBeVisible();
  await expect(roleNav).toBeVisible();
  await expect(exportButton).toBeVisible();
  await expect(nextLab).toBeVisible();
});

test("printing an incomplete Debrief does not reveal the solution", async ({
  page,
}) => {
  await openCompletedCartDebrief(page);
  await page.goto(cart + "detective");
  await button(page, "Restart simulation").press("Enter");
  await page.goto(cart + "debrief");
  const debrief = page.getByRole("article");
  const resume = debrief.getByRole("link", { name: "Resume Detective" });
  await expect(resume).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(
    debrief.getByRole("heading", { name: "Vanishing cart · Debrief" }),
  ).toBeVisible();
  await expect(debrief.getByText("3 of 4 roles complete")).toBeVisible();
  await expect(debrief.getByRole("region", { name: "Credits" })).toBeVisible();
  await expect(
    debrief.getByText(cartManifest.debrief, { exact: true }),
  ).toHaveCount(0);
  await expect(
    debrief.getByRole("list", { name: "Accepted regression test steps" }),
  ).toHaveCount(0);
  await expect(
    debrief.getByRole("heading", { name: "Patch review" }),
  ).toHaveCount(0);
  await expect(debrief.locator("pre")).toHaveCount(0);
  await expect(resume).toBeHidden();

  // Leaving Debrief must not carry the printable style to another page.
  await page.goto("/#/contribute");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});
