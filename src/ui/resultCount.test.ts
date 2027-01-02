import { expect, test } from "vitest";
import { resultCountText } from "./resultCount";

test("result summary handles zero, singular and plural", () => {
  expect(resultCountText(0)).toBe("No labs match these filters.");
  expect(resultCountText(1)).toBe("1 lab matches your filters.");
  expect(resultCountText(6)).toBe("6 labs match your filters.");
});
