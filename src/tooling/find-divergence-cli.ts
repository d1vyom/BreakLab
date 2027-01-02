import { resolve } from "node:path";
import { runnerImport } from "vite";

try {
  // Vite expands the raw file glob of the catalog, as it does for the report.
  const { module } = await runnerImport<typeof import("./find-divergence")>(
    resolve(import.meta.dirname, "find-divergence.ts"),
  );
  console.log(await module.run(process.argv.slice(2)));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
