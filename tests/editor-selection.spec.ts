import { test, expect, type Page } from "@playwright/test";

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
        if (remaining === 0) return { node: line, offset: line.childNodes.length };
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
  await button(page, "Hint 1 of 3").focus();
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
  await button(page, "Hint 1 of 3").focus();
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
  const loading = page.getByText("Loading editor…");
  await expect(loading).toBeVisible();

  try {
    // Switch to plain text before CodeMirror loads and set a mid-file selection.
    await button(page, "Plain text").click();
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
    await button(page, "Plain text").click();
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
    const hint = button(page, "Hint 1 of 3");
    await hint.focus();
    await expect(hint).toBeFocused();

    release();
    await expect(cm).toBeVisible();
    await expect(hint).toBeFocused();
    await expect(cm).not.toBeFocused();

    // The selection was still restored inside CodeMirror.
    await button(page, "Plain text").click();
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
