import { z } from "zod";
import type { Action, State, Json } from "../runner/engine";

export const DEFAULT_COUPON_CODES = ["SAVE10", "INVALID"] as const;
const couponCode = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,19}$/);
export const id = z.string().regex(/^[a-z][a-z0-9-]{0,49}$/);
const label = z.string().trim().min(1).max(120);
const prose = z.string().trim().min(1).max(600);
const source = z
  .string()
  .min(1)
  .refine((s) => new TextEncoder().encode(s).length <= 16384);
const record = z.record(z.string(), z.json()) as z.ZodType<State>;
const choice = z.strictObject({ id, label });
const outcome = z.union([
  z.literal("pass"),
  z.strictObject({
    step: z.int().min(1).max(20),
    path: label,
    value: z.json(),
  }),
]);
const candidate = z.strictObject({
  id,
  title: label,
  approve: z.boolean(),
  reason: id,
  pitfall: prose,
});
const schema = z.strictObject({
  id,
  revision: z.int().positive(),
  title: label,
  concept: label,
  difficulty: z.enum(["Easy", "Intermediate"]),
  report: prose,
  author: z.strictObject({
    name: label,
    url: z.string().regex(/^https:\/\/github\.com\/[a-zA-Z0-9-]{1,39}$/),
  }),
  credits: z
    .array(
      z.strictObject({
        name: label,
        url: z.string().regex(/^https:\/\/github\.com\/[a-zA-Z0-9-]{1,39}$/),
        role: z.enum(["Co-author", "Reviewer", "Editor"]),
      }),
    )
    .max(5)
    .optional(),
  hints: z.array(prose).length(3),
  causes: z.array(choice).length(3),
  cause: id,
  reasons: z.array(choice).min(2).max(12),
  debrief: prose,
  target: z.strictObject({ action: id, fields: z.array(label).min(1).max(8) }),
  example: id,
  original: source,
  reference: source,
  view: z.strictObject({
    kind: z.enum(["shop", "receipt", "search"]),
    queries: z
      .array(z.string().regex(/^[a-z]{1,20}$/))
      .min(2)
      .max(6)
      .refine((q) => new Set(q).size === q.length, "Duplicate query")
      .optional(),
    codes: z
      .array(couponCode)
      .min(1)
      .max(6)
      .refine((c) => new Set(c).size === c.length, "Duplicate coupon code")
      .optional(),
    initial: record,
    fields: z
      .array(
        z.strictObject({
          path: label,
          label,
          format: z.enum([
            "quantity",
            "rupees",
            "first",
            "count",
            "text",
            "percent",
          ]),
        }),
      )
      .min(1)
      .max(8),
    controls: z
      .array(z.strictObject({ label, action: record }))
      .min(1)
      .max(20),
  }),
  candidates: z.array(candidate.extend({ source })).min(1).max(6),
  fixtures: z
    .array(
      z.strictObject({
        id,
        title: label,
        actions: z.array(record).min(1).max(20),
        expected: z.array(record).min(1).max(20),
        outcomes: z.record(id, outcome),
      }),
    )
    .min(2)
    .max(15),
}).superRefine((lab, ctx) => {
  const seen = new Set([lab.author.url.toLowerCase()]);
  lab.credits?.forEach((credit, index) => {
    const url = credit.url.toLowerCase();
    if (seen.has(url)) {
      ctx.addIssue({
        code: "custom",
        path: ["credits", index, "url"],
        message: `Duplicate GitHub profile "${credit.url}"`,
      });
    }
    seen.add(url);
  });
});
export type Lab = z.infer<typeof schema>;

