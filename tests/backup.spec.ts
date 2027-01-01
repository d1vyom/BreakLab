import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const section = (page: Page) =>
  page.getByRole("region", { name: "Move your progress" });
const stored = (page: Page) =>
  page.evaluate(() => JSON.stringify(localStorage));

// Opens the lab so the app writes its own record, then adds a draft to it.
async function draft(page: Page, text: string, lab = "vanishing-cart") {
  const key = `breaklab:v1:${lab}:`;
  await page.goto(`/#/lab/${lab}/detective`);
  await expect
    .poll(() =>
      page.evaluate((k) => JSON.stringify(localStorage).includes(k), key),
    )
    .toBe(true);
  await page.goto("/#/labs");
  await page.evaluate(
    ({ key, text }) => {
      const k = Object.keys(localStorage).find((name) => name.startsWith(key))!;
      const progress = JSON.parse(localStorage.getItem(k)!);
      progress.source += "\n// " + text;
      localStorage.setItem(k, JSON.stringify(progress));
    },
    { key, text },
  );
  await page.reload();
}
async function backup(page: Page) {
  const downloading = page.waitForEvent("download");
  await section(page).getByRole("button", { name: "Download backup" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("breaklab-backup.json");
  return readFileSync(await download.path());
}
const open = (page: Page, buffer: Buffer) =>
  section(page).getByLabel("Open a backup").setInputFiles({
    name: "breaklab-backup.json",
    mimeType: "application/json",
    buffer,
  });

test("progress moves to a fresh browser profile without a request", async ({
  page,
  browser,
  baseURL,
}) => {
  await draft(page, "moved draft");
  const file = await backup(page);

  const profile = await browser.newContext({ baseURL });
  const other = await profile.newPage();
  await other.goto("/#/labs");
  await expect(section(other)).toContainText("no progress in this browser");
  const requests: string[] = [];
  other.on("request", (r) => {
    if (!r.url().startsWith("blob:")) requests.push(r.url());
  });
  await open(other, file);
  await expect(section(other).getByRole("status")).toContainText(
    "Nothing has changed yet",
  );
  expect(await stored(other)).toBe("{}");
  await section(other).getByRole("button", { name: "Restore 1 lab" }).click();
  await expect(section(other).getByRole("status")).toHaveText(
    "Restored 1 lab.",
  );
  await expect(section(other).getByLabel("Open a backup")).toBeFocused();
  expect(requests).toEqual([]);
  await other.goto("/#/lab/vanishing-cart/developer");
  await expect(other.getByText("// moved draft")).toBeVisible();
  await profile.close();
});

test("a backup too large to open again is not downloaded", async ({ page }) => {
  await draft(page, "here");
  const before = await stored(page);
  // The shipped labs cannot fill a backup, so this one only reports its size.
  await page.evaluate(() =>
    Object.defineProperty(Blob.prototype, "size", {
      get: () => 2 * 1024 * 1024 + 1,
    }),
  );
  let downloads = 0;
  page.on("download", () => downloads++);
  await section(page).getByRole("button", { name: "Download backup" }).click();
  await expect(section(page).getByRole("alert")).toContainText(
    "Select fewer labs",
  );
  await expect(section(page).getByRole("status")).toHaveText("");
  expect(downloads).toBe(0);
  expect(await stored(page)).toBe(before);
});

test("different progress is replaced only when the learner chooses it", async ({
  page,
}) => {
  await draft(page, "from the backup");
  const file = await backup(page);
  await draft(page, "written here");
  const before = await stored(page);

  await open(page, file);
  const replace = section(page).getByRole("checkbox", {
    name: /^Replace Vanishing cart/,
  });
  await expect(replace).not.toBeChecked();
  await expect(
    section(page).getByRole("button", { name: "Restore 0 labs" }),
  ).toBeDisabled();
  await section(page).getByRole("button", { name: "Cancel" }).click();
  await expect(replace).toBeHidden();
  expect(await stored(page)).toBe(before);

  await open(page, file);
  await replace.press("Space");
  await section(page)
    .getByRole("button", { name: "Restore 1 lab" })
    .press("Enter");
  await expect(section(page).getByRole("status")).toHaveText("Restored 1 lab.");
  expect(await stored(page)).not.toContain("written here");
});

test("bulk selection applies only to the export list", async ({ page }) => {
  await draft(page, "another lab", "coupon-boundary");
  await draft(page, "from the backup");
  const exports = section(page).getByRole("group", { name: "Labs to back up" });
  const boxes = exports.getByRole("checkbox");
  const download = exports.getByRole("button", { name: "Download backup" });
  await expect(boxes).toHaveCount(2);
  const file = await backup(page);
  await draft(page, "written here");
  await open(page, file);
  const replace = section(page).getByRole("checkbox", {
    name: /^Replace Vanishing cart/,
  });
  await expect(replace).not.toBeChecked();

  await exports.getByRole("button", { name: "Deselect all" }).press("Enter");
  for (const box of await boxes.all()) await expect(box).not.toBeChecked();
  await expect(download).toBeDisabled();

  await boxes.first().check();
  await expect(boxes.last()).not.toBeChecked();
  const partial = JSON.parse((await backup(page)).toString());
  expect(partial.labs).toHaveLength(1);

  await exports
    .getByRole("button", { name: "Select all", exact: true })
    .press("Enter");
  for (const box of await boxes.all()) await expect(box).toBeChecked();
  await expect(download).toBeEnabled();
  await expect(replace).not.toBeChecked();
});

test("an unusable file changes nothing and says why", async ({ page }) => {
  await draft(page, "safe");
  const file = await backup(page);
  const before = await stored(page);
  const alert = section(page).getByRole("alert");

  await open(page, file.subarray(0, file.length / 2));
  await expect(alert).toContainText("incomplete");
  await open(page, Buffer.alloc(3 * 1024 * 1024, " "));
  await expect(alert).toContainText("too large");

  const old = JSON.parse(file.toString());
  old.labs[0].revision += 1;
  await open(page, Buffer.from(JSON.stringify(old)));
  await expect(section(page)).toContainText("Cannot be restored");
  await expect(alert).toBeHidden();
  await expect(
    section(page).getByRole("button", { name: "Restore 0 labs" }),
  ).toBeDisabled();
  expect(await stored(page)).toBe(before);
});

test("a repaired file with the same name can be opened after an error", async ({
  page,
}) => {
  await draft(page, "safe");
  const file = await backup(page);
  const before = await stored(page);
  const alert = section(page).getByRole("alert");
  const input = section(page).getByLabel("Open a backup");

  await open(page, file.subarray(0, file.length / 2));
  await expect(alert).toContainText("incomplete");
  await expect(input).toHaveValue("");
  await expect(alert).toBeVisible();
  expect(await stored(page)).toBe(before);

  await open(page, file);
  await expect(section(page).getByRole("status")).toContainText(
    "Nothing has changed yet",
  );
  await expect(alert).toBeHidden();
  expect(await stored(page)).toBe(before);
});

test("progress changed in another tab after the preview is not overwritten", async ({
  page,
  context,
}) => {
  await draft(page, "first");
  const file = await backup(page);
  await draft(page, "second");
  await open(page, file);
  await section(page)
    .getByRole("checkbox", { name: /^Replace/ })
    .check();
  const other = await context.newPage();
  await draft(other, "third");
  const before = await stored(other);
  await section(page).getByRole("button", { name: "Restore 1 lab" }).click();
  await expect(section(page).getByRole("alert")).toContainText(
    "nothing was restored",
  );
  await expect(
    section(page).getByRole("checkbox", { name: /^Replace/ }),
  ).not.toBeChecked();
  expect(await stored(page)).toBe(before);
});

test("the preview is accessible and fits a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await draft(page, "here");
  const file = await backup(page);
  await draft(page, "again");
  await open(page, file);
  await expect(
    section(page).getByRole("checkbox", { name: /^Replace/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});
