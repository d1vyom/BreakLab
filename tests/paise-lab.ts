// A receipt lab with its own subtotal amounts, and a bug that only an amount
// with paise can show. The unit tests decode and audit it. The browser tests
// add it to the catalog on the dev server.
export const id = "lost-paise";

const manifest = {
  id,
  revision: 1,
  author: { name: "Kukzze", url: "https://github.com/Kukzze" },
  title: "The lost paise",
  difficulty: "Easy",
  concept: "Rounding",
  report:
    "SAVE10 promises 10% off orders of ₹500 or more, to the nearest paisa. Why is it ₹50.10 off ₹501.99 and not ₹50.20?",
  hints: [
    "Compare the discount at ₹500, ₹500.01 and ₹501.99.",
    "10% of 50199 paise is 5019.9 paise. The nearest paisa is 5020.",
    "Look at what happens to the paise before the 10% is taken.",
  ],
  causes: [
    { id: "threshold", label: "The minimum order check excludes ₹500." },
    { id: "dropped", label: "The paise are dropped before taking 10%." },
    { id: "stale", label: "An earlier discount is never cleared." },
  ],
  cause: "dropped",
  reasons: [
    { id: "exact", label: "Every discount is 10% to the nearest paisa." },
    { id: "early", label: "An order one paisa short of ₹500 gets a discount." },
  ],
  target: { action: "apply", fields: ["discount"] },
  example: "paise",
  debrief: "Take 10% of the paise, then round once to whole paise.",
};

const view = {
  kind: "receipt",
  subtotals: [49999, 50000, 50001, 50199],
  initial: { subtotal: 49999, code: "", discount: 0 },
  fields: [{ path: "discount", label: "Discount", format: "rupees" }],
  controls: [
    { label: "₹499.99", action: { type: "subtotal", value: 49999 } },
    { label: "₹500", action: { type: "subtotal", value: 50000 } },
    { label: "₹500.01", action: { type: "subtotal", value: 50001 } },
    { label: "₹501.99", action: { type: "subtotal", value: 50199 } },
    { label: "SAVE10", action: { type: "code", value: "SAVE10" } },
    { label: "Apply", action: { type: "apply" } },
  ],
};

const candidates = [
  {
    id: "rounded",
    title: "Patch A · Compare in rupees",
    approve: false,
    reason: "early",
    pitfall: "₹499.99 rounds up to ₹500 before the comparison.",
  },
  {
    id: "integer",
    title: "Patch B · Add half, then round down",
    approve: true,
    reason: "exact",
    pitfall: "For whole paise this gives the same result as Math.round.",
  },
];

const fixtures = [
  {
    id: "paise",
    title: "10% of ₹501.99",
    actions: [
      { type: "subtotal", value: 50199 },
      { type: "code", value: "SAVE10" },
      { type: "apply" },
    ],
    expected: [
      { subtotal: 50199, code: "", discount: 0 },
      { subtotal: 50199, code: "SAVE10", discount: 0 },
      { subtotal: 50199, code: "SAVE10", discount: 5020 },
    ],
    outcomes: {
      original: { step: 3, path: "discount", value: 5010 },
      rounded: "pass",
      integer: "pass",
    },
  },
  {
    id: "short",
    title: "One paisa short of ₹500",
    actions: [{ type: "code", value: "SAVE10" }, { type: "apply" }],
    expected: [
      { subtotal: 49999, code: "SAVE10", discount: 0 },
      { subtotal: 49999, code: "SAVE10", discount: 0 },
    ],
    outcomes: {
      original: "pass",
      rounded: { step: 2, path: "discount", value: 5000 },
      integer: "pass",
    },
  },
  {
    id: "over",
    title: "One paisa over ₹500, then exactly ₹500",
    actions: [
      { type: "code", value: "SAVE10" },
      { type: "subtotal", value: 50001 },
      { type: "apply" },
      { type: "subtotal", value: 50000 },
      { type: "apply" },
    ],
    expected: [
      { subtotal: 49999, code: "SAVE10", discount: 0 },
      { subtotal: 50001, code: "SAVE10", discount: 0 },
      { subtotal: 50001, code: "SAVE10", discount: 5000 },
      { subtotal: 50000, code: "SAVE10", discount: 0 },
      { subtotal: 50000, code: "SAVE10", discount: 5000 },
    ],
    outcomes: { original: "pass", rounded: "pass", integer: "pass" },
  },
];

const step = (enough: string, discount: string) => `
function step(state, action) {
  if (action.type === "subtotal")
    return { ...state, subtotal: action.value, discount: 0 };
  if (action.type === "code")
    return { ...state, code: action.value, discount: 0 };
  const eligible = state.code === "SAVE10" && ${enough};
  return { ...state, discount: eligible ? ${discount} : 0 };
}`;

export const files: Record<string, string> = {
  [`labs/${id}/manifest.json`]: JSON.stringify(manifest),
  [`labs/${id}/view.json`]: JSON.stringify(view),
  [`labs/${id}/candidates.json`]: JSON.stringify(candidates),
  [`labs/${id}/fixtures.json`]: JSON.stringify(fixtures),
  [`labs/${id}/original.js`]: step(
    "state.subtotal >= 50000",
    "Math.floor(state.subtotal / 100) * 10",
  ),
  [`labs/${id}/reference.js`]: step(
    "state.subtotal >= 50000",
    "Math.round(state.subtotal / 10)",
  ),
  [`labs/${id}/rounded.js`]: step(
    "Math.round(state.subtotal / 100) >= 500",
    "Math.round(state.subtotal / 10)",
  ),
  [`labs/${id}/integer.js`]: step(
    "state.subtotal >= 50000",
    "Math.floor((state.subtotal + 5) / 10)",
  ),
};
