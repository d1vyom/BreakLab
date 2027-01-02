import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { compareFolders, run } from "./compare-labs";
import { readLabAtRef } from "./git-lab";

const id = "vanishing-cart";
let root: string;
let repo: string;
let old: string;

let env: Record<string, string> = {};

function git(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    "git",
    [
      ...["-c", "user.name=Test", "-c", "user.email=test@example.com"],
      ...["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"],
      ...args,
    ],
    {
      cwd: repo,
      encoding: "utf8",
      // A second index, so building a commit does not touch the real one.
      env: { ...process.env, ...env },
    },
  );
  if (status !== 0) throw new Error(stderr);
  return stdout.trim();
}
const file = (name: string) => join(repo, "labs", id, name);
function edit(name: string, change: (value: Record<string, unknown>) => void) {
  const value = JSON.parse(readFileSync(file(name), "utf8"));
  change(value);
  writeFileSync(file(name), JSON.stringify(value, null, 2));
}
const commit = (message: string) => {
  git("add", "-A");
  git("commit", "-q", "-m", message);
};

// main has the shipped lab and "next" a new revision of it. After that the
// checkout gets a staged, an unstaged and an untracked change.
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "breaklab-refs-"));
  repo = join(root, "repo");
  old = join(root, "old");
  cpSync(join("labs", id), join(repo, "labs", id), { recursive: true });
  cpSync(join("labs", id), old, { recursive: true });
  git("init", "-q", "-b", "main");
  commit("first");
  git("tag", "-a", "v1", "-m", "first version");
  git("switch", "-q", "-c", "next");
  edit("manifest.json", (manifest) => {
    manifest.revision = 2;
    // The rupee sign takes three bytes, so a size in characters would be wrong.
    manifest.title = "The ₹ cart that forgets";
  });
  edit("fixtures.json", (fixtures) => {
    (fixtures as unknown as unknown[]).splice(
      (fixtures as unknown as { id: string }[]).findIndex(
        (fixture) => fixture.id === "single",
      ),
      1,
    );
  });
  commit("second");
  cpSync(join(repo, "labs", id), join(root, "new"), { recursive: true });
  git("switch", "-q", "main");

  edit("manifest.json", (manifest) => (manifest.title = "Staged"));
  git("add", "-A");
  edit("manifest.json", (manifest) => (manifest.title = "Not staged"));
  writeFileSync(join(repo, "untracked.txt"), "keep me");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const snapshot = () => ({
  head: git("rev-parse", "HEAD"),
  branch: git("branch", "--show-current"),
  refs: git("for-each-ref"),
  staged: git("diff", "--cached"),
  status: git("status", "--porcelain"),
  index: readFileSync(join(repo, ".git", "index"), "base64"),
  files: readdirSync(join(repo, "labs", id))
    .sort()
    .map((name) => [name, readFileSync(file(name), "base64")]),
});

test("--audit works for two refs as for two folders", async () => {
  const report = await run(["--refs", "main", "next", id, "--audit"], repo);
  expect(report).toContain("Original code in the audit");
  expect(report).toBe(await run([old, join(root, "new"), "--audit"]));
});

test("two refs give the same report as two folders", () => {
  const folders = [old, join(root, "new")];
  for (const flags of [[], ["--json"], ["--sections"], ["--outcomes"]]) {
    const report = compareFolders(["--refs", "main", "next", id, ...flags], repo);
    expect(report).toBe(compareFolders([...folders, ...flags]));
  }
  expect(compareFolders(["--refs", "main", "next", id], repo)).toBe(`Lab: ${id}
Revision: 1 -> 2

Changes that can affect saved evidence
Fixtures:
- removed: single

Wording, labels, credits and order
- changed: title

This report does not decide the revision. That is up to the author.`);
});

test("the checkout, the index and the refs stay as they are", () => {
  const before = snapshot();
  expect(before.status).toContain("MM labs/vanishing-cart/manifest.json");
  compareFolders(["--refs", "main", "next", id], repo);
  expect(() => compareFolders(["--refs", "main", "nope", id], repo)).toThrow();
  expect(snapshot()).toEqual(before);
});

