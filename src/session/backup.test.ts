// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cart, catalog } from "../content";
import {
  BACKUP_LIMIT_BYTES,
  createBackup,
  fitsBackupLimit,
  hasProgress,
  readBackup,
  restoreBackup,
  summarizeBackup,
} from "./backup";
import { load, save, SOURCE_LIMIT_BYTES, type Progress } from ".";

const coupon = catalog.find((lab) => lab.id === "coupon-boundary")!;
const labs = [cart, coupon];
const actions = cart.fixtures.find((f) => f.id === "twice")!.actions;
const draft = cart.original + '\n// हिन्दी 😀 "quoted" \\ draft\n';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function work(patch: Partial<Progress> = {}) {
  const p = load(cart);
  save({
    ...p,
    visited: 5,
    lastRole: "tester",
    source: draft,
    traces: { ...p.traces, detective: actions },
    accepted: { actions, field: "cart.notebook", value: "2" },
    earned: { ...p.earned, tester: true, detective: true },
    ...patch,
  });
}
type Ready = Extract<
  ReturnType<typeof readBackup>[number],
  { stored: unknown }
>;
const open = (text: string) => readBackup(text, labs) as Ready[];
const stored = () => JSON.stringify(localStorage);
type Data = Record<string, unknown> & {
  // Tests break single fields, so their values can be anything.
  labs: Record<string, unknown>[];
};
const edit = (text: string, change: (data: Data) => void) => {
  const data = JSON.parse(text);
  change(data);
  return JSON.stringify(data);
};

test("a round trip brings back exactly the same progress", () => {
  work();
  save({ ...load(coupon), cause: coupon.causes[0].id, visited: 9 });
  const before = labs.map(load);
  const file = createBackup(labs);
  localStorage.clear();
  expect(labs.some(hasProgress)).toBe(false);

  const entries = open(file);
  expect(entries.map((e) => e.state)).toEqual(["new", "new"]);
  expect(stored()).toBe("{}");
  expect(restoreBackup(entries)).toBe("saved");
  expect(labs.map(load)).toEqual(before);
  expect(createBackup(labs)).toBe(file);
  expect(open(file).map((e) => e.state)).toEqual(["same", "same"]);
});

test("only the chosen labs are in the file", () => {
  work();
  expect(JSON.parse(createBackup([cart])).labs).toHaveLength(1);
});

test("the limit counts bytes and includes the last one", () => {
  const fits = (text: string) => fitsBackupLimit(new Blob([text]));
  expect(fits("x".repeat(BACKUP_LIMIT_BYTES))).toBe(true);
  expect(fits("x".repeat(BACKUP_LIMIT_BYTES + 1))).toBe(false);
  // Three bytes each, so far under the limit in characters.
  const letters = Math.floor(BACKUP_LIMIT_BYTES / 3);
  expect(fits("ह".repeat(letters))).toBe(true);
  expect(fits("ह".repeat(letters + 1))).toBe(false);
});

test("a selection over the limit fits again with fewer labs", () => {
  const source = "x".repeat(SOURCE_LIMIT_BYTES);
  const many = Array.from({ length: 140 }, (_, i) => {
    const lab = { ...cart, id: "copy-" + i };
    save({ ...load(lab), source });
    return lab;
  });
  const file = (chosen: typeof many) => new Blob([createBackup(chosen)]);
  expect(fitsBackupLimit(file(many))).toBe(false);
  expect(fitsBackupLimit(file(many.slice(0, 70)))).toBe(true);
  expect(readBackup(createBackup(many.slice(0, 70)), many)).toHaveLength(70);
});

test("opening a lab without doing anything is not progress", () => {
  save({ ...load(cart), visited: 7, lastRole: "reviewer" });
  expect(hasProgress(cart)).toBe(false);
  save({ ...load(cart), source: draft });
  expect(hasProgress(cart)).toBe(true);
});

test("another revision and an unknown lab are listed without a record to restore", () => {
  work();
  save({ ...load(coupon), cause: coupon.causes[0].id });
  const file = edit(createBackup(labs), (data) => {
    data.labs[1].revision = coupon.revision + 1;
    data.labs.push({ id: "future-lab", revision: 1 });
  });
  const entries = readBackup(file, labs);
  expect(entries.map((e) => e.state)).toEqual(["same", "revision", "unknown"]);
  expect(entries[1]).not.toHaveProperty("progress");
  expect(entries[2]).toEqual({ id: "future-lab", state: "unknown" });
});

test("every shortened file is refused", () => {
  work();
  const file = createBackup([cart]).trimEnd();
  const before = stored();
  for (let length = 0; length < file.length; length++)
    expect(() => open(file.slice(0, length))).toThrow("incomplete");
  expect(stored()).toBe(before);
});

