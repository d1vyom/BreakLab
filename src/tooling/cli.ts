import { resolve } from "node:path";
import { runnerImport } from "vite";
import type { ReportFormat } from "./fixture-report";

function parseArgs(args: string[]): {
  target: string;
  folder: boolean;
  details: boolean;
  controls: boolean;
  pairs: boolean;
  titles: boolean;
  groupFailures: boolean;
  notes: boolean;
  format: ReportFormat;
  fixture?: string;
} {
  const usage =
    "Usage: npm run report -- <lab-id> [--json | --format markdown] [--details] [--controls] [--pairs] [--titles] [--group-failures] [--notes] [--fixture <id>] | --folder <path> [--json | --format markdown] [--details] [--controls] [--pairs] [--titles] [--group-failures] [--notes] | --list";
  let format: ReportFormat = "text";
  let folder = false;
  let details = false;
  let controls = false;
  let pairs = false;
  let titles = false;
  let groupFailures = false;
  let notes = false;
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
    } else if (arg === "--details") details = true;
    else if (arg === "--controls") controls = true;
    else if (arg === "--pairs") pairs = true;
    else if (arg === "--titles") titles = true;
    else if (arg === "--group-failures") groupFailures = true;
    else if (arg === "--notes") notes = true;
    else if (arg === "--folder") folder = true;
    else if (arg === "--fixture" || arg.startsWith("--fixture=")) {
      if (fixture !== undefined)
        throw new Error(`--fixture can only be given once. ${usage}`);
      if (arg === "--fixture") {
        const value = args[index + 1];
        if (value === undefined || value.startsWith("-"))
          throw new Error(`--fixture needs a fixture ID. ${usage}`);
        fixture = value;
        index++;
      } else fixture = arg.slice("--fixture=".length);
    } else if (arg.startsWith("-")) throw new Error(`Unknown flag "${arg}". ${usage}`);
    else positional.push(arg);
  }

  if (positional.length !== 1) throw new Error(usage);
  if (folder && fixture !== undefined)
    throw new Error(`--folder reports a whole lab, so --fixture does not apply. ${usage}`);
  if (notes && format !== "markdown")
    throw new Error(`--notes needs --format markdown. ${usage}`);
  return { target: positional[0], folder, format, fixture, details, controls, pairs, titles, groupFailures, notes };
}

try {
  const args = process.argv.slice(2);
  const parsed = args.length === 1 && args[0] === "--list" ? undefined : parseArgs(args);

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  ).catch((error) => {
    throw new Error("Invalid catalog: " + error.message);
  });
  const { status, output } = !parsed
    ? module.list()
    : parsed.folder
      ? await module.reportFolder(parsed.target, parsed)
      : await module.report(parsed.target, undefined, parsed);
  if (status) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
