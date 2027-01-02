import { expect, test } from "vitest";
import { audit } from "../grading";
import { execute, type State } from "../runner/engine";
import {
  catalog,
  cart,
  controls,
  observe,
  same,
  validateActions,
  validateLab,
  validateState,
  type Lab,
} from "./index";

test("discovered cart restores two copies and exposes the seeded patch", () => {
  expect(catalog.map((l) => l.id)).toContain("vanishing-cart");
  const example = cart.fixtures.find((f) => f.id === cart.example)!;
  expect(observe(cart, example.expected.at(-1)!)).toEqual({
    "cart.notebook": 2,
    "cart.pencil": 0,
  });
  expect(example.outcomes.seed).toEqual({
    step: 3,
    path: "cart.notebook",
    value: 1,
  });
});
for (const lab of catalog) {
  test(`audit lab ${lab.id}`, async () => {
    await audit(lab);
  });
}
for (const lab of catalog) {
  test(`replays ${lab.id} deterministically across all fixtures and variants`, async () => {
    const variants = [
      { id: "reference", source: lab.reference },
      { id: "original", source: lab.original },
      ...lab.candidates,
    ];
    for (const fixture of lab.fixtures) {
      for (const variant of variants) {
        const where = [lab.id, fixture.id, variant.id].join("/");
        const first = await execute(
          variant.source,
          lab.view.initial,
          fixture.actions,
        );
        const replay = await execute(
          variant.source,
          structuredClone(lab.view.initial),
          structuredClone(fixture.actions),
        );
        expect(first, `${where} snapshot count`).toHaveLength(
          fixture.actions.length,
        );
        expect(replay, `${where} deterministic replay`).toEqual(first);
      }
    }
  });
}
const credit = {
  name: "Riya Sen",
  url: "https://github.com/riya-sen",
  role: "Reviewer",
};
test("accepts optional additional credits and keeps single-author labs valid", () => {
  expect(cart.credits).toBeUndefined();
  const credits = [
    credit,
    {
      name: "Arun Rao",
      url: "https://github.com/arunrao",
      role: "Co-author",
    },
    {
      name: "Mina Patel",
      url: "https://github.com/mina-patel",
      role: "Editor",
    },
  ];
  expect(validateLab({ ...structuredClone(cart), credits }).credits).toEqual(
    credits,
  );
});
test.each<[string, unknown, (string | number)[]]>([
  [
    "an invalid profile host",
    [{ ...credit, url: "https://example.com/riya" }],
    ["credits", 0, "url"],
  ],
  [
    "an insecure profile URL",
    [{ ...credit, url: "http://github.com/riya-sen" }],
    ["credits", 0, "url"],
  ],
  [
    "an extra profile path",
    [{ ...credit, url: "https://github.com/riya-sen/repo" }],
    ["credits", 0, "url"],
  ],
  ["an unknown role", [{ ...credit, role: "Maintainer" }], ["credits", 0, "role"]],
  ["an empty display name", [{ ...credit, name: "   " }], ["credits", 0, "name"]],
  [
    "an oversized display name",
    [{ ...credit, name: "x".repeat(121) }],
    ["credits", 0, "name"],
  ],
  [
    "an extra credit field",
    [{ ...credit, email: "riya@example.com" }],
    ["credits", 0],
  ],
  [
    "a duplicate profile URL",
    [
      credit,
      { ...credit, name: "Another Name", url: "https://github.com/RIYA-SEN" },
    ],
    ["credits", 1, "url"],
  ],
  [
    "a credit matching the primary author",
    [{ ...credit, url: cart.author.url }],
    ["credits", 0, "url"],
  ],
  [
    "an excessive number of credits",
    Array.from({ length: 6 }, (_, i) => ({
      ...credit,
      url: "https://github.com/person" + i,
    })),
    ["credits"],
  ],
])("rejects credits with %s", (_, credits, path) => {
  expect(() => validateLab({ ...structuredClone(cart), credits })).toThrow(
    expect.objectContaining({
      issues: expect.arrayContaining([expect.objectContaining({ path })]),
    }),
  );
});
test("only defined actions and complete bounded states are valid", () => {
  expect(controls(cart, [])).toContainEqual({
    label: "Add notebook",
    action: { type: "add", sku: "notebook" },
  });
  expect(() =>
    validateActions(cart, [{ type: "add", sku: "other" }]),
  ).toThrow();
  expect(() =>
    validateActions(cart, Array(21).fill({ type: "reload" })),
  ).toThrow();
  expect(() =>
    validateState(cart, {
      ...cart.view.initial,
      saved: { notebook: -1, pencil: 0 },
    }),
  ).toThrow();
  expect(() =>
    validateState(cart, { ...cart.view.initial, extra: 0 }),
  ).toThrow();
  expect(same({ b: 1, a: 2 }, { a: 2, b: 1 })).toBe(true);
});
test.each([
  ["trimmed label", " Add notebook ", { type: "add", sku: "pencil" }, "label"],
  [
    "identical control",
    "Add notebook",
    { type: "add", sku: "notebook" },
    "label",
  ],
  ["same action", "Another button", { type: "add", sku: "notebook" }, "action"],
  [
    "reordered keys",
    "Another button",
    { sku: "notebook", type: "add" },
    "action",
  ],
] as const)("rejects duplicate controls: %s", (_, label, action, field) => {
  const lab = structuredClone(cart);
  lab.view.controls[1] = { label, action };
  expect(() => validateLab(lab)).toThrow(
    expect.objectContaining({
      issues: [
        expect.objectContaining({
          path: ["view", "controls", 1, field],
          message:
            field === "label"
              ? 'Duplicate control label "Add notebook"'
              : 'Duplicate control action matching "Add notebook"',
        }),
      ],
    }),
  );
});