test.each<[string, string, (data: Data) => void]>([
  ["another format", "not a BreakLab backup", (d) => (d.format = "other")],
  ["a later version", "version", (d) => (d.version = 2)],
  ["no labs", "incomplete or damaged", (d) => (d.labs = [])],
  [
    "a missing list",
    "incomplete or damaged",
    (d) => Reflect.deleteProperty(d, "labs"),
  ],
  ["a repeated lab", "twice", (d) => d.labs.push(d.labs[0])],
  ["a missing field", "damaged", (d) => delete d.labs[0].traces],
  ["an extra field", "damaged", (d) => (d.labs[0].extra = 1)],
  [
    "an unknown event",
    "damaged",
    (d) =>
      (d.labs[0].traces = { ...load(cart).traces, tester: [{ type: "x" }] }),
  ],
  ["an unknown cause", "damaged", (d) => (d.labs[0].cause = "x")],
  ["an unknown patch", "damaged", (d) => (d.labs[0].candidate = "x")],
  [
    "a draft test that needs repair",
    "damaged",
    (d) => (d.labs[0].test = { ...load(cart).test, field: "x" }),
  ],
  ["credit without a test", "damaged", (d) => (d.labs[0].accepted = null)],
  [
    "a draft over the limit",
    "damaged",
    (d) => (d.labs[0].source = "x".repeat(16385)),
  ],
])("refuses the whole file with %s", (_, message, change) => {
  work();
  save({ ...load(coupon), cause: coupon.causes[0].id });
  const file = edit(createBackup(labs), change);
  localStorage.clear();
  expect(() => open(file)).toThrow(message);
  expect(stored()).toBe("{}");
});

test.each(["null", "[]", "1", '"text"', "{}"])(
  "refuses JSON that is not a backup: %s",
  (text) => expect(() => open(text)).toThrow("not a BreakLab backup"),
);

test("conflicting progress is reported and kept until it is replaced", () => {
  work();
  const file = createBackup([cart]);
  const mine = cart.original + "\n// mine\n";
  work({ source: mine });
  const before = stored();
  const [entry] = open(file);
  expect(entry.state).toBe("conflict");
  expect(entry.current.source).toBe(mine);
  expect(entry.progress.source).toBe(draft);
  expect(stored()).toBe(before);
  restoreBackup([entry]);
  expect(load(cart).source).toBe(draft);
});

test("a change after the preview stops every write", () => {
  work();
  save({ ...load(coupon), cause: coupon.causes[0].id });
  const file = createBackup(labs);
  localStorage.clear();
  const entries = open(file);
  save({ ...load(coupon), cause: coupon.causes[1].id });
  const before = stored();
  expect(restoreBackup(entries)).toBe("changed");
  expect(stored()).toBe(before);
});

test("both labs stay readable when only the first restore write fits", () => {
  work();
  const cartOnly = stored();
  save({ ...load(coupon), cause: coupon.causes[0].id });
  const before = labs.map(load);
  const file = createBackup(labs);
  localStorage.clear();
  const entries = open(file);

  const write = localStorage.setItem.bind(localStorage);
  const storage = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementationOnce(write)
    .mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
  try {
    expect(restoreBackup(entries)).toBe("session-only");
    expect(labs.map(load)).toEqual(before);
    expect(stored()).toBe(cartOnly);
  } finally {
    storage.mockRestore();
    // A successful write clears the tab fallback that localStorage.clear() misses.
    save(load(coupon));
  }
});

test("a full browser storage is reported", () => {
  work();
  const entries = (() => {
    const file = createBackup([cart]);
    localStorage.clear();
    return open(file);
  })();
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  expect(restoreBackup(entries)).toBe("session-only");
  expect(load(cart).source).toBe(draft);
  full.mockRestore();
  // A later save reaches storage again.
  expect(save(load(cart))).toBe(true);
});

test("the preview summary counts usable, unavailable and matching labs", () => {
  work();
  save({ ...load(coupon), cause: coupon.causes[0].id });
  const third = catalog.find(
    (lab) => lab.id !== cart.id && lab.id !== coupon.id,
  )!;
  const file = edit(createBackup([cart, coupon]), (data) => {
    data.labs[1].revision = coupon.revision + 1;
    data.labs.push({ id: "future-lab", revision: 1 });
    data.labs.push({ ...JSON.parse(JSON.stringify(load(third))) });
  });
  const entries = readBackup(file, catalog);
  expect(entries.map((e) => e.state)).toEqual([
    "same",
    "revision",
    "unknown",
    "new",
  ]);
  expect(summarizeBackup(entries)).toEqual({
    usable: 1,
    unavailable: 2,
    matching: 1,
  });
  expect(summarizeBackup([])).toEqual({
    usable: 0,
    unavailable: 0,
    matching: 0,
  });

  // Different progress here makes the cart lab replaceable, so it is usable.
  save({ ...load(cart), source: draft + "// changed here\n" });
  const conflict = readBackup(file, catalog);
  expect(conflict[0].state).toBe("conflict");
  expect(summarizeBackup(conflict)).toEqual({
    usable: 2,
    unavailable: 2,
    matching: 0,
  });
});

test.each<[string, Partial<Progress>]>([
  ["last role", { lastRole: "reviewer" }],
  ["visit time", { visited: 99 }],
])(
  "restores when only the %s changed after the preview",
  (_, metadata) => {
    work();
    const file = createBackup([cart]);
    work({ source: cart.original + "\n// mine\n" });
    const entries = open(file);
    save({ ...load(cart), ...metadata });

    expect(restoreBackup(entries)).toBe("saved");
    expect(load(cart)).toEqual(entries[0].progress);
  },
);

test("a draft edit alongside new visit metadata still blocks the restore", () => {
  work();
  const file = createBackup([cart]);
  work({ source: cart.original + "\n// mine\n" });
  const entries = open(file);
  save({
    ...load(cart),
    lastRole: "reviewer",
    visited: 99,
    source: cart.original + "\n// newer\n",
  });
  const before = stored();

  expect(restoreBackup(entries)).toBe("changed");
  expect(stored()).toBe(before);
});
