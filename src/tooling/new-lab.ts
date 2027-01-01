import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { format } from "prettier";
import { catalog, decodeCatalog, id as labId } from "../content";

const placeholders = {
  title: "TODO: Name your lab",
  report: "TODO: Describe the symptom in the words of a user.",
  author: {
    name: "TODO: Your name",
    // GitHub does not allow two hyphens in a row, so this is never a real person.
    url: "https://github.com/TODO--your-username",
  },
  debrief: "TODO: Explain the cause, the repair and the test that proves it.",
};

// Windows keeps these names for devices, so nobody could check out such a
// folder there.
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

const usage = `Usage: npm run new-lab -- <id> --from <lab>
Labs to start from: ${catalog.map((lab) => lab.id).join(", ")}`;

function parse(args: string[]) {
  try {
    const { positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: { from: { type: "string" } },
    });
    if (positionals.length === 1 && values.from !== undefined)
      return { id: positionals[0], from: values.from };
  } catch {
    // An unknown option, or --from without a value.
  }
  throw new Error(usage);
}

// Prettier puts short arrays on one line, as in the shipped files.
function json(value: unknown) {
  return format(JSON.stringify(value, null, 2), { parser: "json" });
}

async function starter(id: string, read: (name: string) => string) {
  const candidates: { id: string }[] = JSON.parse(read("candidates.json"));
  const fixtures: { outcomes: object }[] = JSON.parse(read("fixtures.json"));
  const patches = new Map(candidates.map((c, i) => [c.id, `patch-${i + 1}`]));
  const rename = (name: string) => patches.get(name) ?? name;
  return {
    "manifest.json": await json({
      ...JSON.parse(read("manifest.json")),
      id,
      revision: 1,
      ...placeholders,
      // Leaves the key out. These people did not work on the new lab.
      credits: undefined,
    }),
    "view.json": read("view.json"),
    "original.js": read("original.js"),
    "reference.js": read("reference.js"),
    "candidates.json": await json(
      candidates.map((c) => ({ ...c, id: rename(c.id) })),
    ),
    ...Object.fromEntries(
      Array.from(patches, ([old, name]) => [`${name}.js`, read(`${old}.js`)]),
    ),
    "fixtures.json": await json(
      fixtures.map((f) => ({
        ...f,
        outcomes: Object.fromEntries(
          Object.entries(f.outcomes).map(([name, o]) => [rename(name), o]),
        ),
      })),
    ),
  };
}

/** Writes a new folder with these files, or nothing at all. */
export function createFolder(folder: string, files: Record<string, string>) {
  // Fails if the folder exists. Two runs at once cannot share it, and the
  // cleanup below only removes what this run wrote.
  mkdirSync(folder);
  try {
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(folder, name), text);
  } catch (error) {
    rmSync(folder, { recursive: true });
    throw error;
  }
}

/** Copies a shipped lab to a new folder in `labs` and returns the next steps. */
export async function newLab(args: string[], labs: string) {
  const { id, from } = parse(args);
  // Check both names before they become part of a path.
  if (!labId.safeParse(id).success)
    throw new Error(
      `Invalid lab ID ${JSON.stringify(id)}. Start with a letter and use only lowercase letters, digits and hyphens, at most 50 characters.`,
    );
  if (reserved.test(id))
    throw new Error(
      `Windows cannot use ${JSON.stringify(id)} as a folder name. Choose another ID.`,
    );
  if (!catalog.some((lab) => lab.id === from))
    throw new Error(`Unknown lab ${JSON.stringify(from)}.\n${usage}`);

  const files = await starter(id, (name) =>
    readFileSync(join(labs, from, name), "utf8"),
  );
  // Throws if the app could not load the new lab. Nothing is written yet.
  decodeCatalog(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`labs/${id}/${name}`, text]),
    ),
  );
  try {
    createFolder(join(labs, id), files);
  } catch (error) {
    // Folders are named after their lab, so this also means the ID is taken.
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error(`labs/${id} already exists. Choose another ID.`, {
        cause: error,
      });
    throw error;
  }

  const names = Object.keys(files).map((name) => "  " + name);
  return `Created labs/${id} from ${from}:
${names.join("\n")}

It still teaches the bug of ${from}. To make it an original lab, edit:
- manifest.json: every TODO, then the other fields except id and revision
- view.json: initial state, fields and controls
- original.js and reference.js: your bug and its repair
- candidates.json and the patch files: your patches, verdicts and pitfalls
- fixtures.json: your cases with every expected state and outcome

CONTRIBUTING.md explains each file. Check the lab after every step:
  npm test -- src/content/catalog.test.ts -t "audit lab ${id}$"
  npm run report -- ${id}`;
}