test.each(["shop", "receipt", "search"] as const)(
  "accepts distinct %s controls sharing an action type",
  (kind) => {
    const lab = structuredClone(catalog.find((l) => l.view.kind === kind)!);
    expect(validateLab(lab).view.controls).toEqual(lab.view.controls);
  },
);

test("repeated searches generate separate delivery controls", () => {
  const lab = validateLab(
    structuredClone(catalog.find((l) => l.view.kind === "search")!),
  );
  expect(controls(lab, []).filter((c) => c.action.type === "search")).toEqual([
    { label: "Search ca", action: { type: "search", query: "ca", id: 1 } },
    { label: "Search cat", action: { type: "search", query: "cat", id: 1 } },
  ]);
  const trace = [
    { type: "search", query: "ca", id: 1 },
    { type: "search", query: "ca", id: 2 },
  ];
  expect(
    controls(lab, trace.slice(0, 1)).filter((c) => c.action.type === "search"),
  ).toEqual([
    { label: "Search ca", action: { type: "search", query: "ca", id: 2 } },
    { label: "Search cat", action: { type: "search", query: "cat", id: 2 } },
  ]);
  expect(
    controls(lab, trace).filter((c) => c.action.type === "deliver"),
  ).toEqual([
    { label: "Deliver ca #1", action: { type: "deliver", id: 1 } },
    { label: "Deliver ca #2", action: { type: "deliver", id: 2 } },
  ]);
});

test("rejects unknown or unoffered search delivery IDs", () => {
  const lab = validateLab(
    structuredClone(catalog.find((l) => l.view.kind === "search")!),
  );
  expect(() => validateActions(lab, [{ type: "deliver", id: 1 }])).toThrow(
    /^Invalid event 1$/,
  );
  expect(() =>
    validateActions(lab, [
      { type: "search", query: "ca", id: 1 },
      { type: "deliver", id: 2 },
    ]),
  ).toThrow(/^Invalid event 2$/);
});

test("rejects delivering the same search ID twice", () => {
  const lab = validateLab(
    structuredClone(catalog.find((l) => l.view.kind === "search")!),
  );
  expect(() =>
    validateActions(lab, [
      { type: "search", query: "ca", id: 1 },
      { type: "deliver", id: 1 },
      { type: "deliver", id: 1 },
    ]),
  ).toThrow(/^Invalid event 3$/);
});

test("keeps pending search deliveries valid after clear", () => {
  const lab = validateLab(
    structuredClone(catalog.find((l) => l.view.kind === "search")!),
  );
  const trace: State[] = [
    { type: "search", query: "ca", id: 1 },
    { type: "clear" },
  ];
  expect(
    controls(lab, trace).filter((c) => c.action.type === "deliver"),
  ).toEqual([{ label: "Deliver ca #1", action: { type: "deliver", id: 1 } }]);
  expect(() =>
    validateActions(lab, [...trace, { type: "deliver", id: 1 }]),
  ).not.toThrow();
});

