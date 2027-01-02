// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import Editor from "./Editor";

afterEach(cleanup);

test("associates CodeMirror content with describedBy while preserving aria-label", () => {
  const { container } = render(
    <>
      <small id="draft-size-indicator">Draft size: 12 / 16384 bytes</small>
      <Editor
        value="// 🧪 café ₹500"
        onChange={() => {}}
        onLimit={() => {}}
        describedBy="draft-size-indicator"
      />
    </>,
  );

  const cmContent = container.querySelector(".cm-content");
  expect(cmContent?.getAttribute("aria-label")).toBe("JavaScript draft");
  expect(cmContent?.getAttribute("aria-describedby")).toBe(
    "draft-size-indicator",
  );
  expect(
    container
      .querySelector("#draft-size-indicator")
      ?.getAttribute("aria-live"),
  ).toBeNull();
});
