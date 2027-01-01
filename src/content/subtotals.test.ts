import { expect, test } from "vitest";
import { files, id } from "../../tests/paise-lab";
import { audit } from "../grading";
import { checkTest } from "../grading/roles";
import { execute } from "../runner/engine";
import {
  catalog,
  decodeCatalog,
  formatObserved,
  validateLab,
  validateState,
} from "./index";

const [lab] = decodeCatalog(files);
const listed = "expected one of 49999|50000|50001|50199";

type Path = (string | number)[];
function edit(name: string, path: Path, value: unknown) {
  const file = `labs/${id}/${name}`;
  const root: unknown = JSON.parse(files[file]);
  const parent = path
    .slice(0, -1)
    .reduce((node, key) => (node as Record<string, unknown>)[key], root);
  (parent as Record<string, unknown>)[path.at(-1)!] = value;
  return { ...files, [file]: JSON.stringify(root) };
}

test("a receipt lab with its own amounts decodes and passes the audit", async () => {
  expect(lab.view.subtotals).toEqual([49999, 50000, 50001, 50199]);
  await audit(lab);
});

test.each<[string, string, Path, unknown, string]>([
  [
    "a start amount outside the list",
    "view.json",
    ["initial", "subtotal"],
    49900,
    `initial.subtotal: Invalid option: ${listed}`,
  ],
  [
    "a button outside the list",
    "view.json",
    ["controls", 0, "action", "value"],
    49900,
    `controls[0].action.value: Invalid option: ${listed}`,
  ],
  [
    "a snapshot outside the list",
    "fixtures.json",
    [0, "expected", 2, "subtotal"],
    50100,
    `[0].expected[2].subtotal: Invalid option: ${listed}`,
  ],
  [
    "a discount above the largest amount",
    "fixtures.json",
    [0, "expected", 2, "discount"],
    50200,
    "[0].expected[2].discount: Too big: expected number to be <=50199",
  ],
  [
    "a single amount",
    "view.json",
    ["subtotals"],
    [50000],
    "subtotals: Too small: expected array to have >=2 items",
  ],
  [
    "an eleventh amount",
    "view.json",
    ["subtotals"],
    Array.from({ length: 11 }, (_, i) => 50000 + i),
    "subtotals: Too big: expected array to have <=10 items",
  ],
  [
    "a repeated amount",
    "view.json",
    ["subtotals"],
    [49999, 50000, 49999],
    "subtotals[2]: Duplicate amount 49999",
  ],
  [
    "an amount in rupees",
    "view.json",
    ["subtotals"],
    [499.99, 500],
    "subtotals[0]: Invalid input: expected int, received number",
  ],
  [
    "a zero amount",
    "view.json",
    ["subtotals"],
    [0, 50000],
    "subtotals[0]: Too small: expected number to be >0",
  ],
  [
    "a negative amount",
    "view.json",
    ["subtotals"],
    [50000, -50000],
    "subtotals[1]: Too small: expected number to be >0",
  ],
  [
    "an amount above ₹1,00,000",
    "view.json",
    ["subtotals"],
    [50000, 10_000_001],
    "subtotals[1]: Too big: expected number to be <=10000000",
  ],
])("%s is refused", (_, name, path, value, expected) => {
  expect(() => decodeCatalog(edit(name, path, value))).toThrow(
    new Error(`labs/${id}/${name}: ${expected}`),
  );
});

test("two and ten amounts are fine, from one paisa to ₹1,00,000", () => {
  const two = structuredClone(lab);
  two.view.subtotals = [49999, 50199];
  two.view.controls = two.view.controls.filter(
    ({ action }) => action.value !== 50000 && action.value !== 50001,
  );
  two.fixtures = two.fixtures.filter((f) => f.id !== "over");
  expect(validateLab(two).view.subtotals).toEqual([49999, 50199]);

  const ten = [...lab.view.subtotals!, 1, 2, 3, 4, 5, 10_000_000];
  const [wide] = decodeCatalog(edit("view.json", ["subtotals"], ten));
  expect(wide.view.subtotals).toEqual(ten);
});

test.each(["shop", "search"])("a %s lab cannot list amounts", (kind) => {
  const other = structuredClone(catalog.find((l) => l.view.kind === kind)!);
  other.view.subtotals = [49999, 50000];
  expect(() => validateLab(other)).toThrow(
    expect.objectContaining({
      issues: [
        expect.objectContaining({
          path: ["view", "subtotals"],
          message: "Only receipt labs have subtotals",
        }),
      ],
    }),
  );
});

test("a receipt lab without a list keeps ₹499, ₹500 and ₹501", () => {
  const coupon = catalog.find((l) => l.id === "coupon-boundary")!;
  expect(coupon.view.subtotals).toBeUndefined();
  const check = (subtotal: number, discount = 0) => {
    return () => validateState(coupon, { subtotal, code: "", discount });
  };
  for (const amount of [49900, 50000, 50100])
    expect(check(amount)).not.toThrow();
  for (const amount of [49999, 50001, 50199]) expect(check(amount)).toThrow();
  expect(check(50000, 50100)).not.toThrow();
  expect(check(50000, 50101)).toThrow();
});

test("only rupees with paise get decimals", () => {
  expect([0, 499, 499.1, 499.99, 0.01, "cat #2"].map(formatObserved)).toEqual([
    "0",
    "499",
    "499.10",
    "499.99",
    "0.01",
    '"cat #2"',
  ]);
});

test.each(["50.20", "50.2"])(
  "the Tester takes %s for 5020 paise",
  async (value) => {
    const { actions } = lab.fixtures.find((f) => f.id === lab.example)!;
    const verdict = await checkTest(
      lab,
      { actions, field: "discount", value },
      new AbortController().signal,
      execute,
    );
    expect(verdict).toMatchObject({
      passed: true,
      message: "Original ₹50.10, reference ₹50.20. Regression caught.",
    });
  },
);
