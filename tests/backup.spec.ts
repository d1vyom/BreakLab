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
  await editSource(page, key, text);
  await page.reload();
}

async function editSource(page: Page, key: string, text: string) {
  await page.evaluate(
    ({ key, text }) => {
      const k = Object.keys(localStorage).find((name) => name.startsWith(key))!;
      const progress = JSON.parse(localStorage.getItem(k)!);
      progress.source += "\n// " + text;
      localStorage.setItem(k, JSON.stringify(progress));
    },
    { key, text },
  );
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

test("an empty backup says what counts as work and links to a lab", async ({
  page,
}) => {
  await page.goto("/#/labs");
  await expect(section(page)).toContainText("no progress in this browser");
  await expect(section(page)).not.toContainText("You have opened");
  await expect(
    section(page).getByRole("link", { name: /^Start / }),
  ).toHaveCount(1);

  // A visit and a bookmark are stored, but neither is work.
  await page.goto("/#/lab/coupon-boundary/tester");
  await page.getByRole("button", { name: /bookmark/i }).click();
  await expect
    .poll(() => stored(page))
    .toContain("breaklab:v1:coupon-boundary");
  await page.goto("/#/labs");
  await page.reload();
  await expect(section(page)).toContainText(
    "You have opened 1 lab, but opening or bookmarking a lab saves no work.",
  );
  await expect(
    section(page).getByRole("button", { name: "Download backup" }),
  ).toHaveCount(0);
  await expect(section(page).getByLabel("Open a backup")).toBeEnabled();
  await section(page)
    .getByRole("link", { name: /^Resume / })
    .press("Enter");
  await expect(page).toHaveURL(/#\/lab\/coupon-boundary\/tester$/);

  await draft(page, "real work", "coupon-boundary");
  await expect(section(page)).not.toContainText("no progress in this browser");
  await expect(
    section(page).getByRole("button", { name: "Download backup" }),
  ).toBeEnabled();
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

test("restore checkboxes use action and lab title as name and summaries as description", async ({
  page,
}) => {
  await draft(page, "from backup");
  await draft(page, "new lab", "coupon-boundary");
  const file = await backup(page);

  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((name) =>
      name.includes("coupon-boundary"),
    )!;
    localStorage.removeItem(k);
  });
  await draft(page, "written here");

  await open(page, file);

  const restoreNew = section(page).getByRole("checkbox", {
    name: "Restore Coupon boundary",
    exact: true,
  });
  await expect(restoreNew).toHaveAccessibleDescription(
    "Backup: 0 of 4 roles complete, edited code",
  );
  await expect(restoreNew).toBeChecked();

  const replaceConflict = section(page).getByRole("checkbox", {
    name: "Replace Vanishing cart",
    exact: true,
  });
  await expect(replaceConflict).toHaveAccessibleDescription(
    "Backup: 0 of 4 roles complete, edited code This browser: 0 of 4 roles complete, edited code. Replacing deletes it.",
  );
  await expect(replaceConflict).not.toBeChecked();
});

test("a conflict offers a separate copy of this browser's lab", async ({
  page,
}) => {
  await draft(page, "keep this out", "coupon-boundary");
  await draft(page, "from the backup");
  const file = await backup(page);
  await draft(page, "written here");

  await open(page, file);
  const preview = section(page).getByRole("group", {
    name: "Labs in this backup",
  });
  const replace = preview.getByRole("checkbox", {
    name: /^Replace Vanishing cart/,
  });
  const copy = preview.getByRole("button", {
    name: "Download local copy of Vanishing cart",
  });
  await expect(
    preview.getByRole("button", { name: /^Download local copy/ }),
  ).toHaveCount(1);
  await editSource(page, "breaklab:v1:vanishing-cart:", "after preview");
  const before = await stored(page);
  await replace.press("Space");
  await replace.press("Tab");
  await expect(copy).toBeFocused();
  const downloading = page.waitForEvent("download");
  await copy.press("Enter");
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("breaklab-vanishing-cart.json");
  const saved = readFileSync(await download.path());
  expect(JSON.parse(saved.toString()).labs).toEqual([
    expect.objectContaining({
      id: "vanishing-cart",
      source: expect.stringContaining("after preview"),
    }),
  ]);
  await expect(replace).toBeChecked();
  await expect(
    preview.getByRole("button", { name: "Restore 1 lab" }),
  ).toBeEnabled();
  expect(await stored(page)).toBe(before);

  await open(page, saved);
  await expect(preview).toContainText("1 lab is already the same");
  await expect(copy).toHaveCount(0);
});

test("a cleared local draft is not exported as blank progress", async ({
  page,
}) => {
  await draft(page, "incoming");
  const file = await backup(page);
  await draft(page, "local");
  await open(page, file);
  const copy = section(page).getByRole("button", {
    name: "Download local copy of Vanishing cart",
  });
  await expect(copy).toBeVisible();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) =>
      k.startsWith("breaklab:v1:vanishing-cart:"),
    )!;
    localStorage.removeItem(key);
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  await copy.click();
  await expect(section(page).getByRole("alert")).toContainText(
    "Nothing was downloaded",
  );
  expect(downloads).toBe(0);
  await expect(
    section(page).getByRole("checkbox", { name: /^Replace/ }),
  ).not.toBeChecked();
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

test("the export list counts the selected labs, apart from the restore preview", async ({
  page,
}) => {
  await draft(page, "another lab", "coupon-boundary");
  await draft(page, "from the backup");
  const exports = section(page).getByRole("group", { name: "Labs to back up" });
  const boxes = exports.getByRole("checkbox");
  const count = exports.getByText(/ selected$/);
  await expect(count).toHaveText("2 of 2 labs selected");

  await exports.getByRole("button", { name: "Deselect all" }).click();
  await expect(count).toHaveText("0 of 2 labs selected");
  await boxes.first().check();
  await expect(count).toHaveText("1 of 2 labs selected");
  await boxes.last().check();
  await expect(count).toHaveText("2 of 2 labs selected");
  // The count is plain text, so a change is not announced on top of the checkbox.
  await expect(
    section(page).locator("[aria-live], [role=status], [role=alert]", {
      hasText: "selected",
    }),
  ).toHaveCount(0);

  await boxes.last().uncheck();
  const file = await backup(page);
  await draft(page, "written here");
  await open(page, file);
  const restore = section(page).getByRole("group", {
    name: "Labs in this backup",
  });
  await expect(restore).toBeVisible();
  await expect(restore).not.toContainText("selected");
  const summary = restore.locator("p").first();
  const before = await summary.innerText();
  await exports.getByRole("button", { name: "Deselect all" }).click();
  await expect(count).toHaveText("0 of 2 labs selected");
  await expect(summary).toHaveText(before);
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

for (const outcome of ["resolves", "rejects"]) {
  test(`the latest backup stays open when an older read ${outcome} late`, async ({
    page,
  }) => {
    await page.goto("/#/labs");
    const input = section(page).getByLabel("Open a backup");
    const preview = section(page).getByRole("group", {
      name: "Labs in this backup",
    });
    const pick = (id: string) =>
      input.setInputFiles({
        name: `${id}.json`,
        mimeType: "application/json",
        buffer: Buffer.from(
          JSON.stringify({
            format: "breaklab-backup",
            version: 1,
            labs: [{ id, revision: 1 }],
          }),
        ),
      });

    // Pause only the first read, after the browser has read the actual file.
    const older = await page.evaluateHandle((outcome) => {
      const read = File.prototype.text;
      let resume: () => void;
      File.prototype.text = async function () {
        File.prototype.text = read;
        const text = await read.call(this);
        await new Promise<void>((resolve) => {
          resume = resolve;
        });
        if (outcome === "rejects") throw new Error("Older read failed");
        return text;
      };
      return { pending: () => Boolean(resume), finish: () => resume() };
    }, outcome);

    await pick("older-lab");
    await expect
      .poll(() => older.evaluate((read) => read.pending()))
      .toBe(true);
    await pick("newer-lab");
    await expect(preview).toContainText("newer-lab");

    await older.evaluate(async (read) => {
      read.finish();
      // Let the stale continuation and any resulting render run before checking.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    });
    await expect(preview).toContainText("newer-lab");
    await expect(preview).not.toContainText("older-lab");
    await expect(input).toHaveValue(/newer-lab\.json$/);
    await expect(section(page).getByRole("alert")).toBeHidden();
  });
}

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

test("the preview summarizes usable, unavailable and already matching labs", async ({
  page,
}) => {
  const labs = ["vanishing-cart", "coupon-boundary", "mixed-cart", "remove-cart"];
  for (const lab of labs) await draft(page, "from the backup", lab);
  const data = JSON.parse((await backup(page)).toString());
  expect(data.labs).toHaveLength(4);

  // coupon-boundary: different progress here, so it can be replaced.
  await draft(page, "written here", "coupon-boundary");
  // mixed-cart: nothing here any more, so it is new.
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((n) =>
      n.startsWith("breaklab:v1:mixed-cart:"),
    )!;
    localStorage.removeItem(k);
  });
  // remove-cart: saved for another revision, so it cannot be restored.
  data.labs.find((l: { id: string }) => l.id === "remove-cart").revision += 1;
  // A lab this site does not have cannot be restored either.
  data.labs.push({ ...data.labs[0], id: "future-lab" });
  await page.reload();
  const before = await stored(page);

  await open(page, Buffer.from(JSON.stringify(data)));
  const preview = section(page).getByRole("group", {
    name: "Labs in this backup",
  });
  await expect(preview.locator("p").first()).toHaveText(
    "2 labs can be restored, 2 labs cannot be restored, and 1 lab is already the same in this browser. The labs that cannot be restored are left out, and each one says why below.",
  );
  // Individual reasons stay.
  await expect(preview).toContainText(
    "Cannot be restored. It was saved for revision",
  );
  await expect(preview).toContainText(
    "Cannot be restored. This site does not have the lab.",
  );
  await expect(preview).toContainText("Already the same in this browser.");
  // Replacement is still an explicit choice, and only new labs start selected.
  const replace = preview.getByRole("checkbox", { name: /^Replace/ });
  await expect(replace).toHaveCount(1);
  await expect(replace).not.toBeChecked();
  await expect(
    preview.getByRole("checkbox", { name: /^Restore/ }),
  ).toBeChecked();
  await expect(
    preview.getByRole("button", { name: "Restore 1 lab" }),
  ).toBeEnabled();
  expect(await stored(page)).toBe(before);

  await replace.press("Space");
  await preview.getByRole("button", { name: "Restore 2 labs" }).press("Enter");
  await expect(section(page).getByRole("status")).toHaveText("Restored 2 labs.");
  const after = await stored(page);
  expect(after).toContain("from the backup");
  expect(after).not.toContain("written here");
});

test("clearing one lab updates the backup export selection after revisiting the directory", async ({
  page,
}) => {
  await draft(page, "cart draft", "vanishing-cart");
  await draft(page, "coupon draft", "coupon-boundary");

  const exports = section(page).getByRole("group", { name: "Labs to back up" });
  const cartBox = exports.getByRole("checkbox", { name: /^Vanishing cart/ });
  const couponBox = exports.getByRole("checkbox", {
    name: /^Coupon boundary/,
  });
  await expect(exports.getByRole("checkbox")).toHaveCount(2);
  await exports.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(cartBox).toBeChecked();
  await expect(couponBox).toBeChecked();

  await page
    .getByRole("region", { name: "Lab library" })
    .getByRole("link", { name: "Vanishing cart", exact: true })
    .click();
  await expect(page).toHaveURL(/#\/lab\/vanishing-cart\//);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear lab data" }).click();

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Labs", exact: true })
    .click();
  await expect(page).toHaveURL(/#\/labs$/);

  await expect(exports.getByRole("checkbox")).toHaveCount(1);
  await expect(cartBox).toHaveCount(0);
  await expect(couponBox).toBeChecked();

  await page.reload();
  await expect(exports.getByRole("checkbox")).toHaveCount(1);
  await expect(couponBox).toBeChecked();

  const exported = JSON.parse((await backup(page)).toString());
  await expect(section(page).getByRole("status")).toHaveText(
    "Backup of 1 lab created.",
  );
  expect(exported.labs.map((lab: { id: string }) => lab.id)).toEqual([
    "coupon-boundary",
  ]);
  expect(exported.labs[0].source).toContain("// coupon draft");
});

const bookmarkSection = (page: Page) =>
  page.getByRole("region", { name: "Move your bookmarks" });
const openBookmarkList = (page: Page, buffer: Buffer) =>
  bookmarkSection(page).getByLabel("Open a bookmark list").setInputFiles({
    name: "breaklab-bookmarks.json",
    mimeType: "application/json",
    buffer,
  });

test("bookmark list transfers between profiles without changing either profile's progress", async ({
  page,
  browser,
  baseURL,
}) => {
  await draft(page, "source draft");
  await page.evaluate(() =>
    localStorage.setItem(
      "breaklab:bookmarks",
      JSON.stringify(["vanishing-cart", "coupon-boundary"]),
    ),
  );
  await page.reload();
  const beforeSource = await stored(page);
  const downloading = page.waitForEvent("download");
  await bookmarkSection(page)
    .getByRole("button", { name: "Download bookmarks (2)" })
    .click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("breaklab-bookmarks.json");
  const payload = JSON.parse(readFileSync(await download.path(), "utf8"));
  expect(payload).toEqual({
    format: "breaklab-bookmarks",
    version: 1,
    bookmarks: expect.arrayContaining(["vanishing-cart", "coupon-boundary"]),
  });
  expect(payload.bookmarks).toHaveLength(2);
  expect(await stored(page)).toBe(beforeSource);
  const profile = await browser.newContext({ baseURL });
  try {
    const other = await profile.newPage();
    await draft(other, "destination draft");
    await other.evaluate(() =>
      localStorage.setItem(
        "breaklab:bookmarks",
        JSON.stringify(["coupon-boundary", "invalid-coupon"]),
      ),
    );
    await other.reload();
    const before = JSON.parse(await stored(other));
    payload.bookmarks.push("missing-lab", "vanishing-cart");
    await openBookmarkList(other, Buffer.from(JSON.stringify(payload)));
    const region = bookmarkSection(other);
    await expect(region).toContainText(
      "1 lab to add, 1 lab already bookmarked, 1 lab unavailable. 1 duplicate ID ignored.",
    );
    await expect(region).toContainText("missing-lab");
    expect(JSON.parse(await stored(other))).toEqual(before);
    await region
      .getByRole("button", { name: "Add 1 lab to bookmarks" })
      .press("Enter");
    await expect(region.getByRole("status")).toContainText("Added 1 lab");
    await expect(region.getByLabel("Open a bookmark list")).toBeFocused();
    const after = JSON.parse(await stored(other));
    expect(JSON.parse(after["breaklab:bookmarks"])).toEqual([
      "coupon-boundary",
      "invalid-coupon",
      "vanishing-cart",
    ]);
    expect({
      ...after,
      "breaklab:bookmarks": before["breaklab:bookmarks"],
    }).toEqual(before);
    await other.reload();
    await expect(
      bookmarkSection(other).getByRole("button", {
        name: "Download bookmarks (3)",
      }),
    ).toBeEnabled();
  } finally {
    await profile.close();
  }
});

test("bookmark import rejects damaged and oversized files and cancel does not write", async ({
  page,
}) => {
  await draft(page, "keep my draft");
  const before = await stored(page);
  const region = bookmarkSection(page);
  await openBookmarkList(
    page,
    Buffer.from('{"format":"breaklab-backup","version":1,"labs":[]}'),
  );
  await expect(region.getByRole("alert")).toContainText(
    "not a valid BreakLab bookmark file",
  );
  await openBookmarkList(page, Buffer.alloc(65537, " "));
  await expect(region.getByRole("alert")).toContainText("too large");
  await openBookmarkList(
    page,
    Buffer.from(
      JSON.stringify({
        format: "breaklab-bookmarks",
        version: 1,
        bookmarks: ["vanishing-cart"],
      }),
    ),
  );
  await expect(
    region.getByRole("button", { name: "Add 1 lab to bookmarks" }),
  ).toBeEnabled();
  await region.getByRole("button", { name: "Cancel" }).click();
  await expect(region.getByRole("status")).toContainText("Nothing was changed");
  expect(await stored(page)).toBe(before);
});

test("canceling a valid backup preview keeps progress unchanged and returns focus", async ({
  page,
}) => {
  await draft(page, "backup draft");
  const file = await backup(page);
  await draft(page, "keep this draft", "coupon-boundary");
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) =>
      k.startsWith("breaklab:v1:vanishing-cart:"),
    )!;
    localStorage.removeItem(key);
  });
  await page.reload();

  const before = await stored(page);
  await page.evaluate(() => {
    const writes: string[] = [];
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("breaklab:v1:")) writes.push(key);
      return set.call(this, key, value);
    };
    Object.assign(window, { backupWrites: writes });
  });
  const region = section(page);
  const input = region.getByLabel("Open a backup");
  await open(page, file);
  await expect(region.getByRole("checkbox", { name: /^Restore Vanishing cart/ })).toBeChecked();
  expect(await stored(page)).toBe(before);

  await region.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(region.getByRole("status")).toHaveText("Closed the backup. Nothing was changed.");
  await expect(region.getByRole("group", { name: "Labs in this backup" })).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  expect(await stored(page)).toBe(before);
  expect(await page.evaluate(() =>
    (window as unknown as { backupWrites: string[] }).backupWrites,
  )).toEqual([]);
  await page.reload();
  expect(await stored(page)).toBe(before);
});
