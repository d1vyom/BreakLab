import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("Tester can undo Load example until the draft changes", async ({
  page,
}) => {
  await page.goto("/#/lab/vanishing-cart/tester");
  const steps = page.locator('ol[class*="steps"] li');
  const load = button(page, "Load example");
  const undo = button(page, "Undo load example");
  const own = ["1. Add pencil", "2. Clear cart"];

  // Nothing of the learner's is lost here, so there is nothing to undo.
  await load.click();
  await expect(steps).not.toHaveCount(0);
  await expect(undo).toHaveCount(0);
  const example = await steps.allInnerTexts();
  await button(page, "Clear steps").click();

  for (const label of ["Add pencil", "Clear cart"]) {
    await page.getByLabel("Next step").selectOption({ label });
    await button(page, "Add step").click();
  }
  await page.getByRole("combobox", { name: /^Event/ }).selectOption({ label: "After step 1" });
  await page.getByLabel("Expected value").fill("7");

  await load.click();
  await expect(steps).toHaveText(example);
  await undo.focus();
  await page.keyboard.press("Enter");
  await expect(steps).toHaveText(own);
  await expect(page.getByRole("combobox", { name: /^Event/ })).toHaveValue("1");
  await expect(page.getByLabel("Expected value")).toHaveValue("7");
  await expect(undo).toHaveCount(0);
  await expect(load).toBeFocused();

  // After another change, the earlier draft no longer comes back.
  await load.click();
  await expect(undo).toBeVisible();
  await button(page, "Remove step 1").click();
  await expect(undo).toHaveCount(0);
});

test("undoing Load example preserves a separate scratch case", async ({ page }) => {
  await page.goto("/#/lab/vanishing-cart/tester");
  const swap = button(page, "Swap with scratch slot");
  const steps = page.locator('ol[class*="steps"] li');
  const event = page.getByRole("combobox", { name: /^Event/ });
  const field = page.getByRole("combobox", { name: "Field", exact: true });
  const value = page.getByLabel("Expected value");
  async function add(label: string) {
    await page.getByLabel("Next step").selectOption({ label });
    await button(page, "Add step").click();
  }

  await add("Add notebook");
  await add("Reload shop");
  await event.selectOption("1");
  await field.selectOption("cart.notebook");
  await value.fill("1");
  await swap.click();

  await add("Add pencil");
  await add("Clear cart");
  await event.selectOption("2");
  await field.selectOption("cart.pencil");
  await value.fill("0");
  await button(page, "Load example").click();
  await expect(steps).toHaveCount(3);
  await button(page, "Undo load example").click();
  await expect(steps).toHaveText(["1. Add pencil", "2. Clear cart"]);
  await expect(event).toHaveValue("2");
  await expect(field).toHaveValue("cart.pencil");
  await expect(value).toHaveValue("0");

  await swap.click();
  await expect(steps).toHaveText(["1. Add notebook", "2. Reload shop"]);
  await expect(event).toHaveValue("1");
  await expect(field).toHaveValue("cart.notebook");
  await expect(value).toHaveValue("1");
});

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
    // The new file supersedes the slow read, but must not replace the draft
    // until the learner confirms its preview.
    await expect(page.getByRole("group", { name: "Preview imported steps" })).toBeVisible();
    await expect(expected).toHaveValue("2");
    await button(page, "Replace pending steps").click();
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

test.describe("duplicate a step", () => {
  const rows = (page: Page) => page.locator('ol[class*="steps"] li');
  const add = async (page: Page, label: string) => {
    await page.getByLabel("Next step").selectOption({ label });
    await button(page, "Add step").click();
  };

  test("repeated Apply goes below the original and can be graded", async ({ page }) => {
    await page.goto("/#/lab/coupon-boundary/tester");
    await button(page, "Load example").click();
    const before = (await rows(page).allTextContents()).map((row) => row.slice(3));
    const at = before.indexOf("Apply");
    expect(at).toBeGreaterThanOrEqual(0);

    const duplicate = button(page, `Duplicate step ${at + 1}`);
    await duplicate.focus();
    await page.keyboard.press("Enter");
    const after = [...before.slice(0, at + 1), "Apply", ...before.slice(at + 1)];
    await expect(rows(page)).toHaveText(after.map((label, i) => `${i + 1}. ${label}`));
    await expect(button(page, `Duplicate step ${at + 2}`)).toBeFocused();

    await page.getByLabel("Expected value").fill("0");
    await button(page, "Check test").click();
    await expect(page.getByText(/Original .+, reference /)).toBeVisible();
  });

  test("a full sequence cannot grow until a step is removed", async ({ page }) => {
    await page.goto("/#/lab/vanishing-cart/tester");
    await add(page, "Add notebook");
    await add(page, "Reload shop");
    for (let i = 2; i < 19; i++) await button(page, "Duplicate step 1").click();
    await expect(rows(page)).toHaveCount(19);

    await button(page, "Duplicate step 19").click();
    await expect(rows(page)).toHaveCount(20);
    await expect(rows(page).nth(19)).toHaveText("20. Reload shop");
    await expect(button(page, "Move step 20 up")).toBeFocused();
    await expect(page.getByText(/Step limit reached/)).toBeVisible();
    for (const i of [1, 20])
      await expect(button(page, `Duplicate step ${i}`)).toBeDisabled();

    await button(page, "Remove step 1").click();
    await expect(button(page, "Duplicate step 1")).toBeEnabled();
  });

  test("search steps cannot be duplicated", async ({ page }) => {
    await page.goto("/#/lab/stale-search/tester");
    await button(page, "Load example").click();
    await expect(button(page, "Remove step 1")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Duplicate step/ })).toHaveCount(0);
  });
});

