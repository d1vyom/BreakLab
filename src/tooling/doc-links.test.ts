import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { checkDocLabLinks, REPO_SITE_ORIGIN } from "./doc-links";

test("README.md and CONTRIBUTING.md link only to shipped labs and valid roles", () => {
  const docs = {
    "README.md": readFileSync("README.md", "utf8"),
    "CONTRIBUTING.md": readFileSync("CONTRIBUTING.md", "utf8"),
  };
  const result = checkDocLabLinks(docs);
  expect(result.checked).toBeGreaterThan(0);
  expect(result.errors).toEqual([]);
  expect(result.ok).toBe(true);
});

test("flags obsolete lab folder and workshop route links", () => {
  const result = checkDocLabLinks({
    "DOC.md": [
      `See [old folder](labs/deleted-lab/manifest.json) for details.`,
      `Open [old route](${REPO_SITE_ORIGIN}/#/lab/renamed-lab/detective).`,
      `Open [bad role](#/lab/vanishing-cart/admin).`,
      `Open [valid](./labs/vanishing-cart/view.json).`,
    ].join("\n"),
  });
  expect(result.ok).toBe(false);
  expect(result.checked).toBe(4);
  expect(result.errors).toEqual([
    {
      file: "DOC.md",
      line: 1,
      target: "labs/deleted-lab/manifest.json",
      reason: 'Unknown lab ID "deleted-lab"',
    },
    {
      file: "DOC.md",
      line: 2,
      target: `${REPO_SITE_ORIGIN}/#/lab/renamed-lab/detective`,
      reason: 'Unknown lab ID "renamed-lab"',
    },
    {
      file: "DOC.md",
      line: 3,
      target: "#/lab/vanishing-cart/admin",
      reason: 'Unknown role "admin" (expected one of detective, developer, tester, reviewer)',
    },
  ]);
});

test("ignores unrelated external URLs without network access", () => {
  const result = checkDocLabLinks({
    "EXT.md": [
      "Read [external](https://example.com/labs/not-a-lab).",
      "See [other repo](https://github.com/other/project/#/lab/missing/detective).",
      "See [directory](https://breaklab-three.vercel.app/#/labs).",
    ].join("\n"),
  });
  expect(result.ok).toBe(true);
  expect(result.checked).toBe(0);
  expect(result.errors).toEqual([]);
});
