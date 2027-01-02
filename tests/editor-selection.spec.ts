import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const devUrl = "/#/lab/vanishing-cart/developer";
const textareaSelector = 'textarea[aria-label="JavaScript draft"]';
const codeMirrorSelector = ".cm-content";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function readCodeMirrorText(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll(".cm-content .cm-line")]
      .map((line) => line.textContent ?? "")
      .join("\n"),
  );
}

function expectedDraftSize(source: string) {
  const byteCount = new TextEncoder().encode(source).length;
  return `Draft size: ${byteCount} / 16384 bytes (16 KiB limit).`;
}

test("shows UTF-8 draft size in both modes and preserves valid drafts", async ({
  page,
}) => {
  const asciiDraft = "// ASCII comment";
  const multibyteDraft = "// 🧪 café ₹500";
  const oversizedDraft = "x".repeat(16385);
  const original = readFileSync("labs/vanishing-cart/original.js", "utf8");

  await page.goto(devUrl);
  const size = (source: string) => page.getByText(expectedDraftSize(source));
  const textarea = page.locator(textareaSelector);
  const cm = page.locator(codeMirrorSelector);

  await button(page, "Plain text").click();
  await textarea.fill(asciiDraft);
  await expect(size(asciiDraft)).toBeVisible();

  await textarea.fill(multibyteDraft);
  await expect(size(multibyteDraft)).toBeVisible();
  await button(page, "Code editor").click();
  await expect(cm).toBeVisible();
  expect(await readCodeMirrorText(page)).toBe(multibyteDraft);
  await expect(size(multibyteDraft)).toBeVisible();

  await cm.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(oversizedDraft);
  await expect.poll(() => readCodeMirrorText(page)).toBe(multibyteDraft);
  await expect(size(multibyteDraft)).toBeVisible();

  await button(page, "Plain text").click();
  await expect(textarea).toHaveValue(multibyteDraft);
  await textarea.fill(oversizedDraft);
  await expect(textarea).toHaveValue(multibyteDraft);
  await expect(size(multibyteDraft)).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Restore original").click();
  const restored = await textarea.inputValue();
  expect(restored).toBe(original.replaceAll("\r", ""));
  await expect(size(original)).toBeVisible();
});

async function selectSubstringInCodeMirror(page: Page, target: string) {
  const offsets = await page.evaluate((needle) => {
    const root = document.querySelector(".cm-content");
    if (!root) throw new Error("CodeMirror editor not found");
    const lines = [...root.querySelectorAll(".cm-line")];
    const text = lines.map((line) => line.textContent ?? "").join("\n");
    const start = text.indexOf(needle);
    if (start === -1) throw new Error(`Could not find "${needle}" in editor`);
    const end = start + needle.length;

    const locate = (offset: number): { node: Node; offset: number } => {
      let remaining = offset;
      for (const line of lines) {
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const length = node.textContent?.length ?? 0;
          if (remaining <= length) return { node, offset: remaining };
          remaining -= length;
          node = walker.nextNode();
        }
        if (remaining === 0)
          return { node: line, offset: line.childNodes.length };
        remaining -= 1; // newline between .cm-line elements
      }
      throw new Error(`Offset ${offset} out of bounds`);
    };

    const a = locate(start);
    const b = locate(end);
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    const selection = window.getSelection();
    if (!selection) throw new Error("Window selection unavailable");
    selection.removeAllRanges();
    selection.addRange(range);
    return { text, start, end };
  }, target);

  // Give CodeMirror's selectionchange listener a frame to sync editor state.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  return offsets;
}

test("preserves mid-file selection and focus across mode switches and supports Tab navigation", async ({
  page,
}) => {
  await page.goto(devUrl);
  const cm = page.locator(codeMirrorSelector);
  const textarea = page.locator(textareaSelector);
  await expect(cm).toBeVisible();

  // Tab reaches the mode toggle and editing surface in CodeMirror mode.
  await button(page, "Reveal hint 1 of 3").focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "Plain text")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cm).toBeFocused();

  // Select a mid-file range in CodeMirror and switch modes twice.
  await cm.click();
  const draft = [
    "function step(state, action) {",
    "  const next = state;",
    "  return next;",
    "}",
  ].join("\n");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(draft);

  const { start, end } = await selectSubstringInCodeMirror(page, "next");
  expect(draft.slice(start, end)).toBe("next");

  await button(page, "Plain text").click();
  await expect(textarea).toBeVisible();
  expect(
    await textarea.evaluate((el: HTMLTextAreaElement) => [
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([start, end]);
  await expect(textarea).toBeFocused();

  // Tab reaches the mode toggle and editing surface in Plain text mode.
  await button(page, "Reveal hint 1 of 3").focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "Code editor")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(textarea).toBeFocused();

  // Switch back to CodeMirror, confirm draft text and credit are intact, type, and verify text.
  await textarea.evaluate(
    (el: HTMLTextAreaElement, range: [number, number]) => {
      el.focus();
      el.setSelectionRange(range[0], range[1]);
    },
    [start, end] as [number, number],
  );
  await button(page, "Code editor").click();
  await expect(cm).toBeFocused();
  expect(await readCodeMirrorText(page)).toBe(draft);
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
  await page.keyboard.type("updated");

  await button(page, "Plain text").click();
  await expect(textarea).toBeFocused();
  await expect(textarea).toHaveValue(
    draft.slice(0, start) + "updated" + draft.slice(end),
  );
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
});

