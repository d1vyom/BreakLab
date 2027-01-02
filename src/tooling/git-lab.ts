import { spawnSync } from "node:child_process";
import { extname } from "node:path";

function git(cwd: string, args: string[], input?: string) {
  const { status, stdout, stderr, error } = spawnSync("git", args, {
    cwd,
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (error)
    throw new Error(
      (error as NodeJS.ErrnoException).code === "ENOENT"
        ? "Git was not found."
        : error.message,
      { cause: error },
    );
  return { ok: status === 0, stdout, stderr: stderr.toString().trim() };
}

/** Reads blobs with one Git process. Each comes as "<hash> blob <size>\n<content>\n". */
function readBlobs(cwd: string, hashes: string[]): string[] {
  const { ok, stdout, stderr } = git(
    cwd,
    ["cat-file", "--batch"],
    hashes.join("\n") + "\n",
  );
  if (!ok) throw new Error(stderr);
  let offset = 0;
  return hashes.map((hash) => {
    const start = stdout.indexOf("\n", offset) + 1;
    const header = stdout.toString("utf8", offset, start).trim();
    const size = /^[0-9a-f]+ blob (\d+)$/.exec(header)?.[1];
    if (size === undefined) throw new Error(`Git could not read ${hash}.`);
    // The size counts bytes, so slice before decoding.
    const end = start + Number(size);
    offset = end + 1;
    return stdout.toString("utf8", start, end);
  });
}

/**
 * Reads the .json and .js files of one lab at a Git ref. It only asks Git for
 * stored objects, so it never touches the working tree, the index or HEAD.
 * `id` must be a valid lab ID, because it becomes part of a path.
 */
export function readLabAtRef(
  ref: string,
  id: string,
  cwd: string,
): Record<string, string> {
  if (!git(cwd, ["rev-parse", "--git-dir"]).ok)
    throw new Error("Run this inside a Git repository.");
  // After --end-of-options a ref that starts with "-" cannot become a flag.
  const commit = git(cwd, [
    "rev-parse",
    "--verify",
    "--quiet",
    "--end-of-options",
    `${ref}^{commit}`,
  ]);
  const hash = commit.stdout.toString().trim();
  // A range such as a..b must not pass as one commit.
  if (!commit.ok || !/^[0-9a-f]{40,64}$/.test(hash))
    throw new Error("This is not a commit, branch or tag in this repository.");

  const folder = `labs/${id}/`;
  const tree = git(cwd, ["ls-tree", "-z", "--full-tree", hash, "--", folder]);
  if (!tree.ok) throw new Error(tree.stderr);
  const found: { name: string; object: string }[] = [];
  for (const line of tree.stdout.toString().split("\0").filter(Boolean)) {
    // Only the first tab is a separator. A file name can contain one too.
    const tab = line.indexOf("\t");
    const [mode, , object] = line.slice(0, tab).split(" ");
    const path = line.slice(tab + 1);
    // Regular files only: no folders, symlinks or submodules.
    if (mode.startsWith("100") && [".json", ".js"].includes(extname(path)))
      found.push({ name: path.slice(folder.length), object });
  }
  if (!found.length)
    throw new Error(`There are no lab files in ${folder} at this commit.`);
  const texts = readBlobs(
    cwd,
    found.map(({ object }) => object),
  );
  return Object.fromEntries(found.map(({ name }, i) => [name, texts[i]]));
}