test("returns no controls after reaching the 20-action limit", () => {
  const lab = validateLab(
    structuredClone(catalog.find((l) => l.view.kind === "search")!),
  );
  const nineteen = Array.from({ length: 19 }, (_, i) => ({
    type: "search",
    query: "ca",
    id: i + 1,
  }));
  expect(
    controls(lab, nineteen).filter((c) => c.action.type === "search"),
  ).toEqual([
    { label: "Search ca", action: { type: "search", query: "ca", id: 20 } },
    { label: "Search cat", action: { type: "search", query: "cat", id: 20 } },
  ]);
  const twenty = [...nineteen, { type: "search", query: "ca", id: 20 }];
  expect(() => validateActions(lab, twenty)).not.toThrow();
  expect(controls(lab, twenty)).toEqual([]);
  const twentyOne = [...twenty, { type: "search", query: "ca", id: 21 }];
  expect(() => validateActions(lab, twentyOne)).toThrow(
    /^Invalid trace length$/,
  );
});

test("invalid author data fails closed", () => {
  for (const lab of [
    { ...cart, id: "../cart" },
    {
      ...cart,
      author: { name: "Bad", url: "https://github.com.evil.test/foo" },
    },
    { ...cart, causes: cart.causes.map(() => cart.causes[0]) },
    { ...cart, fixtures: [...cart.fixtures, cart.fixtures[0]] },
    {
      ...cart,
      view: {
        ...cart.view,
        controls: [{ label: "Unknown", action: { type: "launch" } }],
      },
    },
    { ...cart, target: { action: "reload", fields: ["saved.notebook"] } },
    { ...cart, candidates: [{ ...cart.candidates[0], reason: "missing" }] },
    {
      ...cart,
      fixtures: cart.fixtures.map((f) => ({
        ...f,
        outcomes: { ...f.outcomes, seed: "pass" },
      })),
    },
  ])
    expect(() => validateLab(lab)).toThrow();
});
test.each<[string, (lab: Lab) => void, string]>([
  [
    "duplicate visible field paths",
    (lab) => {
      lab.view.fields.push(structuredClone(lab.view.fields[0]));
    },
    "Duplicate ID or field",
  ],
  [
    "duplicate target fields",
    (lab) => {
      lab.target.fields = [lab.target.fields[0], lab.target.fields[0]];
    },
    "Duplicate ID or field",
  ],
  [
    "unknown target action",
    (lab) => {
      lab.target.action = "launch";
    },
    "Unknown target",
  ],
  [
    "missing failing example",
    (lab) => {
      lab.example = "missing";
    },
    "Missing example",
  ],
  [
    "missing passing control",
    (lab) => {
      for (const fixture of lab.fixtures) {
        if (fixture.outcomes.original === "pass") {
          fixture.outcomes.original = {
            step: 1,
            path: "cart.notebook",
            value: 0,
          };
        }
      }
    },
    "Missing control",
  ],
  [
    "duplicate reason IDs",
    (lab) => {
      lab.reasons[1].id = lab.reasons[0].id;
    },
    "Duplicate ID or field",
  ],
  [
    "duplicate candidate IDs",
    (lab) => {
      lab.candidates.push(structuredClone(lab.candidates[0]));
    },
    "Duplicate ID or field",
  ],
])("rejects lab validation invariant: %s", (_, mutate, expected) => {
  const lab = structuredClone(cart);
  mutate(lab);
  expect(() => validateLab(lab)).toThrow(new RegExp(`^${expected}$`));
});
test("a mismatch elsewhere or at another step cannot prove a counterexample", async () => {
  for (const override of [{ step: 2 }, { value: 0 }, { path: "cart.pencil" }]) {
    const copy = structuredClone(cart);
    copy.fixtures.find((f) => f.id === copy.example)!.outcomes.seed = {
      step: 3,
      path: "cart.notebook",
      value: 1,
      ...override,
    };
    await expect(audit(copy)).rejects.toThrow();
  }
});
test("intermediate states are checked even if the final state matches", async () => {
  const copy = structuredClone(cart);
  copy.fixtures.find((f) => f.id === copy.example)!.expected[0].saved = {
    notebook: 0,
    pencil: 0,
  };
  await expect(audit(copy)).rejects.toThrow();
});

test("shop removal is opt-in for each supported SKU", () => {
  const lab = structuredClone(cart);
  for (const sku of ["notebook", "pencil"]) {
    const action = { type: "remove", sku };
    expect(() => validateActions(cart, [action])).toThrow();
    lab.view.controls.push({ label: "Remove " + sku, action });
    validateActions(validateLab(lab), [action]);
  }
});