test("Tester names the step that the expected value is checked after", async ({
  page,
}) => {
  await page.goto("/#/lab/vanishing-cart/tester");
  const note = page.getByText(/^Checked after/);
  const event = page.getByRole("combobox", { name: /^Event/ });
  await expect(note).toHaveCount(0);
  for (const label of ["Add notebook", "Add pencil", "Clear cart"]) {
    await page.getByLabel("Next step").selectOption({ label });
    await button(page, "Add step").click();
  }
  await expect(note).toHaveText("Checked after the last step, 3: Clear cart");

  // Without a choice, it follows the last step.
  await button(page, "Remove step 3").click();
  await expect(note).toHaveText("Checked after the last step, 2: Add pencil");

  await event.selectOption({ label: "After step 1" });
  await expect(note).toHaveText("Checked after step 1: Add notebook");
  await button(page, "Move step 2 up").click();
  await expect(note).toHaveText("Checked after step 1: Add pencil");

  // A chosen step that is gone is graded as the last one that is left.
  await event.selectOption({ label: "After step 2" });
  await button(page, "Remove step 2").click();
  await expect(note).toHaveText("Checked after step 1: Add pencil");
});

test("imported sequence preview preserves pending and accepted tests until confirmed", async ({ page }) => {
  await page.goto("/#/lab/stale-search/tester");
  await button(page, "Load example").click();
  const expected = page.getByLabel("Expected value");
  await expected.fill("cat #2");
  await button(page, "Check test").click();
  await expect(page.getByText(/Regression caught/)).toBeVisible();

  const progress = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("breaklab:v1:stale-search:"))!;
    const { test, accepted } = JSON.parse(localStorage.getItem(key)!);
    return { test, accepted };
  });
  const accepted = (await progress()).accepted;
  expect(accepted).not.toBeNull();
  await page.getByRole("combobox", { name: /^Event/ }).selectOption("2");
  await expected.fill("pending answer");
  const prior = await progress();
  const data = {
    actions: [
      { type: "search", query: "cat", id: 1 },
      { type: "deliver", id: 1 },
    ],
  };
  const choose = () => page.getByLabel("Import test case JSON").setInputFiles({
    name: "case.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  const preview = page.getByRole("group", { name: "Preview imported steps" });
  const cancel = button(page, "Cancel import");

  await choose();
  await expect(preview).toContainText("2 incoming steps");
  await expect(preview.getByRole("listitem")).toHaveText(["Search cat", "Deliver cat #1"]);
  await expect(cancel).toBeFocused();
  expect(await progress()).toEqual(prior);
  await page.keyboard.press("Enter");
  await expect(preview).toHaveCount(0);
  await expect(expected).toHaveValue("pending answer");
  await expect(button(page, "Import JSON")).toBeFocused();
  expect(await progress()).toEqual(prior);

  await choose();
  await expect(preview).toBeVisible();
  await expected.fill("edited while previewing");
  await expect(preview).toHaveCount(0);
  await expect(page.getByText("Import cancelled because the draft changed.")).toBeVisible();
  expect((await progress()).accepted).toEqual(accepted);

  await choose();
  await expect(preview).toBeVisible();
  await button(page, "Replace pending steps").click();
  await expect(preview).toHaveCount(0);
  await expect(page.locator('ol[class*="steps"] li')).toHaveText(["1. Search cat", "2. Deliver cat #1"]);
  await expect(expected).toHaveValue("");
  await expect(expected).toBeFocused();
  const after = await progress();
  expect(after.test.actions).toEqual(data.actions);
  expect(after.test.event).toBeUndefined();
  expect(after.accepted).toEqual(accepted);
});

test("Tester headings tell the scratch slot, current draft and accepted case apart", async ({
  page,
}) => {
  await page.goto("/#/lab/vanishing-cart/tester");
  const task = page.getByRole("region", { name: "Write a regression test" });
  const headings = task.getByRole("heading", { level: 3 });
  const rows = task.getByRole("listitem");
  const pending = ["Scratch slot", "Current draft"];

  // There is no accepted case yet, so nothing claims that there is one.
  await expect(headings).toHaveText(pending);
  await expect(
    task.getByText(
      "Build a sequence that fails on the original and passes on the reference. Assert the final value.",
    ),
  ).toBeVisible();

  await button(page, "Load example").click();
  const example = await rows.allInnerTexts();
  await page.getByLabel("Expected value").fill("2");
  await button(page, "Check test").click();
  await expect(task.getByRole("status")).toContainText("Regression caught");
  await expect(headings).toHaveText([...pending, "Accepted case"]);
  const accepted = task.getByText(
    `${example.length} actions, used by the Developer checks`,
  );
  await expect(accepted).toBeVisible();

  // The names describe the place, so a swap moves the work, not the headings.
  await button(page, "Swap with scratch slot").click();
  await expect(rows).toHaveCount(0);
  await button(page, "Add step").click();
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(headings).toHaveText([...pending, "Accepted case"]);
  await expect(
    task.getByText(`Scratch slot: ${example.length} actions`),
  ).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(accepted).toBeVisible();

  expect(
    (await new AxeBuilder({ page }).include("#Task").analyze()).violations,
  ).toEqual([]);

  await button(page, "Swap with scratch slot").click();
  await expect(rows).toHaveText(example);
  await expect(headings).toHaveText([...pending, "Accepted case"]);

  // Only Tester has these parts.
  await page.goto("/#/lab/vanishing-cart/developer");
  await expect(
    page.getByRole("heading", { name: "Fix the JavaScript" }),
  ).toBeVisible();
  await expect(page.locator("#Task h3")).toHaveCount(0);
});
