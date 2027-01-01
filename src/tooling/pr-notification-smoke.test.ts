import { expect, it } from "vitest";

it("intentionally fails to verify the live CI notification", () => {
  expect(false, "Temporary smoke test. Do not merge this PR.").toBe(true);
});