test.each<Record<string, string | number>>([
  { type: "remove" },
  { type: "remove", sku: "eraser" },
  { type: "remove", sku: "pencil", count: 2 },
])("rejects malformed removal %j", (action) => {
  const lab = structuredClone(cart);
  lab.view.controls.push({ label: "Remove", action });
  expect(() => validateLab(lab)).toThrow();
});

test("rejects contradictory expected snapshots for identical fixture sequences regardless of key order", async () => {
  const lab = structuredClone(cart);
  const base = lab.fixtures.find((f) => f.id === lab.example)!;
  const clone = structuredClone(base);
  clone.id = "duplicate-conflict";
  clone.title = "Duplicate conflict";
  clone.actions = clone.actions.map((action) =>
    Object.fromEntries(Object.entries(action).reverse()),
  );
  const cartState = clone.expected[1].cart as {
    notebook: number;
    pencil: number;
  };
  clone.expected[1] = {
    ...clone.expected[1],
    cart: {
      pencil: cartState.pencil,
      notebook: cartState.notebook + 1,
    },
  };
  lab.fixtures.push(clone);
  const index = lab.fixtures.length - 1;

  expect(() => validateLab(lab)).toThrow(
    expect.objectContaining({
      issues: expect.arrayContaining([
        expect.objectContaining({
          path: ["fixtures", index, "expected", 1],
          message: expect.stringMatching(
            new RegExp(`${base.id}.*event 2.*${clone.id}`),
          ),
        }),
      ]),
    }),
  );
  await expect(audit(lab)).rejects.toThrow(
    new RegExp(`${base.id}.*event 2.*${clone.id}`),
  );
});

test.each(["branch", "shorter", "longer"])(
  "rejects the earliest conflicting shared prefix (%s)",
  async (shape) => {
    const lab = structuredClone(cart);
    const base = lab.fixtures.find((f) => f.id === lab.example)!;
    const clone = structuredClone(base);
    clone.id = "prefix-conflict";
    clone.title = "Prefix conflict";
    if (shape === "branch") clone.actions[2] = { type: "clear" };
    if (shape === "shorter") {
      clone.actions.pop();
      clone.expected.pop();
      clone.outcomes = { original: "pass", seed: "pass" };
    }
    if (shape === "longer") {
      clone.actions.push({ type: "reload" });
      clone.expected.push(structuredClone(clone.expected[2]));
    }
    clone.actions = clone.actions.map((action) =>
      Object.fromEntries(Object.entries(action).reverse()),
    );
    for (const state of clone.expected)
      (state.cart as { notebook: number }).notebook += 1;
    lab.fixtures.push(clone);
    const message = new RegExp(`${base.id}.*event 1.*${clone.id}`);
    expect(() => validateLab(lab)).toThrow(message);
    await expect(audit(lab)).rejects.toThrow(message);
  },
);

test("allows matching prefixes and stops comparing after actions diverge", () => {
  const lab = structuredClone(cart);
  const base = lab.fixtures.find((f) => f.id === lab.example)!;
  const clone = structuredClone(base);
  clone.id = "prefix-compatible";
  clone.title = "Prefix compatible";
  clone.actions[1] = { type: "clear" };
  // The next reload reconverges, but its history is now different.
  for (const state of clone.expected.slice(1))
    (state.cart as { notebook: number }).notebook = 0;
  lab.fixtures.push(clone);
  expect(() => validateLab(lab)).not.toThrow();
});

test("allows compatible duplicate fixture sequences with reordered JSON keys", () => {
  const lab = structuredClone(cart);
  const base = lab.fixtures.find((f) => f.id === lab.example)!;
  const clone = structuredClone(base);
  clone.id = "duplicate-compatible";
  clone.title = "Duplicate compatible";
  clone.actions = clone.actions.map((action) =>
    Object.fromEntries(Object.entries(action).reverse()),
  );
  clone.expected = clone.expected.map((state) =>
    Object.fromEntries(
      Object.entries(state)
        .reverse()
        .map(([k, v]) => [
          k,
          v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(Object.entries(v).reverse())
            : v,
        ]),
    ),
  ) as State[];
  lab.fixtures.push(clone);

  expect(() => validateLab(lab)).not.toThrow();
});