const count = z.int().min(0).max(20);
const quantities = z.strictObject({ notebook: count, pencil: count });
const requestId = count.min(1);
const query = z.string().regex(/^[a-z]{1,20}$/);
function checkQuery(lab: Lab, value: unknown) {
  const allowed = lab.view.queries ?? ["ca", "cat"];
  if (!allowed.includes(value as string))
    throw new Error(`Unknown query "${String(value)}"`);
}
function checkCouponCode(lab: Lab, value: unknown) {
  const allowed: readonly string[] = lab.view.codes ?? DEFAULT_COUPON_CODES;
  if (!allowed.includes(value as string))
    throw new Error(`Unknown coupon code "${String(value)}"`);
}
const states = {
  shop: z.strictObject({ cart: quantities, saved: quantities }),
  receipt: z.strictObject({
    subtotal: z.literal([49900, 50000, 50100]),
    code: couponCode.or(z.literal("")),
    discount: z.int().min(0).max(50100),
  }),
  search: z.strictObject({
    query: query.or(z.literal("")),
    latest: requestId.nullable(),
    pending: z
      .array(z.strictObject({ id: requestId, query }))
      .max(20)
      .refine((p) => new Set(p.map((r) => r.id)).size === p.length),
    results: z.array(label).max(20),
  }),
};
const command = (type: string) => z.strictObject({ type: z.literal(type) });
const sku = z.enum(["notebook", "pencil"]);
const actions = {
  shop: z.union([
    command("add").extend({ sku }),
    command("remove").extend({ sku }),
    command("reload"),
    command("clear"),
  ]),
  receipt: z.union([
    command("subtotal").extend({ value: states.receipt.shape.subtotal }),
    command("code").extend({ value: couponCode }),
    command("apply"),
  ]),
  search: z.union([command("search").extend({ query }), command("clear")]),
};
const formats: Record<string, Record<string, string>> = {
  shop: {
    "cart.notebook": "quantity",
    "cart.pencil": "quantity",
    "saved.notebook": "quantity",
    "saved.pencil": "quantity",
    "cart.count": "count",
    "saved.count": "count",
  },
  receipt: {
    discount: "rupees",
    total: "rupees",
    code: "text",
    discountPercent: "percent",
  },
  search: {
    query: "text",
    results: "first",
    "results.length": "count",
    "pending.length": "count",
  },
};
export function receiptTotal(state: State): number {
  return Number(state.subtotal) - Number(state.discount);
}
export function receiptDiscountPercent(state: State): number {
  const subtotal = Number(state.subtotal);
  const discount = Number(state.discount);
  if (
    !Number.isFinite(subtotal) ||
    !Number.isFinite(discount) ||
    subtotal <= 0 ||
    discount <= 0
  )
    return 0;
  // Compute basis points (hundredths of a percent) in one division.
  // states.receipt bounds discount <= 50100, so discount * 10000 <= 501_000_000 (safe integer).
  return Math.round((discount * 10000) / subtotal) / 100;
}
export function cartCount(state: State): number {
  const { notebook, pencil } = state.cart as z.infer<typeof quantities>;
  return notebook + pencil;
}
function savedCartCount(state: State): number {
  const { notebook, pencil } = state.saved as z.infer<typeof quantities>;
  return notebook + pencil;
}
// Fields that a state does not store. They can be observed, but not declared as
// the path of a fixture outcome.
const computed: Partial<
  Record<Lab["view"]["kind"], Record<string, (state: State) => number>>
> = {
  shop: { "cart.count": cartCount, "saved.count": savedCartCount },
  receipt: { total: receiptTotal, discountPercent: receiptDiscountPercent },
};
export function validateState(lab: Lab, state: State) {
  states[lab.view.kind].parse(state);
  if (lab.view.kind === "receipt") {
    const { code } = state as { code: string };
    if (code) checkCouponCode(lab, code);
  }
  if (lab.view.kind === "search") {
    const { query, pending } = state as {
      query: string;
      pending: { query: string }[];
    };
    if (query) checkQuery(lab, query);
    pending.forEach((request) => checkQuery(lab, request.query));
  }
}
export function observe(
  lab: Lab,
  state: State,
): Record<string, string | number> {
  validateState(lab, state);
  return Object.fromEntries(
    lab.view.fields.map(({ path, format }) => {
      const value =
        computed[lab.view.kind]?.[path]?.(state) ??
        path.split(".").reduce<Json>((v, k) => (v as State)[k], state);
      return [
        path,
        format === "text"
          ? String(value)
          : format === "first"
          ? ((value as string[])[0] ?? "")
          : format === "rupees"
            ? Number(value) / 100
            : Number(value),
      ];
    }),
  );
}
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(
      ([k, v]) => Object.hasOwn(b, k) && same(v, (b as State)[k]),
    )
  );
}
export const MAX_ACTIONS = 20;

export function controls(lab: Lab, trace: Action[]) {
  if (trace.length >= MAX_ACTIONS) return [];
  if (lab.view.kind !== "search") return lab.view.controls;
  let next = 1;
  const pending = new Map<Json, Json>();
  for (const a of trace) {
    if (a.type === "search") pending.set(next++, a.query);
    if (a.type === "deliver") pending.delete(a.id);
  }
  const buttons = lab.view.controls.map(({ label, action }) => ({
    label,
    action: action.type === "search" ? { ...action, id: next } : action,
  }));
  return [
    ...buttons,
    ...Array.from(pending, ([id, q]) => ({
      label: "Deliver " + q + " #" + id,
      action: { type: "deliver", id },
    })),
  ];
}
function check(valid: unknown, message: string): asserts valid {
  if (!valid) throw new Error(message);
}
export function actionLabel(lab: Lab, actions: Action[], i: number) {
  return (
    controls(lab, actions.slice(0, i)).find((c) => same(c.action, actions[i]))
      ?.label ?? "Invalid step"
  );
}

