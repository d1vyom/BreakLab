// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { catalog } from "../content";
import { Diff } from "./App";

afterEach(cleanup);

const lf = "function step(state) {\n  const next = state;\n  return next;\n}\n";
const crlf = lf.replaceAll("\n", "\r\n");

function panes(original: string, source: string) {
  const lab = { ...catalog[0], original };
  const { container } = render(<Diff lab={lab} source={source} />);
  return [...container.querySelectorAll("pre")].map((pre) => pre.textContent);
}

test.each([
  ["CRLF original, LF patch", crlf, lf],
  ["LF original, CRLF patch", lf, crlf],
  ["mixed endings", lf.replace("\n", "\r\n"), lf],
])("shows no changes for identical code: %s", (_, original, source) => {
  expect(panes(original, source)).toEqual(["—", "—"]);
});

test("keeps a real edit and its indentation across line endings", () => {
  const edited = lf.replace("  return next;", "    return { ...next };");
  expect(panes(crlf, edited)).toEqual([
    "  return next;",
    "    return { ...next };",
  ]);
});

test("labels the panes for a draft comparison", () => {
  const lab = { ...catalog[0], original: lf };
  const { container } = render(
    <Diff
      lab={lab}
      source={lf.replace("  return next;", "  return { ...next };")}
      labels={["Original code", "Your draft"]}
    />,
  );
  expect(
    [...container.querySelectorAll("span")].map((span) => span.textContent),
  ).toEqual(["Original code", "Your draft"]);
});