test("search labs can declare their own query choices", () => {
  const stale = catalog.find((l) => l.id === "stale-search")!;
  const custom = JSON.parse(
    JSON.stringify(stale)
      .replace(/\bcat\b/g, "apple")
      .replace(/\bca\b/g, "ap"),
  );
  custom.view.queries = ["ap", "apple"];
  expect(() => validateLab(custom)).not.toThrow();

  custom.fixtures[0].actions[0].query = "dog";
  expect(() => validateLab(custom)).toThrow(/fixtures/);
});

test("pending entries and snapshots follow the lab's query list", () => {
  const stale = catalog.find((l) => l.id === "stale-search")!;
  const lab: Lab = {
    ...stale,
    view: { ...stale.view, queries: ["ap", "apple"] },
  };
  const state = {
    query: "ap",
    latest: 1,
    pending: [{ id: 1, query: "ap" }],
    results: [],
  };
  expect(() => validateState(lab, state)).not.toThrow();
  expect(() => validateState(lab, { ...state, query: "cat" })).toThrow(
    /Unknown query/,
  );
  expect(() =>
    validateState(lab, { ...state, pending: [{ id: 1, query: "cat" }] }),
  ).toThrow(/Unknown query/);
});

test("receipt labs can declare custom coupon codes including a single-code list", () => {
  const coupon = catalog.find((l) => l.id === "coupon-boundary")!;
  const single = JSON.parse(
    JSON.stringify(coupon).replace(/"INVALID"/g, '"LEGACY"'),
  ) as Lab;
  single.view.codes = ["SAVE10", "LEGACY"];
  expect(() => validateLab(single)).not.toThrow();

  // Single-code allowlist (min 1) is accepted when controls and fixtures match.
  const onlyOne: Lab = {
    ...structuredClone(coupon),
    view: {
      ...structuredClone(coupon.view),
      codes: ["ONLY1"],
      controls: [
        { label: "₹499", action: { type: "subtotal", value: 49900 } },
        { label: "₹500", action: { type: "subtotal", value: 50000 } },
        { label: "₹501", action: { type: "subtotal", value: 50100 } },
        { label: "ONLY1", action: { type: "code", value: "ONLY1" } },
        { label: "Apply", action: { type: "apply" } },
      ],
    },
    fixtures: [
      {
        id: "eligible",
        title: "Apply ONLY1 at ₹500",
        actions: [
          { type: "subtotal", value: 50000 },
          { type: "code", value: "ONLY1" },
          { type: "apply" },
        ],
        expected: [
          { subtotal: 50000, code: "", discount: 0 },
          { subtotal: 50000, code: "ONLY1", discount: 0 },
          { subtotal: 50000, code: "ONLY1", discount: 5000 },
        ],
        outcomes: Object.fromEntries(
          ["original", ...coupon.candidates.map((c) => c.id)].map((id) => [
            id,
            "pass",
          ]),
        ),
      },
      {
        id: "below",
        title: "Apply ONLY1 at ₹499",
        actions: [
          { type: "subtotal", value: 49900 },
          { type: "code", value: "ONLY1" },
          { type: "apply" },
        ],
        expected: [
          { subtotal: 49900, code: "", discount: 0 },
          { subtotal: 49900, code: "ONLY1", discount: 0 },
          { subtotal: 49900, code: "ONLY1", discount: 0 },
        ],
        outcomes: Object.fromEntries(
          ["original", ...coupon.candidates.map((c) => c.id)].map((id) => [
            id,
            "pass",
          ]),
        ),
      },
    ],
  };
  onlyOne.example = "eligible";
  onlyOne.fixtures[0].outcomes.original = {
    step: 3,
    path: "discount",
    value: 0,
  };
  onlyOne.candidates = coupon.candidates.map((c) => ({ ...c, approve: true }));
  expect(() => validateLab(onlyOne)).not.toThrow();

  single.fixtures[0].actions[1].value = "SAVE99";
  expect(() => validateLab(single)).toThrow(/fixtures/);
});

test("receipt state snapshots follow the lab's coupon allowlist", () => {
  const coupon = catalog.find((l) => l.id === "coupon-boundary")!;
  const lab: Lab = {
    ...coupon,
    view: { ...coupon.view, codes: ["SPRING20", "EXPIRED-26"] },
  };
  expect(() =>
    validateState(lab, { subtotal: 50000, code: "", discount: 0 }),
  ).not.toThrow();
  expect(() =>
    validateState(lab, { subtotal: 50000, code: "SPRING20", discount: 0 }),
  ).not.toThrow();
  expect(() =>
    validateState(lab, { subtotal: 50000, code: "SAVE10", discount: 0 }),
  ).toThrow(/Unknown coupon code/);
});
