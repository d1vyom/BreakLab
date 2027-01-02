import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { catalog, decodeCatalog } from "../content";
import { audit } from "../grading";
import { createFolder, newLab } from "./new-lab";

// Every path in a folder with its text. An empty folder shows up as well.
function read(folder: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true }).map(
      (entry) => {
        const path = join(entry.parentPath, entry.name);
        return [
          relative(folder, path).replaceAll("\\", "/"),
          entry.isFile() ? readFileSync(path, "utf8") : "",
        ];
      },
    ),
  );
}

const shipped = read("labs");
// An ID that is free, whatever labs an author has added.
const taken = readdirSync("labs");
let id = "no-such-lab-yet";
while (taken.includes(id)) id += "-either";
let root: string;
let labs: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "new-lab-"));
  labs = join(root, "labs");
  cpSync("labs", labs, { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true });
  expect(read("labs")).toEqual(shipped);
});

// The reason for a refusal, which must leave every file as it was.
async function refusal(...args: string[]) {
  const before = read(root);
  const reason = await newLab(args, labs).then(
    () => "Not refused",
    (error: Error) => error.message,
  );
  expect(read(root)).toEqual(before);
  return reason;
}

test.each(catalog)("a starter from $id passes the audit", async (lab) => {
  const output = await newLab([id, "--from", lab.id], labs);
  const files = read(join(labs, id));
  const patches = lab.candidates.map((_, i) => `patch-${i + 1}`);
  expect(Object.keys(files).sort()).toEqual(
    [
      ...["manifest.json", "view.json", "candidates.json", "fixtures.json"],
      ...["original", "reference", ...patches].map((name) => name + ".js"),
    ].sort(),
  );
  for (const name of Object.keys(files)) expect(output).toContain(name);
  expect(output).toContain(`-t "audit lab ${id}$"`);

  const [starter] = decodeCatalog(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`labs/${id}/${name}`, text]),
    ),
  );
  const todo = expect.stringMatching(/^TODO: /);
  // Every field is compared, so an old ID, credit or patch name shows up here.
  expect(starter).toEqual({
    ...lab,
    id,
    revision: 1,
    title: todo,
    report: todo,
    author: { name: todo, url: "https://github.com/TODO--your-username" },
    credits: undefined,
    debrief: todo,
    candidates: lab.candidates.map((c, i) => ({ ...c, id: patches[i] })),
    fixtures: lab.fixtures.map((f) => ({
      ...f,
      outcomes: Object.fromEntries([
        ["original", f.outcomes.original],
        ...lab.candidates.map((c, i) => [patches[i], f.outcomes[c.id]]),
      ]),
    })),
  });
  await audit(starter);
});

test("a starter preserves an exactly 50-character lesson ID", async () => {
  const maxId = "boundary-" + "a".repeat(41);
  expect(maxId).toHaveLength(50);

  const before = readdirSync(labs).sort();
  const output = await newLab([maxId, "--from", "vanishing-cart"], labs);

  expect(readdirSync(labs).sort()).toEqual([...before, maxId].sort());

  const files = read(join(labs, maxId));
  const manifest = JSON.parse(files["manifest.json"]);
  expect(manifest.id).toBe(maxId);

  expect(output.split("\n")[0]).toBe(
    `Created labs/${maxId} from vanishing-cart:`,
  );
  expect(output).toContain(`-t "audit lab ${maxId}$"`);
  expect(output).toContain(`npm run report -- ${maxId}`);

  const [starter] = decodeCatalog(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`labs/${maxId}/${name}`, text]),
    ),
  );

  expect(starter.id).toBe(maxId);
  await audit(starter);
});

test("a 51-character lesson ID is refused without writing any files", async () => {
  const invalidId = "boundary-" + "a".repeat(42);
  expect(invalidId).toHaveLength(51);

  const reason = await refusal(invalidId, "--from", "vanishing-cart");

  expect(reason).toContain(`Invalid lab ID "${invalidId}"`);
  expect(reason).toContain("at most 50 characters");
});

