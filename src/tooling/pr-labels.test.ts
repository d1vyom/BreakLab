import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { labelPull, references, type LabelApi } from "./pr-labels";

const issue = (number: number, labels: string[], repo = "d1vyom/BreakLab") => ({
  number,
  labels,
  repo,
});
const pull = {
  state: "OPEN",
  title: "Fix the cart",
  body: "Refs #100",
  labels: ["documentation"],
  linked: [issue(101, ["Hard", "woc-2027"])],
};

function setup(pr = pull) {
  return {
    readPull: vi.fn<LabelApi["readPull"]>().mockResolvedValue(pr),
    readIssue: vi
      .fn<LabelApi["readIssue"]>()
      .mockResolvedValue(issue(100, ["Easy"])),
    add: vi.fn<LabelApi["add"]>().mockResolvedValue(undefined),
    remove: vi.fn<LabelApi["remove"]>().mockResolvedValue(undefined),
  };
}

it("prefers a local linked issue and preserves unrelated labels", async () => {
  const api = setup();
  const plan = await labelPull(api, 42);
  expect(plan).toMatchObject({
    difficulty: "Hard",
    added: ["SWoC27", "Hard"],
    removed: [],
  });
  expect(api.readIssue).not.toHaveBeenCalled();
  expect(api.add).toHaveBeenCalledExactlyOnceWith(42, ["SWoC27", "Hard"]);
  expect(api.remove).not.toHaveBeenCalled();
});

it("recognizes only local issue references outside code and HTML comments", () => {
  expect(
    references(
      "Fix #100",
      "Refs d1vyom/BreakLab#101 and https://github.com/d1vyom/BreakLab/issues/102\n" +
        "other/BreakLab#103 https://github.com/d1vyom/BreakLab/pull/104\n" +
        "<!-- #105 -->\n`#106`\n```md\n#107\n```\n" +
        "https://github.com/other/BreakLab/issues/108",
    ),
  ).toEqual([100, 101, 102]);
});

it("uses a plain local reference and replaces only a mismatched difficulty", async () => {
  const api = setup({
    ...pull,
    linked: [],
    labels: ["SWoC27", "Hard", "documentation"],
  });
  const plan = await labelPull(api, 42);
  expect(plan).toMatchObject({ difficulty: "Easy", removed: ["Hard"] });
  expect(api.add).toHaveBeenCalledExactlyOnceWith(42, ["Easy"]);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith(42, "Hard");
});

it("does not guess on conflicting difficulty labels", async () => {
  const api = setup({
    ...pull,
    linked: [issue(100, ["Easy"]), issue(101, ["Hard"])],
  });
  const plan = await labelPull(api, 42);
  expect(plan).toMatchObject({
    difficulty: null,
    reason: "conflicting issue difficulties",
  });
  expect(api.add).toHaveBeenCalledExactlyOnceWith(42, ["SWoC27"]);
  expect(api.remove).not.toHaveBeenCalled();
});

it("does not copy a difficulty from a linked issue in another repository", async () => {
  const api = setup({
    ...pull,
    body: "Refs unrelated/BreakLab#100",
    linked: [issue(100, ["Easy"], "unrelated/BreakLab")],
  });
  await expect(labelPull(api, 42)).resolves.toMatchObject({ difficulty: null });
  expect(api.readIssue).not.toHaveBeenCalled();
  expect(api.add).toHaveBeenCalledExactlyOnceWith(42, ["SWoC27"]);
});

it("skips a closed PR and makes no changes for an already matching PR", async () => {
  const closed = setup({ ...pull, state: "CLOSED" });
  await expect(labelPull(closed, 42)).resolves.toBeNull();
  expect(closed.add).not.toHaveBeenCalled();
  const matched = setup({
    ...pull,
    labels: ["Hard", "SWoC27", "documentation"],
  });
  await expect(labelPull(matched, 42)).resolves.toMatchObject({
    added: [],
    removed: [],
  });
  expect(matched.add).not.toHaveBeenCalled();
  expect(matched.remove).not.toHaveBeenCalled();
});

it("previews the backfill without modifying labels", async () => {
  const api = setup();
  expect(await labelPull(api, 42, true)).toMatchObject({
    difficulty: "Hard",
    added: ["SWoC27", "Hard"],
  });
  expect(api.add).not.toHaveBeenCalled();
  expect(api.remove).not.toHaveBeenCalled();
});
it("uses the existing trusted workflow for label writes on PR metadata events", () => {
  const workflow = readFileSync(".github/workflows/pr-notifications.yml", "utf8");
  expect(workflow).toContain("ref: ${{ github.workflow_sha }}");
  expect(workflow).toContain("persist-credentials: false");
  expect(workflow).toContain("pull-requests: write");
  expect(workflow).toContain("github.event_name == 'pull_request_target'");
  expect(workflow).toContain("run: node src/tooling/pr-labels.ts");
});
