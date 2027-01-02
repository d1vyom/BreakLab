import { resolve } from "node:path";
import { runnerImport } from "vite";
import type { ReportFormat } from "./fixture-report";

function parseArgs(args: string[]): {
  target?: string;
  all: boolean;
  folder: boolean;
  details: boolean;
  controls: boolean;
  format: ReportFormat;
  fixture?: string;
} {
  const usage =
    "Usage: npm run report -- <lab-id> [--json | --format markdown] [--details] [--controls] [--fixture <id>] | --folder <path> [--json | --format markdown] [--details] [--controls] | --all [--json]";
  let format: ReportFormat = "text";
  let all = false;
  let folder = false;
  let details = false;
  let controls = false;
  let fixture: string | undefined;
  const positional: string[] = [];

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--json") {
      if (format === "markdown")
        throw new Error(`--json and --format markdown cannot be used together. ${usage}`);
      format = "json";
    } else if (arg === "--format" || arg.startsWith("--format=")) {
      const value =
        arg === "--format" ? args[++index] : arg.slice("--format=".length);
      if (value !== "markdown")
        throw new Error(`--format requires markdown. ${usage}`);
      if (format === "json")
        throw new Error(`--json and --format markdown cannot be used together. ${usage}`);
      format = "markdown";
    } else if (arg === "--all") all = true;
    else if (arg === "--details") details = true;
    else if (arg === "--controls") controls = true;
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
    if (
      positional.length > 0 ||
      folder ||
      fixture !== undefined ||
      format === "markdown" ||
      details ||
      controls
    )
      throw new Error(
        `--all audits the whole catalog and cannot be combined with a lab ID, --folder, --fixture, --format markdown, --details, or --controls. ${usage}`,
      );
    return { all, folder, details, controls, format };
  }

  if (positional.length !== 1) throw new Error(usage);
  if (folder && fixture !== undefined)
    throw new Error(`--folder reports a whole lab, so --fixture does not apply. ${usage}`);
  return { target: positional[0], all, folder, format, fixture, details, controls };
}

try {
  const { target, all, folder, format, fixture, details, controls } = parseArgs(
    process.argv.slice(2),
  );

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  );
  const { status, output } = all
    ? await module.reportAll(undefined, { format: format === "json" ? "json" : "text" })
    : folder
      ? await module.reportFolder(target!, { format, details, controls })
      : await module.report(target!, undefined, { format, fixture, details, controls });
  if (status && !all) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
