import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Lab } from "../src/content";
import type { Progress } from "../src/session";
import { labCount } from "./expected-labs";

test("lab card headings follow the Home and directory heading levels", async ({
  page,
}) => {
  const library = page.getByRole("region", { name: "Lab library" });

  await page.goto("/");
  await expect(
    library.getByRole("heading", { name: "Choose your next lab.", level: 2 }),
  ).toBeVisible();
  await expect(
    library.getByRole("heading", { name: "Vanishing cart", level: 3 }),
  ).toBeVisible();

  await page.goto("/#/labs");
  await expect(
    library.getByRole("heading", { name: "Debugging labs", level: 1 }),
  ).toBeVisible();
  await expect(
    library.getByRole("heading", { name: "Vanishing cart", level: 2 }),
  ).toBeVisible();
});

test("a fresh catalog shows no completed or in-progress labs", async ({
  page,
}) => {
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  const summary = library.getByRole("region", { name: "Catalog progress" });
  await expect(summary).toContainText("All labs");
  await expect(summary.getByText("0 completed", { exact: true })).toBeVisible();
  await expect(
    summary.getByText("0 in progress", { exact: true }),
  ).toBeVisible();
  await expect(
    library.getByRole("status").filter({ hasText: "labs match your filters" }),
  ).toHaveText(`${labCount} labs match your filters.`);
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Catalog progress" }),
  ).toHaveCount(0);
});

type SeededLab = readonly [id: string, state: "visited" | "partial" | "complete"];

async function seedCompletion(
  page: Page,
  seeded: readonly SeededLab[] = [
    ["vanishing-cart", "visited"],
    ["cart-capacity", "partial"],
    ["coupon-boundary", "complete"],
  ],
) {
  await page.goto("/#/contribute");
  for (const [id, state] of seeded) {
    const read = (name: string) => readFileSync(`labs/${id}/${name}`, "utf8");
    const manifest: Lab = JSON.parse(read("manifest.json"));
    const candidates: Lab["candidates"] = JSON.parse(read("candidates.json"));
    const complete = state === "complete";
    const accepted = complete
      ? {
          actions: [{ type: "subtotal", value: 50000 }],
          field: "discount",
          value: "50",
        }
      : null;
    const progress: Progress = {
      id,
      revision: manifest.revision,
      lastRole: "detective",
      visited: 1,
      source: read("original.js"),
      traces: { detective: [], tester: [], developer: [], reviewer: [] },
      hints: { detective: 0, tester: 0, developer: 0, reviewer: 0 },
      earned: {
        detective: state !== "visited",
        tester: complete,
        developer: complete,
        reviewer: complete,
      },
      event: 0,
      cause: "",
      test: {
        actions: [],
        field: complete ? "discount" : "cart.notebook",
        value: "",
      },
      accepted,
      candidate: candidates[0].id,
      reviews: Object.fromEntries(
        candidates.map((c) => [
          c.id,
          { approve: null, reason: "", passed: complete },
        ]),
      ),
    };
    await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), {
      key: `breaklab:v1:${id}:${manifest.revision}`,
      raw: JSON.stringify(progress),
    });
  }
  await page.goto("/#/labs");
}

