import { expect, test } from "vitest";
import { catalog, decodeCatalog } from "./index";

const real = import.meta.glob<string>("../../labs/*/*.{json,js}", {
  eager: true,
  query: "?raw",
  import: "default",
});
const cart = "../../labs/vanishing-cart/";

function files(from = cart, to = from) {
  return Object.fromEntries(
    Object.entries(real)
      .filter(([path]) => path.startsWith(from))
      .map(([path, text]) => [path.replace(from, to), text]),
  );
}
type Path = (string | number)[];
function edit(name: string, path: Path, value: unknown) {
  const map = files();
  const root: unknown = JSON.parse(map[cart + name]);
  const parent = path
    .slice(0, -1)
    .reduce((node, key) => (node as Record<string, unknown>)[key], root);
  (parent as Record<string, unknown>)[path.at(-1)!] = value;
  return { ...map, [cart + name]: JSON.stringify(root) };
}
function without(name: string) {
  const map = files();
  delete map[cart + name];
  return map;
}
function message(map: Record<string, string>) {
  try {
    decodeCatalog(map);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("Expected the catalog to be rejected");
}

test("valid folders decode to the shipped catalog", () => {
  expect(decodeCatalog(files())).toEqual([
    catalog.find((lab) => lab.id === "vanishing-cart"),
  ]);
  expect(decodeCatalog(real)).toEqual(catalog);
});

test("invalid JSON names the file and leaves out the rest of the source", () => {
  const map = files();
  const view = map[cart + "view.json"].trimEnd().slice(0, -1);
  const error = message({ ...map, [cart + "view.json"]: view });
  expect(error).toMatch(/^labs\/vanishing-cart\/view\.json: invalid JSON/);
  expect(error.length).toBeLessThan(200);
});

test("an unexpected token is located without quoting the source", () => {
  const short = '{ "secret":}';
  const long = files()[cart + "view.json"].replace('"quantity"', "secret");
  for (const [source, line] of [
    [short, 1],
    [long, 17],
    // The quoted part starts at the top of the file in these.
    ['{\n  "secret": }\n}', 2],
    ['{\n  "a": }' + " ".repeat(200), 2],
    // The same character is fine on line 1.
    ['{"}": 1,\n"secret":\n}', 3],
    // The engine has its own message for a file that only holds this word.
    ["undefined\n12345678", 1],
  ] as const) {
    let error: unknown;
    try {
      decodeCatalog({ ...files(), [cart + "view.json"]: source });
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(Error);
    const { message, cause } = error as Error;
    expect(message).toMatch(
      /^labs\/vanishing-cart\/view\.json: invalid JSON\. Unexpected token/,
    );
    expect(message).toContain(`near line ${line}`);
    expect(message).not.toContain("secret");
    expect(cause).toBeUndefined();
  }
});

test("an ID that is not text is reported like any other mismatch", () => {
  expect(message(edit("manifest.json", ["id"], { toString: null }))).toBe(
    'labs/vanishing-cart/manifest.json: id must be "vanishing-cart" to match the folder',
  );
});

test.each(["manifest.json", "view.json", "fixtures.json", "candidates.json"])(
  "a missing %s is reported by name",
  (name) => {
    expect(message(without(name))).toBe(
      `labs/vanishing-cart/${name}: file is missing`,
    );
  },
);

test.each(["original.js", "reference.js"])(
  "a missing %s is reported by name",
  (name) => {
    expect(message(without(name))).toBe(
      `labs/vanishing-cart/${name}: file is missing`,
    );
  },
);

test("a missing candidate source names the file and the candidate", () => {
  expect(message(without("seed.js"))).toBe(
    'labs/vanishing-cart/seed.js: file is missing for candidate "seed"',
  );
});

test.each<[string, string, Path, unknown]>([
  ["manifest.json", "author.name", ["author", "name"], 1],
  ["view.json", "fields[0].format", ["fields", 0, "format"], "euros"],
  ["fixtures.json", "[1].title", [1, "title"], ""],
  ["candidates.json", "[0].approve", [0, "approve"], "no"],
  // These pass the lesson schema and fail the checks for the shop view.
  ["view.json", "initial.cart.pencil", ["initial", "cart", "pencil"], -1],
  ["view.json", "controls[0].action.sku", ["controls", 0, "action", "sku"], "pen"],
  ["view.json", "fields[0].path", ["fields", 0, "path"], "cart.notebok"],
  ["view.json", "fields[0].path", ["fields", 0, "path"], "toString"],
  ["view.json", "fields[0].format", ["fields", 0, "format"], "rupees"],
  ["manifest.json", "target.fields[0]", ["target", "fields", 0], "cart.pen"],
  ["candidates.json", "[0].reason", [0, "reason"], "nope"],
  ["candidates.json", "[0].approve", [0, "approve"], true],
  [
    "fixtures.json",
    "[0].expected[1].saved.notebook",
    [0, "expected", 1, "saved", "notebook"],
    99,
  ],
  ["fixtures.json", "[0]", [0, "outcomes"], {}],
])("an invalid field in %s is located at %s", (name, shown, path, value) => {
  const error = message(edit(name, path, value));
  expect(error.split(": ").slice(0, 2)).toEqual([
    "labs/vanishing-cart/" + name,
    shown,
  ]);
});

test.each<[string, string, Path, unknown, string]>([
  [
    "a value that only one kind of action has",
    "view.json",
    ["controls", 0, "action", "sku"],
    "pen",
    'controls[0].action.sku: Invalid option: expected one of "notebook"|"pencil"',
  ],
  [
    "an unknown action",
    "view.json",
    ["controls", 0, "action", "type"],
    "ad",
    'controls[0].action.type: Invalid option: expected one of "add"|"remove"|"reload"|"clear"',
  ],
  [
    "a field that the action does not have",
    "view.json",
    ["controls", 2, "action", "sku"],
    "pencil",
    'controls[2].action: Unrecognized key: "sku"',
  ],
  [
    "a format that does not fit the field",
    "view.json",
    ["fields", 0, "format"],
    "rupees",
    'fields[0].format: Expected "quantity" for cart.notebook',
  ],
  [
    "a step after the last one",
    "fixtures.json",
    [0, "outcomes", "seed"],
    { step: 21, path: "cart.notebook", value: 1 },
    "[0].outcomes.seed.step: Too big: expected number to be <=20",
  ],
  [
    "an outcome that is neither a pass nor a failure",
    "fixtures.json",
    [0, "outcomes", "seed"],
    "fail",
    '[0].outcomes.seed: Invalid input: expected "pass", or expected object, received string',
  ],
])("%s is explained", (_, name, path, value, expected) => {
  expect(message(edit(name, path, value))).toBe(
    `labs/vanishing-cart/${name}: ${expected}`,
  );
});

test("an oversized source is reported against its own file", () => {
  const map = { ...files(), [cart + "seed.js"]: "/".repeat(16385) };
  const error = message(map);
  expect(error).toMatch(/^labs\/vanishing-cart\/seed\.js: /);
  expect(error.length).toBeLessThan(200);
});

test("a copied folder reports both conflicting folders", () => {
  const copy = files(cart, "../../labs/cart-copy/");
  expect(message({ ...files(), ...copy })).toBe(
    'Duplicate lab ID "vanishing-cart" in labs/cart-copy/manifest.json and labs/vanishing-cart/manifest.json',
  );
});

test("a renamed folder asks for a matching ID", () => {
  expect(message(files(cart, "../../labs/cart-copy/"))).toBe(
    'labs/cart-copy/manifest.json: id must be "cart-copy" to match the folder',
  );
});

test("a lesson-level check still names the folder", () => {
  expect(message(edit("manifest.json", ["cause"], "nope"))).toBe(
    "labs/vanishing-cart: Missing cause",
  );
});

test("a broken lesson is not skipped when others are valid", () => {
  const map = { ...real };
  delete map[cart + "seed.js"];
  expect(() => decodeCatalog(map)).toThrow("labs/vanishing-cart/seed.js");
});

function clonedLab() {
  const prefix = "../../labs/cart-copy/";
  const map = files(cart, prefix);
  const manifest = JSON.parse(map[prefix + "manifest.json"]);
  map[prefix + "manifest.json"] = JSON.stringify({
    ...manifest,
    id: "cart-copy",
  });
  return { prefix, map };
}

function clonedSearchLab() {
  const source = "../../labs/stale-search/";
  const prefix = "../../labs/search-copy/";
  const map = files(source, prefix);
  const manifest = JSON.parse(map[prefix + "manifest.json"]);
  map[prefix + "manifest.json"] = JSON.stringify({
    ...manifest,
    id: "search-copy",
  });
  return { prefix, map };
}

test("a cloned search lab accepts an empty initial pending list", () => {
  const { map } = clonedSearchLab();
  expect(decodeCatalog(map)).toHaveLength(1);
});

test("a cloned search lab rejects initial pending requests at that field", () => {
  const { prefix, map } = clonedSearchLab();
  const view = JSON.parse(map[prefix + "view.json"]);
  view.initial.pending = [{ id: 1, query: "ca" }];
  map[prefix + "view.json"] = JSON.stringify(view);

  expect(message(map)).toBe(
    "labs/search-copy/view.json: initial.pending: Initial pending requests cannot be delivered before the first search action",
  );
});

test("a cloned lab rejects repeated candidate titles regardless of case or whitespace", () => {
  const { prefix, map } = clonedLab();
  const candidates = JSON.parse(map[prefix + "candidates.json"]);
  const fixtures = JSON.parse(map[prefix + "fixtures.json"]);
  candidates.push({
    ...candidates[0],
    id: "seed-alt",
    title: " restore  a default cart ",
  });
  for (const fixture of fixtures) {
    fixture.outcomes["seed-alt"] = fixture.outcomes.seed;
  }
  map[prefix + "candidates.json"] = JSON.stringify(candidates);
  map[prefix + "fixtures.json"] = JSON.stringify(fixtures);
  map[prefix + "seed-alt.js"] = map[prefix + "seed.js"];
  expect(message(map)).toBe(
    'labs/cart-copy/candidates.json: [1].title: Duplicate candidate title "restore  a default cart" (matches "seed")',
  );
});

test("a cloned lab rejects a candidate title ending with the Reviewed suffix", () => {
  const { prefix, map } = clonedLab();
  const candidates = JSON.parse(map[prefix + "candidates.json"]);
  candidates[0].title = "Restore a default cart ·  reviewed ";
  map[prefix + "candidates.json"] = JSON.stringify(candidates);
  expect(message(map)).toBe(
    'labs/cart-copy/candidates.json: [0].title: Reserved candidate title suffix "Restore a default cart ·  reviewed" (conflicts with " · Reviewed")',
  );
});

test("a cloned lab rejects repeated fixture titles regardless of case or whitespace", () => {
  const { prefix, map } = clonedLab();
  const fixtures = JSON.parse(map[prefix + "fixtures.json"]);
  fixtures[1].title = " two  notebooks ";
  map[prefix + "fixtures.json"] = JSON.stringify(fixtures);
  expect(message(map)).toBe(
    'labs/cart-copy/fixtures.json: [1].title: Duplicate fixture title "two  notebooks" (matches "twice")',
  );
});

test.each([" full suite ", "Full  suite"])(
  "a cloned lab rejects a fixture title matching Full suite (%j)",
  (title) => {
    const { prefix, map } = clonedLab();
    const fixtures = JSON.parse(map[prefix + "fixtures.json"]);
    fixtures[0].title = title;
    map[prefix + "fixtures.json"] = JSON.stringify(fixtures);
    expect(message(map)).toBe(
      `labs/cart-copy/fixtures.json: [0].title: Reserved fixture title "${title.trim()}" (conflicts with "Full suite")`,
    );
  },
);
