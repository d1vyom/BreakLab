// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { catalog } from "../content";
import { fresh, key, load, save } from ".";
import {
  bookmarksKey,
  createBookmarkExport,
  mergeBookmarks,
  previewBookmarkImport,
  readBookmarkExport,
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

test("bookmark exports contain only known lab IDs and have a separate format", () => {
  const [a, b] = catalog;
  const text = createBookmarkExport(catalog, [a.id, "missing-lab", b.id]);
  expect(JSON.parse(text)).toEqual({
    format: "breaklab-bookmarks",
    version: 1,
    bookmarks: [a.id, b.id],
  });
  expect(readBookmarkExport(text)).toEqual({
    bookmarks: [a.id, b.id],
    duplicates: 0,
  });
  expect(readBookmarkExport(createBookmarkExport(catalog, []))).toEqual({
    bookmarks: [],
    duplicates: 0,
  });
});

test("preview deduplicates known and missing IDs without writing; merge preserves progress and recent bookmarks", () => {
  const [a, b, c] = catalog;
  toggleBookmark(a.id);
  save({ ...fresh(b), visited: 1 });
  const progress = localStorage.getItem(key(b));
  const preview = readBookmarkExport(
    JSON.stringify({
      format: "breaklab-bookmarks",
      version: 1,
      bookmarks: [a.id, b.id, b.id, "missing-lab"],
    }),
  );
  expect(preview.duplicates).toBe(1);
  expect(
    previewBookmarkImport(preview.bookmarks, catalog, loadBookmarks()).map(
      (e) => e.state,
    ),
  ).toEqual(["existing", "new", "unavailable"]);
  expect(loadBookmarks()).toEqual([a.id]);
  toggleBookmark(c.id);
  expect(mergeBookmarks(preview.bookmarks, catalog)).toEqual({
    added: 1,
    result: "saved",
  });
  expect(loadBookmarks()).toEqual([a.id, c.id, b.id]);
  expect(localStorage.getItem(key(b))).toBe(progress);
  expect(mergeBookmarks(preview.bookmarks, catalog).added).toBe(0);
});

test("invalid, oversized and progress files cannot be imported", () => {
  const valid = {
    format: "breaklab-bookmarks",
    version: 1,
    bookmarks: ["coupon-boundary"],
  };
  for (const value of [
    { ...valid, version: 2 },
    { ...valid, format: "breaklab-backup" },
    { ...valid, labs: [] },
    { ...valid, bookmarks: [42] },
    { ...valid, bookmarks: ["INVALID"] },
    { ...valid, bookmarks: Array(1001).fill("a") },
  ])
    expect(() => readBookmarkExport(JSON.stringify(value))).toThrow();
  expect(() => readBookmarkExport("{")).toThrow();
  expect(() => readBookmarkExport(" ".repeat(65537))).toThrow(/too large/);
  expect(loadBookmarks()).toEqual([]);
});

test("merged bookmarks notify subscribers and report session-only storage", () => {
  const { result, unmount } = renderHook(() => useBookmarks());
  const lab = catalog[0];
  try {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    act(() =>
      expect(mergeBookmarks([lab.id], catalog)).toEqual({
        added: 1,
        result: "session-only",
      }),
    );
    expect(result.current).toEqual([lab.id]);
  } finally {
    vi.restoreAllMocks();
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