export function validateActions(lab: Lab, trace: Action[]) {
  check(Array.isArray(trace) && trace.length <= MAX_ACTIONS, "Invalid trace length");
  for (let i = 0; i < trace.length; i++) {
    check(
      controls(lab, trace.slice(0, i)).some((c) => same(c.action, trace[i])),
      "Invalid event " + (i + 1),
    );
  }
}
function unique(keys: string[]) {
  check(new Set(keys).size === keys.length, "Duplicate ID or field");
}
// Adds the position inside the lab to an error thrown by a nested check.
function within(path: PropertyKey[], run: () => void) {
  try {
    run();
  } catch (error) {
    const issues =
      error instanceof z.ZodError
        ? error.issues
        : [
            {
              code: "custom" as const,
              path: [],
              message: String((error as Error).message),
            },
          ];
    throw new z.ZodError(
      issues.map((issue) => ({ ...issue, path: [...path, ...issue.path] })),
    );
  }
}
export function validateLab(input: unknown): Lab {
  const lab = schema.parse(input);
  const { view, fixtures, candidates, target } = lab;
  for (const group of [lab.causes, lab.reasons, candidates, fixtures])
    unique(group.map((item) => item.id));
  check(
    lab.causes.some((c) => c.id === lab.cause),
    "Missing cause",
  );
  unique(view.fields.map((f) => f.path));
  unique(target.fields);
  check(view.kind === "search" || !view.queries, "Only search labs take queries");
  check(
    view.kind === "receipt" || !view.codes,
    "Only receipt labs take coupon codes",
  );
  within(["view", "initial"], () => validateState(lab, view.initial));
  if (view.kind === "search")
    within(["view", "initial", "pending"], () =>
      check(
        Array.isArray(view.initial.pending) &&
          view.initial.pending.length === 0,
        "Initial pending requests cannot be delivered before the first search action",
      ),
    );
  view.controls.forEach((c, i) => {
    const previous = view.controls.slice(0, i);
    within(["view", "controls", i, "label"], () =>
      check(
        !previous.some((other) => other.label === c.label),
        `Duplicate control label "${c.label}"`,
      ),
    );
    within(["view", "controls", i, "action"], () => {
      actions[view.kind].parse(c.action);
      if (view.kind === "receipt" && c.action.type === "code")
        checkCouponCode(lab, c.action.value);
      if (view.kind === "search" && c.action.type === "search")
        checkQuery(lab, c.action.query);
      const match = previous.find((other) => same(other.action, c.action));
      if (match)
        throw new Error(`Duplicate control action matching "${match.label}"`);
    });
  });
  view.fields.forEach((f, i) => {
    within(["view", "fields", i, "path"], () =>
      check(Object.hasOwn(formats[view.kind], f.path), "Unknown field"),
    );
    within(["view", "fields", i, "format"], () =>
      check(
        formats[view.kind][f.path] === f.format,
        `Expected "${formats[view.kind][f.path]}" for ${f.path}`,
      ),
    );
  });
  target.fields.forEach((path, i) =>
    within(["target", "fields", i], () =>
      check(
        view.fields.some((f) => f.path === path),
        "Missing target field",
      ),
    ),
  );
  check(
    view.controls.some((c) => c.action.type === target.action) ||
      (view.kind === "search" && target.action === "deliver"),
    "Unknown target",
  );
  const variants = ["original", ...candidates.map((c) => c.id)];
  unique([...variants, "reference"]);
  const titleKey = (text: string) => text.replace(/\s+/g, " ").toLowerCase();
  const candidateTitles = new Map<string, string>();
  candidates.forEach((c, i) => {
    const key = titleKey(c.title);
    const match = candidateTitles.get(key);
    within(["candidates", i, "title"], () => {
      check(
        !key.endsWith(" · reviewed"),
        `Reserved candidate title suffix "${c.title}" (conflicts with " · Reviewed")`,
      );
      check(
        !match,
        `Duplicate candidate title "${c.title}" (matches "${match}")`,
      );
    });
    candidateTitles.set(key, c.id);
  });
  const fixtureTitles = new Map<string, string>();
  fixtures.forEach((f, i) => {
    const key = titleKey(f.title);
    const match = fixtureTitles.get(key);
    within(["fixtures", i, "title"], () => {
      check(
        key !== "full suite",
        `Reserved fixture title "${f.title}" (conflicts with "Full suite")`,
      );
      check(
        !match,
        `Duplicate fixture title "${f.title}" (matches "${match}")`,
      );
    });
    fixtureTitles.set(key, f.id);
  });
  fixtures.forEach((f, i) =>
    within(["fixtures", i], () => {
      validateActions(lab, f.actions);
      check(f.actions.length === f.expected.length, "Missing snapshot");
      f.expected.forEach((state, j) =>
        within(["expected", j], () => validateState(lab, state)),
      );
      check(
        Object.keys(f.outcomes).length === variants.length &&
          variants.every((key) => Object.hasOwn(f.outcomes, key)),
        "Missing variant",
      );
      for (const o of Object.values(f.outcomes))
        check(
          o === "pass" || o.step <= f.actions.length,
          "Invalid failure step",
        );
    }),
  );
  fixtures.forEach((f, i) => {
    for (let j = 0; j < i; j++) {
      const other = fixtures[j];
      let conflict = -1;
      for (let k = 0; k < Math.min(f.actions.length, other.actions.length); k++) {
        if (!same(f.actions[k], other.actions[k])) break;
        if (!same(f.expected[k], other.expected[k])) {
          conflict = k;
          break;
        }
      }
      if (conflict !== -1) {
        within(["fixtures", i, "expected", conflict], () => {
          throw new Error(
            `Contradicts fixture "${other.id}" on shared actions at event ${conflict + 1} (fixture "${f.id}")`,
          );
        });
      }
    }
  });
  check(
    fixtures.some(
      (f) => f.id === lab.example && f.outcomes.original !== "pass",
    ),
    "Missing example",
  );
  check(
    fixtures.some((f) => f.outcomes.original === "pass"),
    "Missing control",
  );
  candidates.forEach((c, i) => {
    within(["candidates", i, "reason"], () =>
      check(
        lab.reasons.some((r) => r.id === c.reason),
        "Missing reason",
      ),
    );
    within(["candidates", i, "approve"], () =>
      check(
        fixtures.every((f) => f.outcomes[c.id] === "pass") === c.approve,
        "Unsupported verdict",
      ),
    );
  });
  return lab;
}

