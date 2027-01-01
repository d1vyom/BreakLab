// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { catalog } from "../content";
import { fresh, key, load, save } from ".";
import {
  bookmarksKey,
  loadBookmarks,
  parseBookmarks,
  toggleBookmark,
  useBookmarks,
} from "./bookmarks";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

test("bookmarks are stored apart from lab progress", () => {
  const lab = catalog[0];
  save({ ...fresh(lab), visited: 1 });
  const progress = localStorage.getItem(key(lab));
  toggleBookmark(lab.id);
  expect(loadBookmarks()).toEqual([lab.id]);
  expect(localStorage.getItem(bookmarksKey)).toBe(JSON.stringify([lab.id]));
  expect(localStorage.getItem(key(lab))).toBe(progress);

  // Clearing one lab's data removes its progress keys, not its bookmark.
  localStorage.removeItem(key(lab));
  expect(load(lab)).toEqual(fresh(lab));
  expect(loadBookmarks()).toEqual([lab.id]);

  toggleBookmark(lab.id);
  expect(loadBookmarks()).toEqual([]);
});

test("unusable stored bookmarks read as an empty list", () => {
  for (const raw of ["", "nope", "{}", "5", '"vanishing-cart"'])
    expect(parseBookmarks(raw)).toEqual([]);
  expect(parseBookmarks(null)).toEqual([]);
  expect(parseBookmarks('["a", 3, "b", "a", null]')).toEqual(["a", "b"]);
});

test("the hook follows toggles and keeps working without storage", () => {
  const { result } = renderHook(() => useBookmarks());
  expect(result.current).toEqual([]);
  act(() => toggleBookmark("coupon-boundary"));
  expect(result.current).toEqual(["coupon-boundary"]);
});