test("a starter drops the people and the revision of its template", async () => {
  const path = join(labs, "vanishing-cart", "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const url = "https://github.com/riya-sen";
  const credits = [{ name: "Riya Sen", url, role: "Reviewer" }];
  writeFileSync(path, JSON.stringify({ ...manifest, revision: 4, credits }));
  await newLab([id, "--from", "vanishing-cart"], labs);
  const files = read(join(labs, id));
  expect(JSON.parse(files["manifest.json"]).revision).toBe(1);
  const text = Object.values(files).join("\n");
  for (const name of ["vanishing-cart", manifest.author.name, "Riya", url])
    expect(text).not.toContain(name);
});

test("a starter keeps the formatting of the shipped files", async () => {
  await newLab([id, "--from", "stale-search"], labs);
  const files = read(join(labs, id));
  for (const name of ["candidates.json", "fixtures.json"])
    expect(files[name].replaceAll("patch-1", "query")).toBe(
      shipped["stale-search/" + name].replaceAll("\r\n", "\n"),
    );
});

test.each([
  [[]],
  [["my-lab"]],
  [["my-lab", "--from"]],
  [["--from", "vanishing-cart"]],
  [["my-lab", "other", "--from", "vanishing-cart"]],
  [["my-lab", "--form", "vanishing-cart"]],
])("%j gets the usage and the list of labs", async (args: string[]) => {
  const reason = await refusal(...args);
  expect(reason).toMatch(
    /^Usage: npm run new-lab -- <id> --from <lab> \[--title <text>\] \[--dry-run\]\n/,
  );
  for (const lab of catalog) expect(reason).toContain(lab.id);
});

test.each(["missing", "../labs/vanishing-cart"])(
  "the template %j is refused with the usage",
  async (from) => {
    expect(await refusal(id, "--from", from)).toContain(
      `Unknown lab "${from}".\nUsage: npm run new-lab`,
    );
  },
);

test.each(["", "My-lab", "1-lab", "../x", "a/b", "my-lab\n"])(
  "the ID %j is refused",
  async (invalid) => {
    expect(await refusal(invalid, "--from", "vanishing-cart")).toContain(
      "Invalid lab ID",
    );
  },
);

test.each(["con", "aux", "nul", "com1", "lpt9"])(
  "the ID %j is refused, because Windows cannot use it",
  async (device) => {
    expect(await refusal(device, "--from", "vanishing-cart")).toContain(
      "Windows cannot use",
    );
  },
);

test("a starter takes the title it is given", async () => {
  await newLab(
    [id, "--from", "vanishing-cart", "--title", "  Cart that hides a row  "],
    labs,
  );
  const manifest = JSON.parse(read(join(labs, id))["manifest.json"]);
  expect(manifest.title).toBe("Cart that hides a row");
});

test("a starter without a title keeps the placeholder", async () => {
  await newLab([id, "--from", "vanishing-cart"], labs);
  const manifest = JSON.parse(read(join(labs, id))["manifest.json"]);
  expect(manifest.title).toBe("TODO: Name your lab");
});

test("a title may start with a hyphen", async () => {
  await newLab(
    [id, "--from", "vanishing-cart", "--title", "-1 items"],
    labs,
  );
  const manifest = JSON.parse(read(join(labs, id))["manifest.json"]);
  expect(manifest.title).toBe("-1 items");
});

test("--title without an operand still gets the usage", async () => {
  expect(await refusal(id, "--from", "vanishing-cart", "--title")).toMatch(
    /^Usage: npm run new-lab/,
  );
  expect(
    await refusal(id, "--title", "--from", "vanishing-cart"),
  ).toMatch(/^Usage: npm run new-lab/);
});

test.each(["", "   ", "x".repeat(121)])(
  "the title %j is refused",
  async (title) => {
    expect(
      await refusal(id, "--from", "vanishing-cart", "--title", title),
    ).toContain("Invalid title");
  },
);

test("a dry run lists what it would write and changes nothing", async () => {
  const before = read(root);
  const output = await newLab(
    [id, "--from", "vanishing-cart", "--dry-run"],
    labs,
  );
  expect(read(root)).toEqual(before);
  expect(output).toContain(`Would create labs/${id} from vanishing-cart:`);
  expect(output).not.toContain("npm test");

  const written = await newLab([id, "--from", "vanishing-cart"], labs);
  for (const name of Object.keys(read(join(labs, id))))
    expect(output).toContain(name);
  for (const name of Object.keys(read(join(labs, id))))
    expect(written).toContain(name);
});

test("a dry run keeps the template and ID errors", async () => {
  expect(await refusal(id, "--from", "missing", "--dry-run")).toContain(
    `Unknown lab "missing"`,
  );
  expect(
    await refusal("My-lab", "--from", "vanishing-cart", "--dry-run"),
  ).toContain("Invalid lab ID");
});

test("a dry run refuses a folder that already exists", async () => {
  mkdirSync(join(labs, id));
  expect(await refusal(id, "--from", "vanishing-cart", "--dry-run")).toBe(
    `labs/${id} already exists. Choose another ID.`,
  );
});

test.each(["stale-search", id])(
  "an existing labs/%s keeps its content",
  async (taken) => {
    mkdirSync(join(labs, id));
    writeFileSync(join(labs, id, "original.js"), "// My draft");
    expect(await refusal(taken, "--from", "vanishing-cart")).toBe(
      `labs/${taken} already exists. Choose another ID.`,
    );
  },
);

test("a copy that the catalog would reject is never written", async () => {
  const path = join(labs, "vanishing-cart", "view.json");
  const view = readFileSync(path, "utf8").replace('"quantity"', '"euros"');
  writeFileSync(path, view);
  expect(await refusal(id, "--from", "vanishing-cart")).toContain(
    `labs/${id}/view.json: fields[0].format`,
  );
});

test("a write that fails halfway removes the new folder", () => {
  const before = read(root);
  const files = { "manifest.json": "{}", "missing/view.json": "{}" };
  expect(() => createFolder(join(labs, id), files)).toThrow("ENOENT");
  expect(read(root)).toEqual(before);
});

test("the command reports a mistake on stderr", () => {
  const result = spawnSync(
    process.execPath,
    ["src/tooling/new-lab-cli.ts", "my-lab", "--from", "missing"],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain('Unknown lab "missing"');
});

test.each([["--help"], ["-h"], [id, "--from", "vanishing-cart", "--help"]])(
  "%j returns the usage and the list of labs without writing files",
  async (...args: string[]) => {
    const before = read(root);
    const output = await newLab(args, labs);
    expect(read(root)).toEqual(before);
    expect(output).toMatch(
      /^Usage: npm run new-lab -- <id> --from <lab> \[--title <text>\] \[--dry-run\]\n/,
    );
    for (const lab of catalog) expect(output).toContain(lab.id);
  },
);

test("the command prints help on stdout with exit code 0 and keeps invalid flags nonzero", () => {
  const help = spawnSync(
    process.execPath,
    ["src/tooling/new-lab-cli.ts", "--help"],
    { encoding: "utf8" },
  );
  expect(help.status).toBe(0);
  expect(help.stderr).toBe("");
  expect(help.stdout).toMatch(
    /^Usage: npm run new-lab -- <id> --from <lab> \[--title <text>\] \[--dry-run\]\n/,
  );
  for (const lab of catalog) expect(help.stdout).toContain(lab.id);

  for (const args of [["--unknown"], ["--help", "--unknown"]]) {
    const invalid = spawnSync(
      process.execPath,
      ["src/tooling/new-lab-cli.ts", ...args],
      { encoding: "utf8" },
    );
    expect(invalid.status).toBe(1);
    expect(invalid.stdout).toBe("");
    expect(invalid.stderr).toContain("Usage: npm run new-lab");
  }
});

test.each(catalog)("labs/$id has no TODO left from new-lab", (lab) => {
  const { title, report, author, debrief } = lab;
  const text = JSON.stringify({ title, report, author, debrief });
  expect(text).not.toContain("TODO");
});

test("prints relative routes for all four roles after scaffolding", async () => {
  const output = await newLab([id, "--from", "vanishing-cart"], labs);
  expect(output).toContain(`Role routes:\n  #/lab/${id}/detective\n  #/lab/${id}/developer\n  #/lab/${id}/tester\n  #/lab/${id}/reviewer`);
  const dry = await newLab([`${id}-dry`, "--from", "vanishing-cart", "--dry-run"], labs);
  expect(dry).not.toContain("Role routes:");
  expect(dry).not.toContain(`#/lab/${id}-dry/`);
});

test("--list groups every lab under its view kind and writes nothing", async () => {
  const before = read(root);
  const output = (await newLab(["--list"], labs)) as string;
  expect(read(root)).toEqual(before);

  const listed: Record<string, string[]> = {};
  let kind = "";
  for (const line of output.split("\n")) {
    if (line.endsWith(":")) listed[(kind = line.slice(0, -1))] = [];
    else listed[kind].push(line.trim());
  }
  expect(Object.keys(listed)).toEqual(["shop", "receipt", "search"]);
  expect(listed.shop).toContain("vanishing-cart");
  expect(listed.receipt).toContain("coupon-boundary");
  expect(listed.search).toContain("stale-search");
  for (const lab of catalog) expect(listed[lab.view.kind]).toContain(lab.id);
  expect(Object.values(listed).flat()).toHaveLength(catalog.length);
});

test.each(["shop", "receipt", "search"])("--list %s shows only that kind", async (kind) => {
  const before = read(root);
  const ids = catalog.filter((lab) => lab.view.kind === kind).map((lab) => `  ${lab.id}`);
  expect(await newLab(["--list", kind], labs)).toBe([`${kind}:`, ...ids].join("\n"));
  expect(read(root)).toEqual(before);
});

test("--list refuses an unknown kind and names the supported ones", async () => {
  expect(await refusal("--list", "cart")).toBe(
    'Unknown view kind "cart". Choose from shop, receipt, search.',
  );
});

test.each([
  [["--list", "shop", "search"]],
  [["--list", "--from", "vanishing-cart"]],
  [["--list", "--dry-run"]],
  [["--list", "--title", "My lab"]],
  [[id, "--from", "vanishing-cart", "--details"]],
  [[id, "--from", "vanishing-cart", "--dry-run", "--details"]],
])("%j gets the usage instead of a list", async (args: string[]) => {
  expect(await refusal(...args)).toMatch(/^Usage: npm run new-lab/);
});

test("--list --details shows each template's canonical fixture ID and title", async () => {
  const before = read(root);
  const output = (await newLab(["--list", "--details"], labs)) as string;
  expect(read(root)).toEqual(before);

  const vanishing = catalog.find((lab) => lab.id === "vanishing-cart")!;
  const vanishingExample = vanishing.fixtures.find(
    (fixture) => fixture.id === vanishing.example,
  )!;
  const stale = catalog.find((lab) => lab.id === "stale-search")!;
  const staleExample = stale.fixtures.find(
    (fixture) => fixture.id === stale.example,
  )!;

  expect(vanishingExample.id).not.toBe(staleExample.id);
  expect(output).toContain(
    `  ${vanishing.id} (example: ${vanishingExample.id} — ${vanishingExample.title})`,
  );
  expect(output).toContain(
    `  ${stale.id} (example: ${staleExample.id} — ${staleExample.title})`,
  );

  const receiptOnly = (await newLab(["--list", "receipt", "--details"], labs)) as string;
  const receiptLabs = catalog.filter((lab) => lab.view.kind === "receipt");
  expect(receiptOnly.split("\n")).toHaveLength(receiptLabs.length + 1);
  for (const lab of receiptLabs) {
    const example = lab.fixtures.find((fixture) => fixture.id === lab.example)!;
    expect(receiptOnly).toContain(
      `  ${lab.id} (example: ${example.id} — ${example.title})`,
    );
  }
});