type Files = Record<string, string>;
const MAX_REPORTED = 5;

function formatPath(path: PropertyKey[]) {
  return path
    .map((key) => (typeof key === "number" ? `[${key}]` : "." + String(key)))
    .join("")
    .replace(/^\./, "");
}
// Names the author's file for a path inside the assembled lab.
function locate(folder: string, path: PropertyKey[], ids: string[]) {
  const [part, ...rest] = path;
  if (part === "original" || part === "reference")
    return `${folder}/${part}.js`;
  if (part === "candidates" && rest[1] === "source")
    return `${folder}/${ids[Number(rest[0])]}.js`;
  const [name, field] =
    part === "view" || part === "fixtures" || part === "candidates"
      ? [part, rest]
      : ["manifest", path];
  return [`${folder}/${name}.json`, formatPath(field)]
    .filter(Boolean)
    .join(": ");
}
type Issue = z.core.$ZodIssue;

// True when the value was not meant for this union option at all: it has the
// wrong shape or another "type".
function unrelated({ code, path }: Issue) {
  return (
    (code === "invalid_type" || code === "invalid_value") &&
    (path.length === 0 || (path.length === 1 && path[0] === "type"))
  );
}
// A union only says "Invalid input". This finds the problems inside it.
function expand(issue: Issue): Issue[] {
  if (issue.code !== "invalid_union") return [issue];
  const options = issue.errors.map((issues) => issues.flatMap(expand));
  const meant = options.filter((issues) => !issues.some(unrelated));
  // When no option fits, only the reasons why they do not fit are useful.
  const found = meant.length
    ? meant.flat()
    : options.flat().filter(unrelated);
  const merged = new Map<string, Issue>();
  for (const inner of found) {
    const key = JSON.stringify(inner.path);
    const seen = merged.get(key);
    if (seen?.code === "invalid_value" && inner.code === "invalid_value") {
      const values = [...new Set([...seen.values, ...inner.values])];
      const names = values.map((value) => JSON.stringify(value)).join("|");
      merged.set(key, {
        ...seen,
        values,
        message: `Invalid option: expected one of ${names}`,
      });
    } else if (!seen) merged.set(key, inner);
    else if (!seen.message.includes(inner.message))
      merged.set(key, {
        ...seen,
        message: [
          seen.message,
          inner.message.replace(/^Invalid input: /, ""),
        ].join(", or "),
      });
  }
  return [...merged.values()].map((inner) => ({
    ...inner,
    path: [...issue.path, ...inner.path],
  }));
}
function describe(error: unknown, folder: string, ids: string[] = []) {
  if (!(error instanceof z.ZodError))
    return `${folder}: ${(error as Error).message}`;
  const issues = error.issues.flatMap(expand);
  const lines = issues
    .slice(0, MAX_REPORTED)
    .map(({ path, message }) => `${locate(folder, path, ids)}: ${message}`);
  const hidden = issues.length - lines.length;
  return [...lines, ...(hidden ? [`${hidden} more in ${folder}`] : [])].join(
    "\n",
  );
}

