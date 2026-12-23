import { z } from "zod";
import type { Action, State, Json } from "../runner/engine";

const id = z.string().regex(/^[a-z][a-z0-9-]{0,49}$/);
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
    initial: record,
    fields: z
      .array(
        z.strictObject({
          path: label,
          label,
          format: z.enum(["quantity", "rupees", "first"]),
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
});
export type Lab = z.infer<typeof schema>;

const count = z.int().min(0).max(20);
const quantities = z.strictObject({ notebook: count, pencil: count });
const requestId = count.min(1);
const query = z.enum(["ca", "cat"]);
const states = {
  shop: z.strictObject({ cart: quantities, saved: quantities }),
  receipt: z.strictObject({
    subtotal: z.literal([49900, 50000, 50100]),
    code: z.enum(["", "SAVE10", "INVALID"]),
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
const actions = {
  shop: z.union([
    command("add").extend({ sku: z.enum(["notebook", "pencil"]) }),
    command("reload"),
    command("clear"),
  ]),
  receipt: z.union([
    command("subtotal").extend({ value: states.receipt.shape.subtotal }),
    command("code").extend({ value: z.enum(["SAVE10", "INVALID"]) }),
    command("apply"),
  ]),
  search: z.union([command("search").extend({ query }), command("clear")]),
};
const formats: Record<string, Record<string, string>> = {
  shop: { "cart.notebook": "quantity", "cart.pencil": "quantity" },
  receipt: { discount: "rupees" },
  search: { results: "first" },
};
export function validateState(lab: Lab, state: State) {
  states[lab.view.kind].parse(state);
}
export function observe(
  lab: Lab,
  state: State,
): Record<string, string | number> {
  validateState(lab, state);
  return Object.fromEntries(
    lab.view.fields.map(({ path, format }) => {
      const value = path
        .split(".")
        .reduce<Json>((v, k) => (v as State)[k], state);
      return [
        path,
        format === "first"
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
  validateState(lab, view.initial);
  for (const c of view.controls) actions[view.kind].parse(c.action);
  for (const f of view.fields)
    check(formats[view.kind][f.path] === f.format, "Unknown field");
  check(
    target.fields.every((path) => view.fields.some((f) => f.path === path)),
    "Missing target field",
  );
  check(
    view.controls.some((c) => c.action.type === target.action) ||
      (view.kind === "search" && target.action === "deliver"),
    "Unknown target",
  );
  const variants = ["original", ...candidates.map((c) => c.id)];
  unique([...variants, "reference"]);
  for (const f of fixtures) {
    validateActions(lab, f.actions);
    check(f.actions.length === f.expected.length, "Missing snapshot");
    for (const state of f.expected) validateState(lab, state);
    check(
      Object.keys(f.outcomes).length === variants.length &&
        variants.every((key) => Object.hasOwn(f.outcomes, key)),
      "Missing variant",
    );
    for (const o of Object.values(f.outcomes))
      check(o === "pass" || o.step <= f.actions.length, "Invalid failure step");
  }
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
  for (const c of candidates) {
    check(
      lab.reasons.some((r) => r.id === c.reason),
      "Missing reason",
    );
    check(
      fixtures.every((f) => f.outcomes[c.id] === "pass") === c.approve,
      "Unsupported verdict",
    );
  }
  return lab;
}

const files = import.meta.glob<string>("../../labs/*/*.{json,js}", {
  eager: true,
  query: "?raw",
  import: "default",
});
export const catalog = Object.keys(files)
  .filter((k) => k.endsWith("/manifest.json"))
  .sort()
  .map((path) => {
    const folder = path.slice(0, path.lastIndexOf("/"));
    const read = (name: string) =>
      JSON.parse(files[folder + "/" + name + ".json"]);
    const manifest = read("manifest");
    check(manifest.id === folder.split("/").at(-1), "Folder ID mismatch");
    return validateLab({
      ...manifest,
      view: read("view"),
      fixtures: read("fixtures"),
      original: files[folder + "/original.js"],
      reference: files[folder + "/reference.js"],
      candidates: z
        .array(candidate)
        .parse(read("candidates"))
        .map((c) => ({ ...c, source: files[folder + "/" + c.id + ".js"] })),
    });
  });
unique(catalog.map((l) => l.id));
export const cart = catalog.find((l) => l.id === "vanishing-cart")!;
