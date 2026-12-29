import { resolve } from "node:path";
import { runnerImport } from "vite";

try {
  const [arg, ...extra] = process.argv.slice(2);
  if (!arg || extra.length || (arg.startsWith("-") && arg !== "--list"))
    throw new Error("Usage: npm run report -- <lab-id> | --list");

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  ).catch((error) => {
    throw new Error("Invalid catalog: " + error.message);
  });
  const { status, output } =
    arg === "--list" ? module.list() : await module.report(arg);
  if (status) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
