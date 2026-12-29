import { expect, test } from "@playwright/test";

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
  await page.getByRole("link", { name: "How it works", exact: true }).click();
  await expect(page.locator("#how")).toBeFocused({ timeout: 2000 });
  await expect(page.locator("#how")).toBeInViewport();
  await page.getByRole("link", { name: "FAQ", exact: true }).click();
  await expect(page.locator("#faq")).toBeFocused();
  await page.getByText("Where is my progress saved?").click();
  await expect(page.getByText(/current browser profile/)).toBeVisible();
  await page.goBack();
  await expect(page.locator("#how")).toBeFocused();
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
  await expect(page.getByRole("link", { name: "ECWoC 2027" })).toBeVisible({
    timeout: 2000,
  });
  await expect(page.getByRole("link", { name: "SWoC 2027" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Bhavnoor9407" }),
  ).toHaveAttribute("href", "https://github.com/Bhavnoor9407");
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

test("mobile navigation, filtered directory and recovery", async ({ page }) => {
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
  await expect(page.locator("article")).toHaveCount(6);
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Vanishing cart", exact: true }),
  ).toBeFocused();

  await page.getByRole("searchbox").fill("no lab matches this");
  await expect(page.locator("article")).toHaveCount(0);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.locator("article")).toHaveCount(6);
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(page.getByRole("searchbox")).toHaveValue("");
});
