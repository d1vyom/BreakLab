import { resolve } from "node:path";
import { runnerImport } from "vite";

function parseArgs(args: string[]): {
  target?: string;
  all: boolean;
  folder: boolean;
  format: "text" | "json";
  fixture?: string;
} {
  const usage =
    "Usage: npm run report -- <lab-id> [--json] [--fixture <id>] | --folder <path> [--json] | --all [--json]";
  let format: "text" | "json" = "text";
  let all = false;
  let folder = false;
  let fixture: string | undefined;
  const positional: string[] = [];

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--json") format = "json";
    else if (arg === "--all") all = true;
    else if (arg === "--folder") folder = true;
    else if (arg === "--fixture") {
      const value = args[index + 1];
      if (value === undefined || value.startsWith("-"))
        throw new Error(`--fixture needs a fixture ID. ${usage}`);
      fixture = value;
      index++;
    } else if (arg.startsWith("--fixture=")) fixture = arg.slice("--fixture=".length);
    else if (arg.startsWith("-")) throw new Error(`Unknown flag "${arg}". ${usage}`);
    else positional.push(arg);
  }

  if (all) {
    if (positional.length > 0 || folder || fixture !== undefined)
      throw new Error(`--all audits the whole catalog and cannot be combined with a lab ID, --folder, or --fixture. ${usage}`);
    return { all, folder, format };
  }

  if (positional.length !== 1) throw new Error(usage);
  if (folder && fixture !== undefined)
    throw new Error(`--folder reports a whole lab, so --fixture does not apply. ${usage}`);
  return { target: positional[0], all, folder, format, fixture };
}

try {
  const { target, all, folder, format, fixture } = parseArgs(process.argv.slice(2));

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  );
  const { status, output } = all
    ? await module.reportAll(undefined, { format })
    : folder
      ? await module.reportFolder(target!, { format })
      : await module.report(target!, undefined, { format, fixture });
  if (status && !all) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