test("preserves selection across mode switches in multiline non-ASCII and emoji drafts", async ({
  page,
}) => {
  const draft = [
    "// 🧪 café ₹500",
    "// line 🚀 two",
    "function step(state, action) {",
    "  const label = '🎯 target';",
    "  return state;",
    "}",
  ].join("\n");
  const start = draft.indexOf("target");
  const end = start + "target".length;
  expect(draft.slice(start, end)).toBe("target");

  await page.goto(devUrl);
  const cm = page.locator(codeMirrorSelector);
  const textarea = page.locator(textareaSelector);
  await expect(cm).toBeVisible();

  await button(page, "Plain text").click();
  await textarea.fill(draft);
  await textarea.evaluate(
    (el: HTMLTextAreaElement, range: [number, number]) => {
      el.focus();
      el.setSelectionRange(range[0], range[1]);
    },
    [start, end] as [number, number],
  );

  // Switch Plain text -> CodeMirror -> Plain text and verify draft, credit, and exact UTF-16 offsets.
  await button(page, "Code editor").click();
  await expect(cm).toBeVisible();
  expect(await readCodeMirrorText(page)).toBe(draft);
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
  await button(page, "Plain text").click();
  await expect(textarea).toBeVisible();
  expect(
    await textarea.evaluate((el: HTMLTextAreaElement) => [
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([start, end]);
  await expect(textarea).toBeFocused();
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();

  await page.keyboard.type("ok");
  await expect(textarea).toHaveValue(
    draft.slice(0, start) + "ok" + draft.slice(end),
  );

  // Also verify a collapsed caret placed immediately after a multi-UTF-16-unit emoji.
  const updated = await textarea.inputValue();
  const afterRocket = updated.indexOf("🚀") + "🚀".length;
  await textarea.evaluate((el: HTMLTextAreaElement, pos: number) => {
    el.focus();
    el.setSelectionRange(pos, pos);
  }, afterRocket);
  await button(page, "Code editor").click();
  await expect(cm).toBeFocused();
  await page.keyboard.type("!");
  await button(page, "Plain text").click();
  await expect(textarea).toHaveValue(
    updated.slice(0, afterRocket) + "!" + updated.slice(afterRocket),
  );
});

test("preserves selection and respects user focus while the lazy editor is loading", async ({
  page,
}) => {
  const draft = [
    "function step(state, action) {",
    "  const next = state;",
    "  return next;",
    "}",
  ].join("\n");
  const start = draft.indexOf("next");
  const end = start + "next".length;

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/Editor-*.js", async (route) => {
    await gate;
    await route.continue();
  });

  await page.goto(devUrl, { waitUntil: "domcontentloaded" });
  const cm = page.locator(codeMirrorSelector);
  const textarea = page.locator(textareaSelector);
  const loading = page.getByText("Loading Code editor…");
  const modeLoading = page.getByText("Editor mode: Code editor · Loading…");
  const modeReady = page.getByText("Editor mode: Code editor · Ready");
  const modePlain = page.getByText("Editor mode: Plain text");
  const busyRegion = page.locator('[aria-busy="true"]');
  await expect(loading).toBeVisible();
  await expect(modeLoading).toBeVisible();
  await expect(busyRegion).toHaveCount(1);

  try {
    // Switch to plain text before CodeMirror loads and set a mid-file selection.
    await button(page, "Plain text").click();
    await expect(modePlain).toBeVisible();
    await expect(busyRegion).toHaveCount(0);
    await textarea.fill(draft);
    await textarea.evaluate(
      (el: HTMLTextAreaElement, range: [number, number]) => {
        el.focus();
        el.setSelectionRange(range[0], range[1]);
      },
      [start, end] as [number, number],
    );

    // Switching to CodeMirror and back before it loads must preserve the selection.
    await button(page, "Code editor").click();
    await expect(loading).toBeVisible();
    await expect(modeLoading).toBeVisible();
    await expect(busyRegion).toHaveCount(1);
    await button(page, "Plain text").click();
    await expect(modePlain).toBeVisible();
    await expect(busyRegion).toHaveCount(0);
    await expect(textarea).toBeFocused();
    expect(
      await textarea.evaluate((el: HTMLTextAreaElement) => [
        el.selectionStart,
        el.selectionEnd,
      ]),
    ).toEqual([start, end]);

    // Switching to CodeMirror and focusing another control before it loads must not steal focus.
    await button(page, "Code editor").click();
    await expect(loading).toBeVisible();
    await expect(modeLoading).toBeVisible();
    const hint = button(page, "Reveal hint 1 of 3");
    await hint.focus();
    await expect(hint).toBeFocused();

    release();
    await expect(cm).toBeVisible();
    await expect(modeReady).toBeVisible();
    await expect(busyRegion).toHaveCount(0);
    await expect(hint).toBeFocused();
    await expect(cm).not.toBeFocused();

    // The selection was still restored inside CodeMirror.
    await button(page, "Plain text").click();
    await expect(modePlain).toBeVisible();
    await expect(textarea).toBeFocused();
    expect(
      await textarea.evaluate((el: HTMLTextAreaElement) => [
        el.selectionStart,
        el.selectionEnd,
      ]),
    ).toEqual([start, end]);
  } finally {
    release();
  }
});

test("moves focus into CodeMirror with restored selection when staying on the toggle during delayed load", async ({
  page,
}) => {
  const draft = [
    "function step(state, action) {",
    "  const next = state;",
    "  return next;",
    "}",
  ].join("\n");
  const start = draft.indexOf("next");
  const end = start + "next".length;

  await page.setViewportSize({ width: 375, height: 800 });

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/Editor-*.js", async (route) => {
    await gate;
    await route.continue();
  });

  await page.goto(devUrl, { waitUntil: "domcontentloaded" });
  const cm = page.locator(codeMirrorSelector);
  const textarea = page.locator(textareaSelector);
  const modeLoading = page.getByText("Editor mode: Code editor · Loading…");
  const modeReady = page.getByText("Editor mode: Code editor · Ready");
  const modePlain = page.getByText("Editor mode: Plain text");
  const busyRegion = page.locator('[aria-busy="true"]');

  try {
    await expect(modeLoading).toBeVisible();
    await expect(busyRegion).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await button(page, "Plain text").click();
    await expect(modePlain).toBeVisible();
    await expect(busyRegion).toHaveCount(0);
    await textarea.fill(draft);
    await textarea.evaluate(
      (el: HTMLTextAreaElement, range: [number, number]) => {
        el.focus();
        el.setSelectionRange(range[0], range[1]);
      },
      [start, end] as [number, number],
    );

    const codeEditorButton = button(page, "Code editor");
    await codeEditorButton.focus();
    await codeEditorButton.press("Enter");
    await expect(modeLoading).toBeVisible();
    await expect(busyRegion).toHaveCount(1);
    await expect(button(page, "Plain text")).toBeFocused();

    release();
    await expect(cm).toBeVisible();
    await expect(modeReady).toBeVisible();
    await expect(busyRegion).toHaveCount(0);
    await expect(cm).toBeFocused();

    await page.keyboard.type("updated");
    expect(await readCodeMirrorText(page)).toBe(
      draft.slice(0, start) + "updated" + draft.slice(end),
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  } finally {
    release();
  }
});

