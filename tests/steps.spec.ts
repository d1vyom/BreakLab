import { test, expect, type Page } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test.describe("steps keyboard focus", () => {
  async function setup(page: Page, count: number) {
    await page.goto("/#/lab/vanishing-cart/tester");
    const add = button(page, "Add step");
    for (let i = 0; i < count; i++) await add.click();
  }

  async function setupDistinct(page: Page, labels: string[]) {
    await page.goto("/#/lab/vanishing-cart/tester");
    for (const label of labels) {
      await page.getByLabel("Next step").selectOption({ label });
      await button(page, "Add step").click();
    }
  }

  async function expectRows(page: Page, rows: string[]) {
    await expect(page.locator('ol[class*="steps"] li')).toHaveText(rows);
  }

  test("move up from lower middle keeps focus on enabled up control", async ({ page }) => {
    await setupDistinct(page, ["Add notebook", "Add pencil", "Reload shop", "Clear cart"]);
    await expectRows(page, ["1. Add notebook", "2. Add pencil", "3. Reload shop", "4. Clear cart"]);
    const moveUp3 = button(page, "Move step 3 up");
    await moveUp3.focus();
    await expect(moveUp3).toBeFocused();
    await expect(moveUp3).toHaveAccessibleName("Move step 3 up");
    await page.keyboard.press("Enter");
    await expectRows(page, ["1. Add notebook", "2. Reload shop", "3. Add pencil", "4. Clear cart"]);
    const moveUp2 = button(page, "Move step 2 up");
    await expect(moveUp2).toBeEnabled();
    await expect(moveUp2).toBeFocused();
    await expect(moveUp2).toHaveAccessibleName("Move step 2 up");
  });

  test("move up from middle keeps focus with moved step", async ({ page }) => {
    await setup(page, 4);
    const moveUp3 = button(page, "Move step 3 up");
    await moveUp3.focus();
    await expect(moveUp3).toBeFocused();
    await expect(moveUp3).toHaveAccessibleName("Move step 3 up");
    await page.keyboard.press("Enter");
    const moveUp2 = button(page, "Move step 2 up");
    await expect(moveUp2).toBeFocused();
    await expect(moveUp2).toHaveAccessibleName("Move step 2 up");
  });

  test("move up at top boundary moves focus to enabled control", async ({ page }) => {
    await setup(page, 3);
    const moveUp2 = button(page, "Move step 2 up");
    await moveUp2.focus();
    await expect(moveUp2).toHaveAccessibleName("Move step 2 up");
    await page.keyboard.press("Enter");
    const moveDown1 = button(page, "Move step 1 down");
    await expect(moveDown1).toBeFocused();
    await expect(moveDown1).toHaveAccessibleName("Move step 1 down");
    const moveUp1 = button(page, "Move step 1 up");
    await expect(moveUp1).toBeDisabled();
  });

  test("move down from middle keeps focus with moved step", async ({ page }) => {
    await setupDistinct(page, ["Add notebook", "Add pencil", "Reload shop", "Clear cart"]);
    await expectRows(page, ["1. Add notebook", "2. Add pencil", "3. Reload shop", "4. Clear cart"]);
    const moveDown2 = button(page, "Move step 2 down");
    await moveDown2.focus();
    await expect(moveDown2).toBeFocused();
    await expect(moveDown2).toHaveAccessibleName("Move step 2 down");
    await page.keyboard.press("Enter");
    await expectRows(page, ["1. Add notebook", "2. Reload shop", "3. Add pencil", "4. Clear cart"]);
    const moveDown3 = button(page, "Move step 3 down");
    await expect(moveDown3).toBeFocused();
    await expect(moveDown3).toHaveAccessibleName("Move step 3 down");
    await expect(moveDown3).toBeEnabled();
  });

  test("move down at bottom boundary moves focus to enabled control", async ({ page }) => {
    await setup(page, 3);
    const moveDown2 = button(page, "Move step 2 down");
    await moveDown2.focus();
    await expect(moveDown2).toHaveAccessibleName("Move step 2 down");
    await page.keyboard.press("Enter");
    const moveUp3 = button(page, "Move step 3 up");
    await expect(moveUp3).toBeFocused();
    await expect(moveUp3).toHaveAccessibleName("Move step 3 up");
    const moveDown3 = button(page, "Move step 3 down");
    await expect(moveDown3).toBeDisabled();
  });

  test("remove first step moves focus to next step", async ({ page }) => {
    await setup(page, 3);
    const remove1 = button(page, "Remove step 1");
    await remove1.focus();
    await expect(remove1).toBeFocused();
    await expect(remove1).toHaveAccessibleName("Remove step 1");
    await page.keyboard.press("Enter");
    const moveDown1 = button(page, "Move step 1 down");
    await expect(moveDown1).toBeFocused();
    await expect(moveDown1).toBeEnabled();
    await expect(moveDown1).toHaveAccessibleName("Move step 1 down");
  });

  test("remove middle step moves focus to next step", async ({ page }) => {
    await setup(page, 3);
    const remove2 = button(page, "Remove step 2");
    await remove2.focus();
    await expect(remove2).toBeFocused();
    await expect(remove2).toHaveAccessibleName("Remove step 2");
    await page.keyboard.press("Enter");
    await expect(page.locator('ol[class*="steps"] li')).toHaveCount(2);
    const remove2b = button(page, "Remove step 2");
    await expect(remove2b).toBeFocused();
    await expect(remove2b).toHaveAccessibleName("Remove step 2");
  });

  test("remove last step moves focus to previous step", async ({ page }) => {
    await setup(page, 3);
    const remove3 = button(page, "Remove step 3");
    await remove3.focus();
    await expect(remove3).toBeFocused();
    await expect(remove3).toHaveAccessibleName("Remove step 3");
    await page.keyboard.press("Enter");
    const remove2c = button(page, "Remove step 2");
    await expect(remove2c).toBeFocused();
    await expect(remove2c).toHaveAccessibleName("Remove step 2");
  });

  test("remove only step moves focus to picker or add control", async ({ page }) => {
    await setup(page, 1);
    const remove1 = button(page, "Remove step 1");
    await remove1.focus();
    await expect(remove1).toBeFocused();
    await expect(remove1).toHaveAccessibleName("Remove step 1");
    await page.keyboard.press("Enter");
    const add = button(page, "Add step");
    const focused = page.locator(":focus");
    await expect(focused).toBeVisible();
    const isAddFocused = await add.evaluate((el) => el === document.activeElement);
    const picker = page.getByLabel("Next step");
    const isPickerFocused = await picker.evaluate((el) => el === document.activeElement);
    expect(isAddFocused || isPickerFocused).toBe(true);
  });

  test("duplicate steps: move follows the row not the action label", async ({ page }) => {
    await setup(page, 3);
    const moveUp2 = button(page, "Move step 2 up");
    await moveUp2.focus();
    await expect(moveUp2).toHaveAccessibleName("Move step 2 up");
    await page.keyboard.press("Enter");
    const moveDown1 = button(page, "Move step 1 down");
    await expect(moveDown1).toBeFocused();
    await expect(moveDown1).toHaveAccessibleName("Move step 1 down");
  });
});

