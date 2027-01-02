import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { format } from "prettier";
import { catalog, decodeCatalog, id as labId, type Lab } from "../content";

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

const usage = `Usage: npm run new-lab -- <id> --from <lab> [--title <text>] [--dry-run]
       npm run new-lab -- --list [shop|receipt|search] [--details]
       npm run new-lab -- --help
Labs to start from: ${catalog.map((lab) => lab.id).join(", ")}`;

const kinds: Lab["view"]["kind"][] = ["shop", "receipt", "search"];

/** Lists the labs to start from by view kind, or only those of one kind. */
function listTemplates(only?: string, details = false) {
  const shown = only === undefined ? kinds : kinds.filter((kind) => kind === only);
  if (!shown.length)
    throw new Error(
      `Unknown view kind ${JSON.stringify(only)}. Choose from ${kinds.join(", ")}.`,
    );
  return shown
    .map((kind) => {
      const labs = catalog.filter((lab) => lab.view.kind === kind);
      return [
        `${kind}:`,
        ...labs.map((lab) => {
          if (!details) return `  ${lab.id}`;
          const example = lab.fixtures.find((fixture) => fixture.id === lab.example);
          if (!example) return `  ${lab.id}`;
          return `  ${lab.id} (example: ${example.id} — ${example.title})`;
        }),
      ].join("\n");
    })
    .join("\n");
}

// The manifest's own limit for its title, in src/content/index.ts.
const titleLimit = 120;

// parseArgs refuses an operand that starts with a hyphen, and a title like
// "-1 items" is a real title. Taking --title out first keeps that operand
// while still refusing a missing one.
function splitTitle(args: string[]) {
  const rest: string[] = [];
  let title: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--title") {
      const value = args[index + 1];
      // A missing operand, or the next option, is not a title.
      if (value === undefined || value.startsWith("--")) throw new Error(usage);
      title = value;
      index++;
    } else if (arg.startsWith("--title=")) title = arg.slice("--title=".length);
    else rest.push(arg);
  }
  return { rest, title };
}

function parse(args: string[]) {
  try {
    const { rest, title } = splitTitle(args);
    const { positionals, values } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        from: { type: "string" },
        "dry-run": { type: "boolean" },
        list: { type: "boolean" },
        details: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help) return { help: true as const };
    if (values.list) {
      const copying =
        values.from !== undefined || values["dry-run"] || title !== undefined;
      if (positionals.length <= 1 && !copying)
        return {
          help: false as const,
          list: true as const,
          kind: positionals[0],
          details: values.details === true,
        };
    } else if (
      positionals.length === 1 &&
      values.from !== undefined &&
      !values.details
    )
      return {
        help: false as const,
        list: false as const,
        id: positionals[0],
        from: values.from,
        title,
        dryRun: values["dry-run"] === true,
      };
  } catch {
    // An unknown option, or --from without a value.
  }
  throw new Error(usage);
}

// Prettier puts short arrays on one line, as in the shipped files.
function json(value: unknown) {
  return format(JSON.stringify(value, null, 2), { parser: "json" });
}

async function starter(
  id: string,
  read: (name: string) => string,
  title?: string,
) {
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
      ...(title === undefined ? {} : { title }),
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
  const parsed = parse(args);
  if (parsed.help) return usage;
  if (parsed.list) return listTemplates(parsed.kind, parsed.details);
  const { id, from, title, dryRun } = parsed;
  // Checked before the template is read, so a bad title writes nothing.
  if (title !== undefined && (title.trim() === "" || title.trim().length > titleLimit))
    throw new Error(
      `Invalid title ${JSON.stringify(title)}. Use 1 to ${titleLimit} characters.`,
    );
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

  const files = await starter(
    id,
    (name) => readFileSync(join(labs, from, name), "utf8"),
    title?.trim(),
  );
  // Throws if the app could not load the new lab. Nothing is written yet.
  decodeCatalog(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`labs/${id}/${name}`, text]),
    ),
  );
  const names = Object.keys(files).map((name) => "  " + name);
  // A dry run stops here, so the list can be read before anything is written.
  if (dryRun) {
    if (existsSync(join(labs, id)))
      throw new Error(`labs/${id} already exists. Choose another ID.`);
    return `Would create labs/${id} from ${from}:\n${names.join("\n")}`;
  }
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
  npm run report -- ${id}

Role routes:
  #/lab/${id}/detective
  #/lab/${id}/developer
  #/lab/${id}/tester
  #/lab/${id}/reviewer`;
}