test("remembers plain text across roles, reloads and labs without changing progress", async ({
  page,
  browser,
}) => {
  const reference = readFileSync(
    "labs/vanishing-cart/reference.js",
    "utf8",
  ).replaceAll("\r", "");
  await page.goto(devUrl);
  const cm = page.locator(codeMirrorSelector);
  const textarea = page.locator(textareaSelector);
  const credit = page.getByText(/1 of 4 roles/);
  await expect(cm).toBeVisible();

  await button(page, "Plain text").click();
  await textarea.fill(reference);
  await button(page, "Run checks").click();
  await expect(credit).toBeVisible();

  await button(page, "Code editor").click();
  await expect(cm).toBeVisible();
  await button(page, "Plain text").click();
  await expect(textarea).toHaveValue(reference);
  await expect(credit).toBeVisible();

  const expectRestored = async () => {
    await expect(textarea).toBeVisible();
    await expect(cm).toHaveCount(0);
    await expect(textarea).toHaveValue(reference);
    await expect(credit).toBeVisible();
    // A remembered mode must not steal focus from the page heading.
    await expect(page.locator("h1")).toBeFocused();
  };
  const roles = page.getByRole("navigation", { name: "Vanishing cart roles" });
  await roles.getByRole("link", { name: /Tester/ }).click();
  await expect(textarea).toHaveCount(0);
  await roles.getByRole("link", { name: /Developer/ }).click();
  await expectRestored();
  await page.reload();
  await expectRestored();

  const start = reference.indexOf("notebook: 0");
  const end = start + "notebook: 0".length;
  await textarea.evaluate(
    (el: HTMLTextAreaElement, range: [number, number]) => {
      el.focus();
      el.setSelectionRange(range[0], range[1]);
    },
    [start, end] as [number, number],
  );
  await button(page, "Code editor").click();
  await expect(cm).toBeFocused();
  await page.keyboard.type("kept");
  await button(page, "Plain text").click();
  await expect(textarea).toHaveValue(
    reference.slice(0, start) + "kept" + reference.slice(end),
  );

  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Clear lab data").click();
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();
  await page.reload();
  await expect(textarea).toBeVisible();
  await expect(cm).toHaveCount(0);

  await page.goto("/#/lab/coupon-boundary/developer");
  await expect(page.locator("h1")).toContainText("Coupon boundary");
  await expect(textarea).toBeVisible();
  await expect(cm).toHaveCount(0);

  const context = await browser.newContext();
  try {
    const freshPage = await context.newPage();
    await freshPage.goto(devUrl);
    await expect(freshPage.locator(codeMirrorSelector)).toBeVisible();
    await expect(freshPage.locator(textareaSelector)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("keeps the editor usable when preference storage is blocked", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
  });
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto(devUrl);
  const cm = page.locator(codeMirrorSelector);
  const textarea = page.locator(textareaSelector);
  await expect(cm).toBeVisible();

  await button(page, "Plain text").click();
  await textarea.fill("// short draft");
  const roles = page.getByRole("navigation", { name: "Vanishing cart roles" });
  await roles.getByRole("link", { name: /Tester/ }).click();
  await expect(textarea).toHaveCount(0);
  await roles.getByRole("link", { name: /Developer/ }).click();
  await expect(textarea).toHaveValue("// short draft");
  await expect(cm).toHaveCount(0);

  // Nothing could be persisted, so a reload starts from the default again.
  await page.reload();
  await expect(cm).toBeVisible();
  await expect(textarea).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("clearing one lab preserves the editor preference and other lab drafts", async ({
  page,
}) => {
  const cartOriginal = readFileSync(
    "labs/vanishing-cart/original.js",
    "utf8",
  ).replaceAll("\r", "");
  const couponOriginal = readFileSync(
    "labs/coupon-boundary/original.js",
    "utf8",
  ).replaceAll("\r", "");
  const cartDraft = `${cartOriginal}\n// Custom vanishing-cart draft`;
  const couponDraft = `${couponOriginal}\n// Custom coupon-boundary draft`;

  const textarea = page.locator(textareaSelector);
  const cm = page.locator(codeMirrorSelector);

  // Save a custom draft in Vanishing cart with the browser-wide Plain text mode.
  await page.goto(devUrl);
  await button(page, "Plain text").click();
  await expect(textarea).toBeVisible();
  await textarea.fill(cartDraft);

  // Save a separate draft in another lab.
  await page.goto("/#/lab/coupon-boundary/developer");
  await expect(textarea).toBeVisible();
  await textarea.fill(couponDraft);

  // Return to Vanishing cart and clear only that lab's data.
  await page.goto(devUrl);
  await expect(textarea).toHaveValue(cartDraft);
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Clear lab data").click();

  // The current lab's draft resets to its original source.
  await expect(textarea).toHaveValue(cartOriginal);
  await expect(page.getByText(/0 of 4 roles/)).toBeVisible();

  // Reopen Developer to verify the browser-wide Plain text preference survived.
  await page.goto("/#/lab/vanishing-cart/detective");
  await page.goto(devUrl);
  await expect(textarea).toBeVisible();
  await expect(cm).toHaveCount(0);
  await expect(textarea).toHaveValue(cartOriginal);

  // Clearing Vanishing cart must not remove another lab's saved draft.
  await page.goto("/#/lab/coupon-boundary/developer");
  await expect(textarea).toBeVisible();
  await expect(cm).toHaveCount(0);
  await expect(textarea).toHaveValue(couponDraft);
});

test("describes Restore checkpoint only when one is available", async ({
  page,
}) => {
  const help = page.getByText("Restore checkpoint replaces your current draft");
  await page.goto(devUrl);
  await button(page, "Plain text").click();
  await expect(page.locator(textareaSelector)).toBeVisible();
  await expect(help).toHaveCount(0);

  await page.locator(textareaSelector).fill("// my draft");
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Restore original").click();

  await expect(help).toBeVisible();
  await expect(button(page, "Restore checkpoint")).toHaveAccessibleDescription(
    /replaces your current draft.*Run checks again/,
  );
});
