import { resolve } from "node:path";
import { runnerImport } from "vite";

try {
  // Vite expands the raw file glob of the catalog, as it does for the report.
  const { module } = await runnerImport<typeof import("./new-lab")>(
    resolve(import.meta.dirname, "new-lab.ts"),
  );
  const labs = resolve(import.meta.dirname, "../../labs");
  console.log(await module.newLab(process.argv.slice(2), labs));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
