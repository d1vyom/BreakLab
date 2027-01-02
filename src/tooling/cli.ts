import { resolve } from "node:path";
import { runnerImport } from "vite";
import type { ReportFormat } from "./fixture-report";

function parseArgs(args: string[]): {
  target?: string;
  all: boolean;
  folder: boolean;
  details: boolean;
  controls: boolean;
  pairs: boolean;
  titles: boolean;
  groupFailures: boolean;
  format: ReportFormat;
  fixture?: string;
} {
  const usage =
    "Usage: npm run report -- <lab-id> [--json | --format markdown] [--details] [--controls] [--pairs] [--titles] [--group-failures] [--fixture <id>] | --folder <path> [--json | --format markdown] [--details] [--controls] [--pairs] [--titles] [--group-failures] | --all [--json] | --list";
  let format: ReportFormat = "text";
  let all = false;
  let folder = false;
  let details = false;
  let controls = false;
  let pairs = false;
  let titles = false;
  let groupFailures = false;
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
    else if (arg === "--pairs") pairs = true;
    else if (arg === "--titles") titles = true;
    else if (arg === "--group-failures") groupFailures = true;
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

  if (all) {
    if (
      positional.length > 0 ||
      folder ||
      fixture !== undefined ||
      format === "markdown" ||
      details ||
      controls ||
      pairs ||
      titles ||
      groupFailures
    )
      throw new Error(
        `--all audits the whole catalog and cannot be combined with a lab ID, --folder, --fixture, --format markdown, --details, --controls, --pairs, --titles, or --group-failures. ${usage}`,
      );
    return { all, folder, details, controls, pairs, titles, groupFailures, format };
  }

  if (positional.length !== 1) throw new Error(usage);
  if (folder && fixture !== undefined)
    throw new Error(`--folder reports a whole lab, so --fixture does not apply. ${usage}`);
  return {
    target: positional[0],
    all,
    folder,
    format,
    fixture,
    details,
    controls,
    pairs,
    titles,
    groupFailures,
  };
}

try {
  const args = process.argv.slice(2);
  const parsed = args.length === 1 && args[0] === "--list" ? undefined : parseArgs(args);

  // Let Vite expand the catalog's raw file glob only on modes that inspect the whole catalog at once.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  );
  let status: number;
  let output: string;
  if (parsed && "all" in parsed && parsed.all) {
    ({ status, output } = await module.reportAll(undefined, {
      format: parsed.format === "json" ? "json" : "text",
    }));
  } else if (parsed?.folder) {
    ({ status, output } = await module.reportFolder(parsed.target!, parsed));
  } else {
    const { module: content } = await runnerImport<typeof import("../content")>(
      resolve(import.meta.dirname, "../content/index.ts"),
    ).catch((error) => {
      throw new Error("Invalid catalog: " + error.message);
    });
    ({ status, output } = !parsed
      ? await module.list(content.catalog)
      : await module.report(parsed.target!, content.catalog, parsed));
  }
  if (status && !(parsed && "all" in parsed && parsed.all)) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