test.describe("Tester file imports", () => {
  const tester = "/#/lab/vanishing-cart/tester";
  const input = (page: Page) => page.getByLabel("Import test case JSON");
  const rows = (page: Page) => page.locator('ol[class*="steps"] li');

  async function importPencil(page: Page) {
    await input(page).setInputFiles({
      name: "new.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ actions: [{ type: "add", sku: "pencil" }] })),
    });
  }

  async function startSlowImport(page: Page) {
    const finish = await page.evaluateHandle(() => {
      const original = File.prototype.text;
      let finish!: (fail: boolean) => void;
      const pending = new Promise<string>((resolve, reject) => {
        finish = (fail) => {
          if (fail) reject(new Error("Old file failed"));
          else resolve(JSON.stringify({ actions: [{ type: "reload" }] }));
        };
      });
      File.prototype.text = function () {
        File.prototype.text = original;
        return pending;
      };
      return finish;
    });
    await input(page).setInputFiles({
      name: "slow.json",
      mimeType: "application/json",
      buffer: Buffer.from(""),
    });
    return async (fail = false) => {
      await finish.evaluate(async (release, failed) => {
        release(failed);
        await new Promise(requestAnimationFrame);
      }, fail);
      await finish.dispose();
    };
  }

  test("a slower file cannot replace a newer import or the accepted case", async ({ page }) => {
    await page.goto(tester);
    await button(page, "Load example").click();
    const expected = page.getByLabel("Expected value");
    await expected.fill("2");
    await button(page, "Check test").click();
    await expect(page.getByText(/Regression caught/)).toBeVisible();
    const accepted = () => page.evaluate(() => {
      const key = Object.keys(localStorage).find((key) => key.startsWith("breaklab:v1:vanishing-cart:"))!;
      return JSON.parse(localStorage.getItem(key)!).accepted;
    });
    const saved = await accepted();
    expect(saved).toBeTruthy();

    const finish = await startSlowImport(page);
    await importPencil(page);
    await expect(rows(page)).toHaveText(["1. Add pencil"]);
    await expected.fill("1");
    await finish();
    await expect(rows(page)).toHaveText(["1. Add pencil"]);
    await expect(expected).toHaveValue("1");
    await expect(page.getByText(/Imported 1 step/)).toBeVisible();
    expect(await accepted()).toEqual(saved);
  });

  test("editing the draft still cancels the current import", async ({ page }) => {
    await page.goto(tester);
    const finish = await startSlowImport(page);
    await button(page, "Add step").click();
    await finish();
    await expect(rows(page)).toHaveText(["1. Add notebook"]);
    await expect(page.getByText("Import cancelled because the draft changed.")).toBeVisible();
  });

  test("a stale read error cannot hide the newer import feedback", async ({ page }) => {
    await page.goto(tester);
    const finish = await startSlowImport(page);
    await importPencil(page);
    const status = page.getByText(/Imported 1 step/);
    await expect(status).toBeVisible();
    await finish(true);
    await expect(status).toBeVisible();
    await expect(page.getByText("Old file failed")).toHaveCount(0);
  });

  test("leaving Tester invalidates an unfinished import", async ({ page }) => {
    await page.goto(tester);
    await button(page, "Add step").click();
    const finish = await startSlowImport(page);
    await page.goto("/#/lab/vanishing-cart/detective");
    await expect(button(page, "Add notebook")).toBeVisible();
    await finish();
    await page.goto(tester);
    await expect(rows(page)).toHaveText(["1. Add notebook"]);
  });
});
