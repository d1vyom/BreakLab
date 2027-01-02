import { expect, test } from "vitest";
import { orderLabels, orderLabs, libraryOrders } from "./libraryOrder";

const labs = [
  { title: "Vanishing cart", id: "vanishing-cart" },
  { title: "coupon boundary", id: "coupon-boundary" },
  { title: "Mixed cart", id: "mixed-cart" },
  { title: "Stale search", id: "stale-search" },
];

test("the recommended order is the order it is given", () => {
  expect(orderLabs(labs, "recommended").map((lab) => lab.id)).toEqual([
    "vanishing-cart",
    "coupon-boundary",
    "mixed-cart",
    "stale-search",
  ]);
});

test("title order sorts A to Z and ignores case", () => {
  expect(orderLabs(labs, "title").map((lab) => lab.title)).toEqual([
    "coupon boundary",
    "Mixed cart",
    "Stale search",
    "Vanishing cart",
  ]);
});
test("title order preserves catalog order when titles differ only by case", () => {
  const caseOnlyLabs = [
    { title: "Alpha", id: "alpha-first" },
    { title: "Beta", id: "beta" },
    { title: "alpha", id: "alpha-second" },
    { title: "ALPHA", id: "alpha-third" },
  ];

  expect(orderLabs(caseOnlyLabs, "title").map((lab) => lab.id)).toEqual([
    "alpha-first",
    "alpha-second",
    "alpha-third",
    "beta",
  ]);
});

test("ordering leaves the input alone", () => {
  const before = labs.map((lab) => lab.id);
  orderLabs(labs, "title");
  expect(labs.map((lab) => lab.id)).toEqual(before);
});

test("every order has a label and the default comes first", () => {
  expect(libraryOrders[0]).toBe("recommended");
  for (const order of libraryOrders) expect(orderLabels[order]).toBeTruthy();
});