const badToken = /^Unexpected token .+?(?=, )/;
const quotesSource = /"(?:\.{3})? is not valid JSON$/;

// Some engine messages quote the source instead of giving a position.
function jsonProblem(message: string, source: string) {
  if (!quotesSource.test(message)) return message;
  const problem = message.match(badToken)?.[0];
  if (!problem) return "Unexpected value";
  // The quote does not say where the error is. A start of the file fails in the
  // same way only when it includes the bad token, so search for the shortest.
  // "undefined" alone gives a message without a token, but it quotes too.
  const fails = (end: number) => {
    try {
      JSON.parse(source.slice(0, end));
      return false;
    } catch (error) {
      return quotesSource.test((error as Error).message);
    }
  };
  let low = 1;
  let high = source.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fails(middle)) high = middle;
    else low = middle + 1;
  }
  return `${problem} near line ${source.slice(0, low).split("\n").length}`;
}

/** Decodes lesson files keyed by path. Throws on the first broken lesson. */
export function decodeCatalog(files: Files): Lab[] {
  const text = (path: string, detail = "") => {
    check(
      Object.hasOwn(files, path),
      `${shown(path)}: file is missing${detail}`,
    );
    return files[path];
  };
  const json = (path: string) => {
    const source = text(path);
    let problem: string;
    try {
      return JSON.parse(source);
    } catch (error) {
      problem = jsonProblem((error as Error).message, source);
    }
    // Thrown without a cause, because the original error can quote the source.
    throw new Error(`${shown(path)}: invalid JSON. ${problem}`);
  };
  const owners = new Map<string, string>();
  const lessons = [
    ...new Set(
      Object.keys(files).map((path) => path.replace(/[^/]*$/, "manifest.json")),
    ),
  ]
    .sort()
    .map((path) => {
      const manifest = json(path);
      const id: unknown = manifest?.id;
      if (typeof id === "string") {
        const owner = owners.get(id);
        check(
          !owner,
          `Duplicate lab ID "${id}" in ${owner} and ${shown(path)}`,
        );
        owners.set(id, shown(path));
      }
      return { folder: path.slice(0, path.lastIndexOf("/")), manifest };
    });
  return lessons.map(({ folder, manifest }) => {
    const label = shown(folder);
    const name = folder.split("/").at(-1);
    check(
      manifest?.id === name,
      `${label}/manifest.json: id must be "${name}" to match the folder`,
    );
    const view = json(folder + "/view.json");
    const fixtures = json(folder + "/fixtures.json");
    const original = text(folder + "/original.js");
    const reference = text(folder + "/reference.js");
    const parsed = z
      .object({ candidates: z.array(candidate) })
      .safeParse({ candidates: json(folder + "/candidates.json") });
    if (!parsed.success) throw new Error(describe(parsed.error, label));
    const candidates = parsed.data.candidates.map((c) => ({
      ...c,
      source: text(`${folder}/${c.id}.js`, ` for candidate "${c.id}"`),
    }));
    try {
      return validateLab({
        ...manifest,
        view,
        fixtures,
        original,
        reference,
        candidates,
      });
    } catch (error) {
      throw new Error(
        describe(
          error,
          label,
          candidates.map((c) => c.id),
        ),
        { cause: error },
      );
    }
  });
}
function shown(path: string) {
  return path.replace(/^(\.\.\/)+/, "");
}

const files = import.meta.glob<string>("../../labs/*/*.{json,js}", {
  eager: true,
  query: "?raw",
  import: "default",
});
export const catalog = decodeCatalog(files);
export const cart = catalog.find((l) => l.id === "vanishing-cart")!;