for (const width of [1280, 390]) {
  test(`a progress refresh only moves focus when the card disappears at ${width}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await seedCompletion(page);
    const other = await context.newPage();
    await other.goto("/#/contribute");
    const saveProgress = (complete: boolean) =>
      other.evaluate((complete) => {
        const key = Object.keys(localStorage).find((k) =>
          k.startsWith("breaklab:v1:cart-capacity:"),
        )!;
        const progress: Progress = JSON.parse(localStorage.getItem(key)!);
        progress.accepted = {
          actions: [
            { type: "add", sku: "notebook" },
            { type: "add", sku: "notebook" },
          ],
          field: "cart.notebook",
          value: "20",
        };
        for (const review of Object.values(progress.reviews))
          review.passed = true;
        progress.earned.developer = complete;
        localStorage.setItem(key, JSON.stringify(progress));
      }, complete);

    await page
      .getByRole("combobox", { name: "Completion" })
      .selectOption("In progress");
    await expect(titles(page)).toHaveText(["Cart at capacity"]);
    const role = page
      .getByRole("navigation", { name: "Cart at capacity roles" })
      .getByRole("link", { name: "Developer" });
    await role.focus();
    await expect(role).toBeFocused();

    await saveProgress(false);
    await expect(page.getByRole("article")).toContainText(
      "3 of 4 roles complete",
    );
    await expect(role).toBeFocused();

    await saveProgress(true);
    await expect(titles(page)).toHaveCount(0);
    await expect(page.getByRole("searchbox")).toBeFocused();
  });

  test(`completion filters combine, reset and restore at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await seedCompletion(page);
    const stored = await page.evaluate(() => JSON.stringify(localStorage));
    const filter = page.getByRole("combobox", { name: "Completion" });
    const library = page.getByRole("region", { name: "Lab library" });
    const summary = library.getByRole("region", { name: "Catalog progress" });
    const expectCatalogProgress = async () => {
      await expect(summary).toContainText("All labs");
      await expect(
        summary.getByText("1 completed", { exact: true }),
      ).toBeVisible();
      await expect(
        summary.getByText("1 in progress", { exact: true }),
      ).toBeVisible();
    };
    await expectCatalogProgress();
    await expect(filter).toHaveValue("All");
    await filter.selectOption("Not started");
    await expect(titles(page)).toHaveCount(labCount - 2);
    await expect(
      page.getByRole("heading", { name: "Vanishing cart", exact: true }),
    ).toBeVisible();
    await filter.selectOption("Completed");
    await expect(titles(page)).toHaveText(["Coupon boundary"]);
    await expectCatalogProgress();
    await filter.selectOption("In progress");
    await expect(titles(page)).toHaveText(["Cart at capacity"]);
    await page
      .getByRole("button", { name: "Intermediate", exact: true })
      .click();
    await page.getByRole("searchbox").fill("cart");
    await expect(titles(page)).toHaveText(["Cart at capacity"]);
    await expect
      .poll(() => page.evaluate(() => history.state?.completion))
      .toBe("In progress");
    await page.reload();
    await expect(filter).toHaveValue("In progress");
    await expectFilters(page, "cart", "Intermediate");
    await expect(titles(page)).toHaveText(["Cart at capacity"]);
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(
      stored,
    );
    await openCartCapacity(page);
    await page.goBack();
    await expect(filter).toHaveValue("In progress");
    await expectFilters(page, "cart", "Intermediate");
    await filter.selectOption("Completed");
    await expect(titles(page)).toHaveCount(0);
    await expect(
      library
        .getByRole("status")
        .filter({ hasText: "No labs match these filters." }),
    ).toContainText("No labs match these filters.");
    await expectCatalogProgress();
    await page.getByRole("button", { name: "Reset filters" }).click();
    await expect(filter).toHaveValue("All");
    await expectFilters(page, "", "All");
    await expect(titles(page)).toHaveCount(labCount);
    await expect(
      library
        .getByRole("status")
        .filter({ hasText: "labs match your filters" }),
    ).toHaveText(`${labCount} labs match your filters.`);
    await expectCatalogProgress();
    await expect(page.getByRole("searchbox")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("combobox", { name: "Order" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(filter).toBeFocused();
  });
}

test("a fresh browser session defaults to the All completion filter", async ({
  page,
}) => {
  await page.goto("/#/labs");

  const filter = page.getByRole("combobox", { name: "Completion" });

  await expect(filter).toHaveValue("All");
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`the full role explorer fits on first load at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);

    for (const element of [
      page.getByRole("heading", { level: 1 }),
      page.getByRole("tablist", { name: "Explore roles" }),
      page.getByRole("img", { name: /Illustration/ }),
      page.getByRole("link", { name: "Start investigating" }),
    ]) {
      await expect(element).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}

test("navigation contracts on scroll and stays within reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  const original = (await nav.boundingBox())!;
  await page.evaluate(() => window.scrollTo(0, 450));
  await expect
    .poll(async () => (await nav.boundingBox())!.width)
    .toBeLessThan(original.width - 24);
  await expect(nav).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(async () => Math.round((await nav.boundingBox())!.width))
    .toBe(Math.round(original.width));
});

test("Tab enters the open mobile menu from its toggle", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.press("Enter");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Home", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Labs", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("an outside pointer dismisses the open mobile menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  const menu = nav.getByRole("button", { name: "Menu" });
  const labs = nav.getByRole("link", { name: "Labs", exact: true });

  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(labs).toBeVisible();

  // The illustration is not focusable, so dismissal can't depend on focusin.
  await page.getByRole("img", { name: /Illustration/ }).click();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(labs).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
});

test("tabbing out of the mobile header dismisses the menu without moving focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  const menu = nav.getByRole("button", { name: "Menu" });
  const start = nav.getByRole("link", { name: "Start a lab", exact: true });
  const detective = page.getByRole("tab", { name: /Detective/ });

  await menu.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await start.focus();
  await expect(start).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(
    nav.getByRole("link", { name: "Labs", exact: true }),
  ).toBeHidden();
  await expect(detective).toBeFocused();
});

test("a link in the open mobile menu still navigates", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  const menu = nav.getByRole("button", { name: "Menu" });
  const labs = nav.getByRole("link", { name: "Labs", exact: true });

  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await labs.click();
  await expect(page).toHaveURL(/#\/labs$/);
  await expect(page.getByRole("searchbox")).toBeVisible();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(labs).toBeHidden();
});

test("selecting Home again returns keyboard focus and scroll to the hero", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#/");
  await page.evaluate(() => window.scrollTo(0, 600));
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Home", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("a horizontal swipe changes roles while vertical scrolling preserves selection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const art = page.getByRole("img", { name: /Illustration/ });
  const swipe = async (x: number, y: number) => {
    await art.dispatchEvent("pointerdown", {
      pointerType: "touch",
      clientX: 210,
      clientY: 100,
    });
    await art.dispatchEvent("pointerup", {
      pointerType: "touch",
      clientX: x,
      clientY: y,
    });
  };
  await swipe(200, 200);
  await expect(art).toHaveAttribute("src", "/roles/detective.webp");
  await swipe(90, 110);
  await expect(art).toHaveAttribute("src", "/roles/tester.webp", {
    timeout: 1500,
  });
});

test("section navigation and FAQ work with browser history", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Debugging labs · BreakLab");
  await page.getByRole("link", { name: "How it works", exact: true }).click();
  await expect(page).toHaveTitle("How it works · BreakLab");
  await expect(page.locator("#how")).toBeFocused({ timeout: 2000 });
  await expect(page.locator("#how")).toBeInViewport();
  await page.getByRole("link", { name: "FAQ", exact: true }).click();
  await expect(page).toHaveTitle("FAQ · BreakLab");
  await expect(page.locator("#faq")).toBeFocused();
  await expect(page.locator("#faq")).toBeInViewport();
  await page.getByText("Where is my progress saved?").click();
  await expect(page.getByText(/current browser profile/)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveTitle("How it works · BreakLab");
  await expect(page.locator("#how")).toBeFocused();
  await expect(page.locator("#how")).toBeInViewport();
  await page.goForward();
  await expect(page).toHaveTitle("FAQ · BreakLab");
  await expect(page.locator("#faq")).toBeFocused();
  await expect(page.locator("#faq")).toBeInViewport();
});

test("FAQ answers open, close, and advance by keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "FAQ", exact: true }).click();
  await expect(page.locator("#faq")).toBeFocused();

  const firstQuestion = page.getByText("Do I need to know JavaScript?");
  const firstAnswer = page.getByText(/Start with Detective to reproduce a bug/);
  const secondQuestion = page.getByText("Where is my progress saved?");

  await page.keyboard.press("Tab");
  await expect(firstQuestion).toBeFocused();
  await expect(firstAnswer).toBeHidden();

  await page.keyboard.press("Enter");
  await expect(firstAnswer).toBeVisible();
  await expect(firstQuestion).toBeFocused();

  await page.keyboard.press("Space");
  await expect(firstAnswer).toBeHidden();
  await expect(firstQuestion).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(secondQuestion).toBeFocused();
});

test("the header resumes the role saved by the current visit", async ({
  page,
}) => {
  const { id, revision }: Lab = JSON.parse(
    readFileSync("labs/coupon-boundary/manifest.json", "utf8"),
  );
  await page.goto("/#/lab/coupon-boundary/tester");
  await page.waitForFunction(
    (key) =>
      JSON.parse(localStorage.getItem(key) ?? "{}").lastRole === "tester",
    `breaklab:v1:${id}:${revision}`,
  );
  const nav = page.getByRole("navigation", { name: "Main" });
  const resume = nav.getByRole("link", { name: "Resume", exact: true });
  await expect(resume).toHaveAttribute("href", "#/lab/coupon-boundary/tester");

  await page
    .getByRole("navigation", { name: "Coupon boundary roles" })
    .getByRole("link", { name: /Developer/ })
    .click();
  await expect(resume).toHaveAttribute(
    "href",
    "#/lab/coupon-boundary/developer",
  );

  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Clear lab data" }).click();
  await expect(
    nav.getByRole("link", { name: "Start a lab", exact: true }),
  ).toHaveAttribute("href", "#/lab/vanishing-cart/detective");
});

test("How it works raises each role icon on hover and keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/#/how");
  const links = page
    .getByRole("region", { name: /How it works/ })
    .getByRole("link");
  await expect(links).toHaveCount(4);

  for (const link of await links.all()) {
    const icon = link.locator("[data-role]");
    await icon.hover();
    await expect(link.locator("strong")).toHaveCSS(
      "text-decoration-line",
      "none",
    );
    await expect
      .poll(() =>
        icon.evaluate(
          (element) =>
            element.getBoundingClientRect().width / element.clientWidth,
        ),
      )
      .toBeGreaterThan(1.08);
  }

  await page.mouse.move(0, 0);
  await page.keyboard.press("Tab");
  const first = links.first();
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS("outline-style", "solid");
  await expect(first.locator("[data-role]")).not.toHaveCSS("transform", "none");
});

test("How it works gives static icon feedback with reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#/how");
  const tester = page
    .getByRole("region", { name: /How it works/ })
    .getByRole("link", { name: /^Tester/ });
  const icon = tester.locator("[data-role]");
  const shadow = await icon.evaluate(
    (element) => getComputedStyle(element).boxShadow,
  );

  await icon.hover();
  await expect(tester.locator("strong")).toHaveCSS(
    "text-decoration-line",
    "none",
  );
  await expect(icon).not.toHaveCSS("box-shadow", shadow);
  await expect(icon).toHaveCSS("transform", "none");
});

test("contributors can find people and event instructions", async ({
  page,
}) => {
  await page.goto("/#/contribute");
  await expect(page.getByRole("link", { name: "SWoC27" })).toBeVisible({
    timeout: 2000,
  });
  await expect(page.getByRole("link", { name: "SWoC27" })).toHaveAttribute(
    "href",
    "https://github.com/d1vyom/BreakLab/labels/SWoC27",
  );
  await expect(page.getByRole("link", { name: "woc-2027" })).toBeVisible();
  await expect(page.getByRole("link", { name: "woc-2027" })).toHaveAttribute(
    "href",
    "https://github.com/d1vyom/BreakLab/labels/woc-2027",
  );
  await expect(
    page.getByRole("link", { name: "Bhavnoor9407" }),
  ).toHaveAttribute("href", "https://github.com/Bhavnoor9407");
});

test("role navigation survives a missing Detective illustration", async ({
  page,
}) => {
  await page.route("**/roles/detective.webp", (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith("/roles/detective.webp"),
  );
  await page.goto("/");
  await failed;
  const detective = page.getByRole("tabpanel", { name: /Detective/ });
  await expect(detective).toContainText(
    "Find the event that emptied the cart.",
  );
  await detective.getByRole("link").click();
  await expect(page).toHaveURL(/vanishing-cart\/detective$/);
  await page.goBack();
  await page.getByRole("tab", { name: /Tester/ }).click();
  const art = page.getByRole("img", { name: /Illustration/ });
  await expect(art).toHaveAttribute("src", "/roles/tester.webp");
  await expect
    .poll(() => art.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test("directory search guidance stays available after typing on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/labs");
  const search = page.getByRole("searchbox", { name: "Search labs" });
  await search.fill("cart");
  const hint = "Search by lab, topic or author.";
  await expect(search).toHaveAccessibleDescription(hint);
  await expect(page.getByText(hint)).toBeVisible();
});

test("selecting a role synchronizes artwork, task and destination", async ({
  page,
}) => {
  await page.goto("/");
  const tabs = page.getByRole("tablist", { name: "Explore roles" });
  const panel = page.getByRole("tabpanel");
  await tabs
    .getByRole("tab", { name: /Detective/ })
    .press("ArrowRight", { timeout: 3000 });
  for (const role of ["tester", "developer", "reviewer", "detective"]) {
    await expect(panel.getByRole("link")).toHaveAttribute(
      "href",
      "#/lab/vanishing-cart/" + role,
    );
    const art = page.getByRole("img", { name: /Illustration/ });
    await expect(art).toHaveAttribute("src", "/roles/" + role + ".webp");
    await expect(art).toHaveJSProperty("complete", true);
    await expect
      .poll(() => art.evaluate((img: HTMLImageElement) => img.naturalWidth), {
        message: role + " illustration should decode",
      })
      .toBeGreaterThan(0);
    await page.getByRole("button", { name: "Next role" }).click();
  }
  await page.getByRole("button", { name: "Previous role" }).click();
  await panel.getByRole("link").click();
  await expect(page).toHaveURL(/detective$/);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Resume", exact: true }),
  ).toHaveAttribute("href", "#/lab/vanishing-cart/detective");
});

test("role explorer buttons describe the roles they will open", async ({
  page,
}) => {
  await page.goto("/");
  const previous = page.getByRole("button", {
    name: "Previous role",
    exact: true,
  });
  const next = page.getByRole("button", { name: "Next role", exact: true });
  const selected = page.getByRole("tab", { selected: true });

  await expect(selected).toContainText("Detective");
  await expect(previous).toHaveAccessibleDescription("Reviewer");
  await expect(next).toHaveAccessibleDescription("Tester");
  await previous.click();
  await expect(selected).toContainText("Reviewer");
  await expect(previous).toHaveAccessibleDescription("Developer");
  await expect(next).toHaveAccessibleDescription("Detective");
  await next.click();
  await expect(selected).toContainText("Detective");

  await expect(next).toHaveAccessibleDescription("Tester");
  await next.click();
  await expect(selected).toContainText("Tester");
  await selected.press("End");
  await expect(selected).toContainText("Reviewer");
  await expect(previous).toHaveAccessibleDescription("Developer");
  await expect(next).toHaveAccessibleDescription("Detective");
  await previous.click();
  await expect(selected).toContainText("Developer");
});

test("role explorer supports End, Home and arrow wraparound keys", async ({
  page,
}) => {
  await page.goto("/");
  const tabs = page.getByRole("tablist", { name: "Explore roles" });
  const panel = page.getByRole("tabpanel");
  const detective = tabs.getByRole("tab", { name: /Detective/ });
  const reviewer = tabs.getByRole("tab", { name: /Reviewer/ });
  const selected = tabs.getByRole("tab", { selected: true });

  const moves: Array<[string, typeof detective, string]> = [
    ["End", reviewer, "reviewer"],
    ["Home", detective, "detective"],
    ["ArrowLeft", reviewer, "reviewer"],
    ["ArrowRight", detective, "detective"],
  ];

  await detective.focus();
  for (const [key, expectedTab, role] of moves) {
    await page.keyboard.press(key);
    await expect(expectedTab).toBeFocused();
    await expect(selected).toHaveCount(1);
    await expect(expectedTab).toHaveAttribute("aria-selected", "true");
    await expect(panel.getByRole("link")).toHaveAttribute(
      "href",
      "#/lab/vanishing-cart/" + role,
    );
  }
});

const titles = (page: Page) => page.locator("article h2");
const cartCards = [
  "Cart at capacity",
  "One line survives Clear",
  "The half-restored order",
  "Twenty notebooks from zero",
  "The replaced cart",
  

];
async function expectFilters(page: Page, search: string, difficulty: string) {
  await expect(page.getByRole("searchbox")).toHaveValue(search);
  await expect(
    page
      .getByRole("region", { name: "Lab library" })
      .getByRole("button", { pressed: true }),
  ).toHaveText([difficulty]);
}
const expectSaved = (page: Page, search: string) =>
  expect.poll(() => page.evaluate(() => history.state?.search)).toBe(search);
// The URL changes before hashchange runs, so also wait for the directory to go.
async function expectLab(page: Page) {
  await expect(page).toHaveURL(/cart-capacity/);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
}
async function openCartCapacity(page: Page) {
  await page
    .getByRole("link", { name: "Cart at capacity", exact: true })
    .click();
  await expectLab(page);
}

test("active directory filters can be reset while results remain", async ({
  page,
}) => {
  await page.goto("/#/labs");

  const search = page.getByRole("searchbox", { name: "Search labs" });
  const reset = page.getByRole("button", { name: "Reset filters" });

  // Initially, no filters are active.
  await expect(reset).toHaveCount(0);
  await expect(titles(page).first()).toBeVisible();
  const unfilteredTitles = await titles(page).allTextContents();

  // Apply a search that still returns matching labs.
  await search.fill("cart");
  await expect(titles(page)).toHaveCount(6);
  await expect(reset).toBeVisible();

  // Apply another filter while results still exist.
  await page.getByRole("button", { name: "Intermediate", exact: true }).click();

  await expect(titles(page)).toHaveCount(5);
  await expect(reset).toBeVisible();

  // Reset all filters.
  await reset.click();

  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(
    page.getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(titles(page)).toHaveText(unfilteredTitles);
  await expect(reset).toHaveCount(0);
});

test("Back from a lab restores the directory filters without extra history entries", async ({
  page,
}) => {
  await page.goto("/#/labs");
  const snapshot = () =>
    page.evaluate(() => ({
      length: history.length,
      storage: JSON.stringify(localStorage),
    }));
  const before = await snapshot();
  await page.getByRole("button", { name: "Intermediate", exact: true }).click();
  await page.getByRole("searchbox").pressSequentially("cart");
  await expect(titles(page)).toHaveText(cartCards);
  await expectSaved(page, "cart");
  expect(await snapshot()).toEqual(before);

  await openCartCapacity(page);
  await page.goBack();
  await expectFilters(page, "cart", "Intermediate");
  await expect(titles(page)).toHaveText(cartCards);

  await page.goForward();
  await expectLab(page);
  await page.goBack();
  await expectFilters(page, "cart", "Intermediate");
  await expect(titles(page)).toHaveText(cartCards);
});

test("Back from a lab restores title order together with the completion filter", async ({
  page,
}) => {
  await seedCompletion(page, [
    ["vanishing-cart", "partial"],
    ["stale-search", "partial"],
    ["cart-capacity", "partial"],
    ["coupon-boundary", "complete"],
  ]);
  const filter = page.getByRole("combobox", { name: "Completion" });
  const order = page.getByRole("combobox", { name: "Order" });
  const byTitle = ["Cart at capacity", "Stale search", "Vanishing cart"];
  const expectRestored = async () => {
    await expect(filter).toHaveValue("In progress");
    await expect(order).toHaveValue("title");
    await expect(titles(page)).toHaveText(byTitle);
  };

  await filter.selectOption("In progress");
  await expect(titles(page)).toHaveCount(byTitle.length);
  // The recommended order must differ, or the title order would prove nothing.
  expect(await titles(page).allTextContents()).not.toEqual(byTitle);
  await order.selectOption("title");
  await expectRestored();

  await openCartCapacity(page);
  await page.goBack();
  await expectRestored();

  await page.goForward();
  await expectLab(page);
  await page.goBack();
  await expectRestored();
});

test("a reload keeps the directory filters and a new visit starts unfiltered", async ({
  page,
}) => {
  await page.goto("/#/labs");
  await page.getByRole("button", { name: "Intermediate", exact: true }).click();
  await page.getByRole("searchbox").fill("cart");
  await expectSaved(page, "cart");
  await page.reload();
  await expectFilters(page, "cart", "Intermediate");
  await expect(titles(page)).toHaveText(cartCards);

  await openCartCapacity(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Labs", exact: true })
    .click();
  await expectFilters(page, "", "All");
  await expect(titles(page)).toHaveCount(labCount);

  await page.goBack();
  await expectLab(page);
  await page.goBack();
  await expectFilters(page, "cart", "Intermediate");
  await expect(titles(page)).toHaveText(cartCards);
});

test("Back after resetting an empty search shows every lab", async ({
  page,
}) => {
  await page.goto("/#/labs");
  await page.getByRole("searchbox").fill("no lab matches this");
  await page.getByRole("button", { name: "Reset filters" }).click();
  await openCartCapacity(page);
  await page.goBack();
  await expectFilters(page, "", "All");
  await expect(titles(page)).toHaveCount(labCount);
});

test("the directory ignores unusable history state", async ({ page }) => {
  // The open directory saves its own state, so plant this from another page.
  const openWith = async (state: unknown) => {
    await page.goto("/#/contribute");
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await page.evaluate(
      (value) => history.pushState(value, "", "#/labs"),
      state,
    );
    await page.reload();
  };
  for (const state of [
    null,
    "text",
    5,
    { difficulty: "Retired", search: 5, completion: "retired" },
    { difficulty: ["All"], search: null },
  ]) {
    await openWith(state);
    await expectFilters(page, "", "All");
    await expect(
      page.getByRole("combobox", { name: "Completion" }),
    ).toHaveValue("All");
    await expect(titles(page)).toHaveCount(labCount);
  }
  await openWith({ difficulty: "Retired", search: "cart" });
  await expectFilters(page, "cart", "All");
  await expect(titles(page)).toHaveText(["Vanishing cart", ...cartCards]);
});

for (const exit of ["a header link", "a reload", "Back"]) {
  test(`a filter changed right before ${exit} is kept`, async ({ page }) => {
    await page.goto("/#/");
    await page.goto("/#/labs");
    const search = page.getByRole("searchbox");
    await search.fill("ca");
    await expectSaved(page, "ca");
    // Let the last save age, as it has when someone pauses before typing again.
    await page.waitForTimeout(300);
    const reloaded = exit === "a reload" && page.waitForEvent("load");
    await search.evaluate(async (input: HTMLInputElement, exit) => {
      const frame = () => new Promise(requestAnimationFrame);
      const { set } = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!;
      // A link or reload also has to save the last of several quick changes.
      for (const value of exit === "Back" ? ["cart"] : ["car", "cart"]) {
        set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await frame();
      }
      setTimeout(() => {
        if (exit === "a reload") location.reload();
        else if (exit === "Back") history.back();
        else
          document
            .querySelector<HTMLElement>('header a[href="#/contribute"]')!
            .click();
      });
    }, exit);
    if (reloaded) await reloaded;
    else {
      await expect(search).toHaveCount(0);
      await (exit === "Back" ? page.goForward() : page.goBack());
    }
    await expectFilters(page, "cart", "All");
  });
}

test("same-document Back keeps a filter changed in the current history entry", async ({
  page,
}) => {
  await page.goto("/#/");
  await page.goto("/#/labs");
  await page.getByRole("searchbox").fill("cart");
  await page.goBack();
  await expect(page).not.toHaveURL(/#\/labs$/);
  await page.goForward();
  await expectFilters(page, "cart", "All");
  await expect(titles(page)).toHaveText(["Vanishing cart", ...cartCards]);
});

test("fast typing saves the latest search without flooding browser history", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const counted = window as Window & { saves?: number };
    const replaceState = history.replaceState.bind(history);
    history.replaceState = (...args) => {
      counted.saves = (counted.saves ?? 0) + 1;
      replaceState(...args);
    };
  });
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto("/#/labs");
  await page.getByRole("searchbox").evaluate((input: HTMLInputElement) => {
    const { set } = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!;
    for (let i = 1; i <= 260; i++) {
      set!.call(input, i < 260 ? "x" + i : "cart");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      // Only links leave the page, so other clicks must not add saves.
      input.click();
    }
  });
  await openCartCapacity(page);
  await page.goBack();
  await expectFilters(page, "cart", "All");
  await expect(titles(page)).toHaveCount(6);
  expect(
    await page.evaluate(() => (window as Window & { saves?: number }).saves),
  ).toBeLessThan(100);
  expect(errors).toEqual([]);
});

test("mobile navigation, filtered directory and recovery", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click({ timeout: 3000 });
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("link", { name: "Labs", exact: true }).click();
  await expect(page).toHaveURL(/#\/labs$/);
  await page.getByRole("searchbox").fill("returning notebook");
  await expect(page.locator("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Easy", exact: true }).click();
  await expect(page.locator("article")).toHaveCount(0);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.locator("article")).toHaveCount(labCount);
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  if (browserName !== "webkit") {
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Vanishing cart", exact: true }),
    ).toBeFocused();
  }
  await page.getByRole("searchbox").fill("no lab matches this");
  await expect(page.locator("article")).toHaveCount(0);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.locator("article")).toHaveCount(labCount);
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(page.getByRole("searchbox")).toHaveValue("");
});

test("directory bookmarks persist, filter saved labs and survive clearing a lab", async ({
  page,
}) => {
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  const saved = library.getByRole("button", { name: "Bookmarks", exact: true });
  const bookmark = (title: string) =>
    library.getByRole("button", { name: "Bookmark: " + title, exact: true });
  const progressKeys = () =>
    page.evaluate(() =>
      JSON.stringify(
        Object.keys(localStorage)
          .filter((k) => k.startsWith("breaklab:v1:"))
          .sort()
          .map((k) => [k, localStorage.getItem(k)]),
      ),
    );

  await expect(saved).toHaveAttribute("aria-pressed", "false");
  await expect(bookmark("Vanishing cart")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const freshProgress = await progressKeys();

  // Bookmark an unvisited lab from the keyboard.
  await bookmark("Coupon boundary").focus();
  await page.keyboard.press("Enter");
  await expect(bookmark("Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await bookmark("Vanishing cart").click();
  await expect(bookmark("Vanishing cart")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await progressKeys()).toBe(freshProgress);

  await page.reload();
  await expect(bookmark("Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(bookmark("Vanishing cart")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // The Bookmarks filter shows only saved labs and combines with search.
  await saved.click();
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(titles(page)).toHaveText(["Vanishing cart", "Coupon boundary"]);
  await page.getByRole("searchbox", { name: "Search labs" }).fill("coupon");
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(saved).toHaveAttribute("aria-pressed", "false");
  await expect(titles(page)).toHaveCount(labCount);

  // Removing a bookmark drops it from the saved list.
  await saved.click();
  await bookmark("Vanishing cart").click();
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  await page.reload();
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  expect(
    await page.evaluate(() => localStorage.getItem("breaklab:bookmarks")),
  ).toBe(JSON.stringify(["coupon-boundary"]));

  // Clearing one lab's data leaves its bookmark in place.
  await page.getByRole("button", { name: "Reset filters" }).click();
  await page.goto("/#/lab/coupon-boundary/detective");
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear lab data" }).click();
  await page.goto("/#/labs");
  await expect(bookmark("Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await saved.click();
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  expect(
    await page.evaluate(() => localStorage.getItem("breaklab:bookmarks")),
  ).toBe(JSON.stringify(["coupon-boundary"]));
});

test("bookmark count follows known bookmarks independently of directory search", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "breaklab:bookmarks",
      JSON.stringify(["unavailable-lab"]),
    );
  });
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  const saved = library.getByRole("button", { name: "Bookmarks", exact: true });
  const search = library.getByRole("searchbox", { name: "Search labs" });
  const bookmark = (title: string) =>
    library.getByRole("button", { name: "Bookmark: " + title, exact: true });
  const count = (value: number) =>
    expect(saved).toHaveText(new RegExp(`Bookmarks\\s*\\(${value}\\)`));

  await search.fill("Coupon boundary");
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  await count(0);
  await expect(saved).toHaveAccessibleDescription("(0)");
  await bookmark("Coupon boundary").click();
  await count(1);

  await search.fill("vanishing cart");
  await expect(titles(page)).toHaveText(["Vanishing cart"]);
  await count(1);
  await bookmark("Vanishing cart").click();
  await count(2);

  await search.fill("no lab matches this");
  await expect(titles(page)).toHaveCount(0);
  await count(2);
  await saved.click();
  await count(2);

  await search.fill("Coupon boundary");
  await bookmark("Coupon boundary").click();
  await expect(titles(page)).toHaveCount(0);
  await count(1);
  await search.fill("vanishing cart");
  await bookmark("Vanishing cart").click();
  await expect(titles(page)).toHaveCount(0);
  await count(0);
  await expect(saved).toHaveAccessibleDescription("(0)");
  expect(
    await page.evaluate(() => localStorage.getItem("breaklab:bookmarks")),
  ).toBe(JSON.stringify(["unavailable-lab"]));
});

test("the Bookmarks filter shows an empty state before anything is saved", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  await library.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(titles(page)).toHaveCount(0);
  const status = library
    .getByRole("status")
    .filter({ hasText: "Reset filters" });
  await expect(status).toContainText("You have no bookmarked labs yet.");
  const reset = library.getByRole("button", { name: "Reset filters" });
  await expect(reset).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await reset.focus();
  await page.keyboard.press("Enter");
  await expect(titles(page)).toHaveCount(labCount);
  await expect(
    library.getByRole("searchbox", { name: "Search labs" }),
  ).toBeFocused();

  // With a saved bookmark, another filter is the reason for an empty list.
  await library
    .getByRole("button", { name: "Bookmark: Vanishing cart", exact: true })
    .click();
  await library.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(titles(page)).toHaveText(["Vanishing cart"]);
  await library
    .getByRole("searchbox", { name: "Search labs" })
    .fill("Coupon boundary");
  await expect(titles(page)).toHaveCount(0);
  await expect(status).toContainText("No labs match these filters.");
  await expect(status).not.toContainText("no bookmarked labs");
});

test("removing a bookmark in another tab updates a filtered directory without a reload", async ({
  page,
  context,
}) => {
  const library = (tab: Page) =>
    tab.getByRole("region", { name: "Lab library" });
  const bookmark = (tab: Page, title: string) =>
    library(tab).getByRole("button", {
      name: "Bookmark: " + title,
      exact: true,
    });

  await page.goto("/#/labs");
  await bookmark(page, "Vanishing cart").click();
  await bookmark(page, "Coupon boundary").click();

  const saved = library(page).getByRole("button", {
    name: "Bookmarks",
    exact: true,
  });
  await saved.click();
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(titles(page)).toHaveText(["Vanishing cart", "Coupon boundary"]);

  // A reload would drop this marker.
  await page.evaluate(() => {
    (window as Window & { sameDocument?: boolean }).sameDocument = true;
  });
  const sameDocument = () =>
    page.evaluate(
      () => (window as Window & { sameDocument?: boolean }).sameDocument,
    );

  const other = await context.newPage();
  await other.goto("/#/labs");
  await expect(bookmark(other, "Vanishing cart")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(bookmark(other, "Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Removing one bookmark in the other tab drops its card from the filtered tab without a reload.
  await bookmark(other, "Vanishing cart").click();
  await expect(bookmark(other, "Vanishing cart")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  await expect(
    library(page).getByRole("status").filter({ hasText: "1 lab matches" }),
  ).toContainText("1 lab matches your filters.");
  expect(await sameDocument()).toBe(true);

  // Removing the last bookmark transitions the filtered tab to the empty state.
  await bookmark(other, "Coupon boundary").click();
  await expect(bookmark(other, "Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(titles(page)).toHaveCount(0);
  await expect(
    library(page).getByRole("status").filter({
      has: page.getByRole("button", { name: "Reset filters" }),
    }),
  ).toContainText("You have no bookmarked labs yet.");
  expect(await sameDocument()).toBe(true);

  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(titles(page)).toHaveCount(labCount);
  await expect(bookmark(page, "Vanishing cart")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(bookmark(page, "Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("removing a bookmark in the Bookmarks filter keeps keyboard focus", async ({
  page,
}) => {
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  const saved = library.getByRole("button", { name: "Bookmarks", exact: true });
  const bookmark = (title: string) =>
    library.getByRole("button", { name: "Bookmark: " + title, exact: true });
  const search = page.getByRole("searchbox", { name: "Search labs" });

  await bookmark("Vanishing cart").click();
  await bookmark("Coupon boundary").click();
  await saved.click();
  await expect(titles(page)).toHaveCount(2);

  // The focused card leaves the page, so focus moves to the stable search box.
  await bookmark("Vanishing cart").focus();
  await page.keyboard.press("Enter");
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  await expect(search).toBeFocused();

  // Control: when the card stays visible, focus stays on its bookmark button.
  await saved.click();
  await bookmark("Coupon boundary").focus();
  await page.keyboard.press("Enter");
  await expect(bookmark("Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(bookmark("Coupon boundary")).toBeFocused();
});

test("a bookmarked unvisited lab still shows zero completed roles and opens Detective", async ({
  page,
}) => {
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab Library" });
  const coupon = library
    .locator("article")
    .filter({ hasText: "Coupon boundary" });
  await expect(coupon).toContainText("0 of 4 roles complete");
  await coupon
    .getByRole("button", { name: "Bookmark: Coupon boundary" })
    .click();
  await library.getByRole("button", { name: "Bookmarks", exact: true }).click();
  await expect(titles(page)).toHaveText(["Coupon boundary"]);
  await expect(coupon).toContainText("0 of 4 roles complete");
  const openLab = coupon.getByRole("link", {
    name: "Open lab: Detective: Coupon boundary",
  });
  await expect(openLab).toHaveAttribute(
    "href",
    "#/lab/coupon-boundary/detective",
  );
  await openLab.click();
  await expect(page).toHaveURL(/#\/lab\/coupon-boundary\/detective$/);

  const roleNavigation = page.getByRole("navigation", {
    name: "Coupon boundary roles",
  });
  await expect(
    roleNavigation.getByRole("link", { name: "Detective" }),
  ).toHaveAttribute("aria-current", "page");
});

test("a shared directory URL restores filters in a fresh browser", async ({
  page,
  browser,
}) => {
  await page.goto("/#/labs");
  await page.getByRole("searchbox").fill("cart");
  await page.getByRole("button", { name: "Intermediate", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Completion" })
    .selectOption("Not started");

  await expect(titles(page)).toHaveText(cartCards);
  await expect
    .poll(() => {
      const params = new URLSearchParams(
        new URL(page.url()).hash.split("?")[1],
      );
      return Object.fromEntries(params);
    })
    .toEqual({
      search: "cart",
      difficulty: "Intermediate",
      completion: "Not started",
    });

  const fresh = await browser.newContext();
  try {
    const shared = await fresh.newPage();
    await shared.goto(page.url());
    await expectFilters(shared, "cart", "Intermediate");
    await expect(
      shared.getByRole("combobox", { name: "Completion" }),
    ).toHaveValue("Not started");
    await expect(titles(shared)).toHaveText(cartCards);
    await expect(shared).toHaveTitle("Debugging labs · BreakLab");
    await expect(
      shared.getByRole("link", { name: "Labs", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  } finally {
    await fresh.close();
  }

  await openCartCapacity(page);
  await page.goBack();
  await expectFilters(page, "cart", "Intermediate");
  await expect(page.getByRole("combobox", { name: "Completion" })).toHaveValue(
    "Not started",
  );

  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page).toHaveURL(/#\/labs$/);
  await expect(titles(page)).toHaveCount(labCount);
});

test("malformed directory URL parameters fall back independently", async ({
  page,
}) => {
  await page.goto("/#/labs?search=cart&difficulty=unknown&completion=unknown");
  await expectFilters(page, "cart", "All");
  await expect(page.getByRole("combobox", { name: "Completion" })).toHaveValue(
    "All",
  );
  await expect(titles(page)).toHaveText(["Vanishing cart", ...cartCards]);

  for (const search of [
    "search=%00",
    "search=%FF",
    "search=one&search=two",
    "search=" + "x".repeat(257),
  ]) {
    await page.goto("/#/labs?" + search);
    await expectFilters(page, "", "All");
    await expect(titles(page)).toHaveCount(labCount);
  }

  await page.goto("/#/labs");
  await expectFilters(page, "", "All");
  await expect(titles(page)).toHaveCount(labCount);
  await page.goto("/#/lab/vanishing-cart/detective");
  await expect(page).toHaveTitle("Detective · Vanishing cart · BreakLab");
});

test("search input normalization keeps live and restored filters consistent", async ({
  page,
}) => {
  await page.goto("/#/labs");
  await page.getByRole("searchbox").fill("cart\uFFFD");
  await expectFilters(page, "cart ", "All");
  await expect(titles(page)).toHaveText(["Vanishing cart", ...cartCards]);
  await expect
    .poll(() =>
      new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("search"),
    )
    .toBe("cart ");
  await page.reload();
  await expectFilters(page, "cart ", "All");
  await expect(titles(page)).toHaveText(["Vanishing cart", ...cartCards]);
});

test("legacy directory history filters migrate to a shareable URL", async ({
  page,
}) => {
  await page.goto("/#/contribute");
  const state = {
    difficulty: "Intermediate",
    search: "cart",
    completion: "Not started",
    order: "title",
    bookmarks: true,
    extra: "preserved",
  };
  const length = await page.evaluate((value) => {
    history.pushState(value, "", "#/labs");
    return history.length;
  }, state);
  await page.reload();
  const library = page.getByRole("region", { name: "Lab library" });
  await expect(library.getByRole("searchbox")).toHaveValue("cart");
  await expect(
    library.getByRole("button", { name: "Intermediate", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    library.getByRole("combobox", { name: "Completion" }),
  ).toHaveValue("Not started");
  await expect(library.getByRole("combobox", { name: "Order" })).toHaveValue(
    "title",
  );
  await expect(
    library.getByRole("button", { name: "Bookmarks", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() =>
      Object.fromEntries(new URLSearchParams(new URL(page.url()).hash.split("?")[1])),
    )
    .toEqual({ search: "cart", difficulty: "Intermediate", completion: "Not started" });
  expect(await page.evaluate(() => history.state)).toEqual(state);
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.goBack();
  await expect(page).toHaveURL(/#\/contribute$/);
  await page.goForward();
  await expect(library.getByRole("searchbox")).toHaveValue("cart");
});

test("bookmark-only filtering and title order survive opening a lab and going Back", async ({
  page,
}) => {
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  const saved = library.getByRole("button", { name: "Bookmarks", exact: true });
  const order = library.getByRole("combobox", { name: "Order" });
  const bookmark = (title: string) =>
    library.getByRole("button", { name: "Bookmark: " + title, exact: true });

  await bookmark("Vanishing cart").click();
  await bookmark("Coupon boundary").click();
  await expect(bookmark("Vanishing cart")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(bookmark("Coupon boundary")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await saved.click();
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(order).toHaveValue("recommended");
  await expect(titles(page)).toHaveText(["Vanishing cart", "Coupon boundary"]);

  await order.selectOption("title");
  await expect(order).toHaveValue("title");
  await expect(titles(page)).toHaveText(["Coupon boundary", "Vanishing cart"]);

  await library
    .getByRole("link", { name: "Vanishing cart", exact: true })
    .click();
  await expect(page).toHaveURL(/vanishing-cart/);
  await expect(page.getByRole("searchbox")).toHaveCount(0);

  await page.goBack();
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(order).toHaveValue("title");
  await expect(titles(page)).toHaveText(["Coupon boundary", "Vanishing cart"]);
});

test("activating a reordered directory card with Enter opens that lab and keeps title order on return", async ({
  page,
}) => {
  await page.goto("/#/labs");
  const library = page.getByRole("region", { name: "Lab library" });
  const order = library.getByRole("combobox", { name: "Order" });

  await expect(titles(page).first()).toBeVisible();
  const recommendedOrder = await titles(page).allTextContents();
  const titleOrder = [...recommendedOrder].sort((a, b) =>
    a.localeCompare(b, "en", { sensitivity: "base" }),
  );
  expect(titleOrder).not.toEqual(recommendedOrder);

  await order.selectOption("title");
  await expect(order).toHaveValue("title");
  await expect(titles(page)).toHaveText(titleOrder);

  const chosenTitle = "Coupon boundary";
  expect(recommendedOrder[0]).not.toBe(chosenTitle);
  expect(titleOrder.indexOf(chosenTitle)).not.toBe(
    recommendedOrder.indexOf(chosenTitle),
  );

  const targetCard = library.locator("article").filter({
    has: page.getByRole("heading", { name: chosenTitle, exact: true }),
  });
  const openLab = targetCard.getByRole("link", {
    name: `Open lab: Detective: ${chosenTitle}`,
  });
  await expect(openLab).toHaveAttribute(
    "href",
    "#/lab/coupon-boundary/detective",
  );
  await openLab.focus();
  await expect(openLab).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/#\/lab\/coupon-boundary\/detective$/);
  await expect(page).toHaveTitle("Detective · Coupon boundary · BreakLab");

  await page.goBack();
  await expect(page).toHaveURL(/#\/labs$/);
  await expect(order).toHaveValue("title");
  await expect(titles(page)).toHaveText(titleOrder);
});
