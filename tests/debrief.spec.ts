import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Lab } from "../src/content";
import type { Progress } from "../src/session";
import { labs as expectedLabs } from "./expected-labs";

const cart = "/#/lab/vanishing-cart/";
const cartManifest: Pick<Lab, "debrief" | "revision"> = JSON.parse(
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
    ["receipt-coupon-selection", "total", "501"],
    ["search-count-duplicate", "results.length", "1"],
    ["search-query-reset", "query", "pine"],
    ["cart-spill", "cart.pencil", "19"],
    ["mixed-cart-clear", "cart.pencil", "0"],
    ["reload-swap", "cart.notebook", "2"],
    ["zero-line-reload", "cart.notebook", "2"],
    ["search-empty-pending", "pending.length", "0"],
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
    await page.evaluate(({ key, saved }) => localStorage.setItem(key, saved), {
      key: `breaklab:v1:${id}:${manifest.revision}`,
      saved: JSON.stringify(progress),
    });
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
  expect(download.suggestedFilename()).toBe(
    `vanishing-cart-r${cartManifest.revision}-case.json`,
  );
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

test("the export preview names the downloaded actions and the checked step", async ({
  page,
}) => {
  // The Tester numbers the search requests, so the file holds generated IDs.
  await page.goto(search + "tester");
  for (const label of [
    "Search ca",
    "Search cat",
    "Deliver cat #2",
    "Deliver ca #1",
    "Search ca",
  ]) {
    await page.getByLabel("Next step").selectOption({ label });
    await button(page, "Add step").click();
  }
  await page
    .getByRole("combobox", { name: /^Event/ })
    .selectOption({ label: "After step 4" });
  await page.getByLabel("Expected value").fill("cat #2");
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();
  await expect(page.getByText("Saved on this device")).toBeVisible();

  // Finish the other roles, and optionally move the chosen step.
  async function openDebrief(event?: number | null) {
    await page.goto("/#/");
    await page.evaluate((event) => {
      const key = Object.keys(localStorage).find((name) =>
        name.startsWith("breaklab:v1:stale-search:"),
      )!;
      const progress = JSON.parse(localStorage.getItem(key)!);
      progress.earned.detective = progress.earned.developer = true;
      for (const review of Object.values<{ passed: boolean }>(progress.reviews))
        review.passed = true;
      if (event === null) delete progress.accepted.event;
      else if (event !== undefined) progress.accepted.event = event;
      localStorage.setItem(key, JSON.stringify(progress));
    }, event);
    await page.goto(search + "debrief");
    await page.reload();
  }
  await openDebrief();

  const preview = page.locator("details").filter({
    hasText: "Preview the file’s actions",
  });
  const summary = preview.locator("summary");
  const list = preview.getByRole("list", {
    name: "Actions in the exported file",
  });
  const note = preview.getByText(/^Your test checks after/);
  await expect(list).toBeHidden();
  await summary.press("Enter");
  await expect(list).toBeVisible();

  const downloading = page.waitForEvent("download");
  await button(page, "Export test case").click();
  const data = JSON.parse(
    readFileSync(await (await downloading).path(), "utf8"),
  );
  expect(Object.keys(data)).toEqual(["id", "actions", "expected"]);
  expect(data.actions).toEqual([
    { type: "search", query: "ca", id: 1 },
    { type: "search", query: "cat", id: 2 },
    { type: "deliver", id: 2 },
    { type: "deliver", id: 1 },
    { type: "search", query: "ca", id: 3 },
  ]);
  const queries = new Map<number, string>();
  const labels = data.actions.map(
    (a: { type: string; id: number; query?: string }, i: number) => {
      if (a.type === "deliver")
        return `${i + 1}. Deliver ${queries.get(a.id)} #${a.id}`;
      queries.set(a.id, a.query!);
      return `${i + 1}. Search ${a.query}`;
    },
  );
  await expect(list.getByRole("listitem")).toHaveText(labels);
  await expect(note).toHaveText(
    "Your test checks after step 4: Deliver ca #1. The file does not record this choice or your expected value.",
  );
  // No code or snapshots, and nothing new is announced.
  await expect(preview.locator("pre, code, [aria-live]")).toHaveCount(0);
  await expect(preview.getByRole("status")).toHaveCount(0);

  await page.setViewportSize({ width: 360, height: 800 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  // A step past the trace is read as the last one, as in the Tester.
  await openDebrief(9);
  await summary.click();
  await expect(note).toContainText("checks after step 5: Search ca.");
  await openDebrief(null);
  await summary.click();
  await expect(note).toContainText(
    "checks after the last step, 5: Search ca.",
  );
});

test("leaving the Debrief during export cancels it without a download or stale error", async ({
  page,
}) => {
  await openCompletedCartDebrief(page);
  const exportWorker = await page.evaluateHandle(() => {
    const state = { terminated: false };
    const terminate = Worker.prototype.terminate;
    Worker.prototype.terminate = function () {
      terminate.call(this);
      state.terminated = true;
    };
    return state;
  });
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
      await route.abort().catch(() => {});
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
    // The held request cannot finish until leaving Debrief stops the worker.
    await expect.poll(() => exportWorker.evaluate((worker) => worker.terminated)).toBe(true);
  } finally {
    release();
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(downloads).toBe(0);

  await page.goto(cart + "debrief");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const exportButton = button(page, "Export test case");
  await expect(exportButton).toBeEnabled();
  const downloading = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(
    `vanishing-cart-r${cartManifest.revision}-case.json`,
  );
  expect(downloads).toBe(1);
});

// Printing concerns the saved Debrief, not the QuickJS grading deadline.
async function openCompletedCartDebrief(page: Page) {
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
  const progress: Progress = {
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
  await page.goto("/#/");
  await page.evaluate(({ key, saved }) => localStorage.setItem(key, saved), {
    key: `breaklab:v1:${progress.id}:${progress.revision}`,
    saved: JSON.stringify(progress),
  });
  await page.goto(cart + "debrief");
}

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

test("home points to completed Debrief and Contribute when all labs are complete", async ({
  page,
}) => {
  const entries = Object.keys(expectedLabs).map((id) => {
    const manifest: Pick<Lab, "id" | "revision"> = JSON.parse(
      readFileSync(`labs/${id}/manifest.json`, "utf8"),
    );
    const candidates: Array<{ id: string; approve: boolean; reason: string }> =
      JSON.parse(readFileSync(`labs/${id}/candidates.json`, "utf8"));
    const view: Pick<Lab["view"], "fields"> = JSON.parse(
      readFileSync(`labs/${id}/view.json`, "utf8"),
    );
    const fixtures: Array<{ actions: Progress["test"]["actions"] }> =
      JSON.parse(readFileSync(`labs/${id}/fixtures.json`, "utf8"));
    const field = view.fields[0];
    const value =
      field.format === "first" || field.format === "text" ? "ok" : "0";
    const key = `breaklab:v1:${manifest.id}:${manifest.revision}`;
    const reviews = Object.fromEntries(
      candidates.map((c) => [
        c.id,
        { approve: c.approve, reason: c.reason, passed: true },
      ]),
    );
    const accepted = {
      actions: fixtures[0].actions.slice(0, 1),
      field: field.path,
      value,
    };
    const progress: Progress = {
      id: manifest.id,
      revision: manifest.revision,
      lastRole: "reviewer",
      visited: id === "vanishing-cart" ? 2000 : 1000,
      source: "",
      traces: { detective: [], tester: [], developer: [], reviewer: [] },
      hints: { detective: 0, tester: 0, developer: 0, reviewer: 0 },
      earned: { detective: true, tester: true, developer: true, reviewer: true },
      event: 0,
      cause: "",
      test: accepted,
      accepted,
      candidate: candidates[0].id,
      reviews,
    };
    return { key, raw: JSON.stringify(progress) };
  });

  await page.goto("/#/");
  await page.evaluate((items) => {
    for (const item of items) localStorage.setItem(item.key, item.raw);
  }, entries);
  await page.reload();

  const nextSteps = page.getByRole("navigation", { name: "Next steps" });
  await expect(nextSteps).toBeVisible();
  await expect(
    nextSteps.getByRole("link", { name: "Review Vanishing cart debrief" }),
  ).toHaveAttribute("href", "#/lab/vanishing-cart/debrief");
  await expect(
    nextSteps.getByRole("link", { name: "Contribute a lab" }),
  ).toHaveAttribute("href", "#/contribute");
});
