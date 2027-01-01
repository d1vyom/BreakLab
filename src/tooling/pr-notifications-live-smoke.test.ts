import { expect, it } from "vitest";

it("fails intentionally to verify the live PR notification", () => {
  expect(false, "Temporary smoke test. Do not merge this PR.").toBe(true);
});