test("uncommitted edits are not compared", () => {
  const report = compareFolders(["--refs", "HEAD", "main", id], repo);
  expect(report).not.toContain("changed");
});

test("accepts a tag, a hash and a parent, from any folder of the repository", () => {
  const hash = git("rev-parse", "next");
  const expected = compareFolders(["--refs", "main", "next", id], repo);
  for (const [a, b] of [
    ["v1", hash],
    ["next~1", hash.slice(0, 12)],
    ["refs/heads/main", "refs/heads/next"],
  ])
    expect(compareFolders(["--refs", a, b, id], join(repo, "labs"))).toBe(expected);
});

test.each([
  ["nope"],
  ["main..next"],
  ["main:labs"],
  ["^main"],
  [""],
  ["main next"],
])("refuses the ref %j and says which side it was", (ref) => {
  const message = (name: string) =>
    `Cannot read ${id} at the "${name}" ref ${ref}\nThis is not a commit, branch or tag`;
  expect(() => compareFolders(["--refs", ref, "next", id], repo)).toThrow(
    message("before"),
  );
  expect(() => compareFolders(["--refs", "main", ref, id], repo)).toThrow(
    message("after"),
  );
});

test("a ref cannot become a Git option", () => {
  const target = join(root, "written");
  expect(() =>
    compareFolders(["--refs", "--", `--output=${target}`, "next", id], repo),
  ).toThrow("This is not a commit, branch or tag");
  expect(readdirSync(root)).not.toContain("written");
});

test.each([["../labs/vanishing-cart"], ["labs/vanishing-cart"], ["*"], ["."], [""]])(
  "refuses %j as a lab ID",
  (value) => {
    expect(() => compareFolders(["--refs", "main", "next", value], repo)).toThrow(
      `"${value}" is not a valid lab ID.`,
    );
  },
);

test("says when the lab does not exist at a ref", () => {
  expect(() =>
    compareFolders(["--refs", "main", "next", "stale-search"], repo),
  ).toThrow(
    'Cannot read stale-search at the "before" ref main\nThere are no lab files in labs/stale-search/ at this commit.',
  );
});

test("a tab in a file name does not replace another file", () => {
  // Windows cannot create this file, so it only goes into a commit of the
  // temporary repository.
  let odd: string;
  env = { GIT_INDEX_FILE: join(root, "other-index") };
  try {
    git("read-tree", "main");
    const blob = git("rev-parse", `main:labs/${id}/reference.js`);
    const path = `labs/${id}/original.js\tscratch.js`;
    git(
      ...["-c", "core.protectNTFS=false", "update-index", "--add"],
      ...["--cacheinfo", `100644,${blob},${path}`],
    );
    odd = git("commit-tree", git("write-tree"), "-m", "odd name");
  } finally {
    env = {};
  }
  expect(Object.keys(readLabAtRef(odd, id, repo))).toContain("original.js\tscratch.js");
  expect(JSON.parse(compareFolders(["--refs", "main", odd, id, "--json"], repo))).toMatchObject({
    evidence: [],
  });
});

test("needs a Git repository", () => {
  const plain = join(root, "plain");
  mkdirSync(plain);
  expect(() => compareFolders(["--refs", "main", "next", id], plain)).toThrow(
    "Run this inside a Git repository.",
  );
});

test("the command takes two refs and a lab ID", () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["src/tooling/compare-labs-cli.ts", ...args], {
      encoding: "utf8",
    });
  const same = run("--refs", "HEAD", "HEAD", id, "--json");
  expect(same).toMatchObject({ status: 0, stderr: "" });
  expect(JSON.parse(same.stdout)).toMatchObject({ labId: id, evidence: [] });

  const short = run("--refs", "HEAD", "HEAD");
  expect(short).toMatchObject({ status: 1, stdout: "" });
  expect(short.stderr).toContain("--refs <before-ref> <after-ref> <lab-id>");
}, 30_000);
