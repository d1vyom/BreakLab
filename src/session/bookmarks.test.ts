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

test("the hook retains bookmarks while storage fails and saves them on recovery", () => {
  const { result, unmount } = renderHook(() => useBookmarks());
  const blocked = () => {
    throw new Error("blocked");
  };
  try {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);

    act(() => toggleBookmark("coupon-boundary"));
    expect(loadBookmarks()).toEqual(["coupon-boundary"]);
    expect(result.current).toEqual(["coupon-boundary"]);

    act(() => toggleBookmark("vanishing-cart"));
    expect(loadBookmarks()).toEqual(["coupon-boundary", "vanishing-cart"]);
    expect(result.current).toEqual(["coupon-boundary", "vanishing-cart"]);

    act(() => toggleBookmark("coupon-boundary"));
    expect(loadBookmarks()).toEqual(["vanishing-cart"]);
    expect(result.current).toEqual(["vanishing-cart"]);

    vi.restoreAllMocks();
    expect(localStorage.getItem(bookmarksKey)).toBeNull();

    act(() => toggleBookmark("coupon-boundary"));
    const saved = ["vanishing-cart", "coupon-boundary"];
    expect(localStorage.getItem(bookmarksKey)).toBe(JSON.stringify(saved));
    expect(loadBookmarks()).toEqual(saved);
    expect(result.current).toEqual(saved);

    // Once a save succeeds, reads use persistent storage again.
    localStorage.removeItem(bookmarksKey);
    expect(loadBookmarks()).toEqual([]);
  } finally {
    vi.restoreAllMocks();
    localStorage.clear();
    // Discard any session-only state if an assertion failed.
    window.dispatchEvent(new StorageEvent("storage", { key: bookmarksKey }));
    unmount();
  }
});

test("a saved bookmark stays removed in this tab while writes are blocked", () => {
  toggleBookmark("coupon-boundary");
  const stored = JSON.stringify(["coupon-boundary"]);
  const { result, unmount } = renderHook(() => useBookmarks());
  try {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    act(() => toggleBookmark("coupon-boundary"));
    expect(localStorage.getItem(bookmarksKey)).toBe(stored);
    expect(loadBookmarks()).toEqual([]);
    expect(result.current).toEqual([]);

    // Recovery alone writes nothing, so the old value is still stored.
    vi.restoreAllMocks();
    expect(localStorage.getItem(bookmarksKey)).toBe(stored);
    expect(loadBookmarks()).toEqual([]);

    // The next save that works carries the removal with it.
    act(() => toggleBookmark("vanishing-cart"));
    expect(localStorage.getItem(bookmarksKey)).toBe(
      JSON.stringify(["vanishing-cart"]),
    );
    expect(result.current).toEqual(["vanishing-cart"]);
  } finally {
    vi.restoreAllMocks();
    localStorage.clear();
    // Discard any session-only state if an assertion failed.
    window.dispatchEvent(new StorageEvent("storage", { key: bookmarksKey }));
    unmount();
  }
});
