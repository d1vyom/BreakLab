import type { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { checkPolicy, ghGet } from "./check-policy";

const repo = "d1vyom/BreakLab";
const file = ".github/policies/pr-notifications.json";
const payload = JSON.parse(readFileSync(file, "utf8"));
const { name } = payload;
const workflow = ".github/workflows/pr-notifications.yml";

/** What GitHub adds to the payload when it returns one policy. */
const live = (changes: object = {}) => ({
  id: 45423,
  target: "actions",
  source_type: "Repository",
  source: repo,
  created_at: "2026-12-31T10:00:00Z",
  updated_at: "2026-12-31T10:00:00Z",
  ...structuredClone(payload),
  ...changes,
});
const scope = (include: string[], exclude: string[] = []) => ({
  conditions: { workflow_path: { include, exclude } },
});
const events = (...allowed_events: string[]) => ({
  rules: [{ type: "restrict_action_events", parameters: { allowed_events } }],
});

function check(policy: unknown, list: object[] = [{ id: 45423, name }]) {
  const get = vi.fn((path: string) =>
    path.includes("?") ? { total_count: list.length, policies: list } : policy,
  );
  return { ...checkPolicy(repo, file, payload, get), get };
}

describe("policy drift check", () => {
  it("accepts a live policy that matches the checked-in payload", () => {
    const { status, output, get } = check(live(), [
      { id: 7, name: "Another policy" },
      { id: 45423, name },
    ]);
    expect(status).toBe(0);
    expect(output).toBe(`"${name}" (45423) matches ${file}.`);
    expect(get.mock.calls.flat()).toEqual([
      `repos/${repo}/actions/policies?has_parents=false&per_page=100&page=1`,
      `repos/${repo}/actions/policies/45423`,
    ]);
  });

  it("ignores the order of events", () => {
    expect(
      check(live(events("push", "pull_request_target", "workflow_run"))).status,
    ).toBe(0);
  });

  it("ignores reordered events while reporting an added workflow path", () => {
    const { status, output } = check(
      live({
        ...scope([workflow, ".github/workflows/checks.yml"]),
        ...events("push", "workflow_run", "pull_request_target"),
      }),
    );
    expect(status).toBe(1);
    expect(output.match(/^- .*$/gm)).toEqual([
      "- conditions.workflow_path.include",
    ]);
    expect(output).toContain(
      `live:       [".github/workflows/checks.yml","${workflow}"]\n`,
    );
  });

  it("reports a removed workflow path while ignoring event order", () => {
    const { status, output } = check(
      live({
        ...scope([]),
        ...events("workflow_run", "push", "pull_request_target"),
      }),
    );
    expect(status).toBe(1);
    expect(output.match(/^- .*$/gm)).toEqual([
      "- conditions.workflow_path.include",
    ]);
    expect(output).toContain("live:       []\n");
  });

  it("ignores the order of keys and entries in other rules", () => {
    const actors = (...allowed_actors: object[]) => ({
      ...payload,
      rules: [
        { type: "restrict_actions_actors", parameters: { allowed_actors } },
      ],
    });
    const get = (path: string) =>
      path.includes("?")
        ? { policies: [{ id: 45423, name }] }
        : actors({ type: "Team", id: 2 }, { type: "User", id: 1 });
    const expected = actors({ id: 1, type: "User" }, { id: 2, type: "Team" });
    expect(checkPolicy(repo, file, expected, get).status).toBe(0);
  });

  it.each([
    [
      "an added event",
      events("pull_request_target", "workflow_run", "push", "issue_comment"),
      "rules.restrict_action_events.allowed_events",
      '["issue_comment","pull_request_target","push","workflow_run"]',
    ],
    [
      "a removed event",
      events("workflow_run", "push"),
      "rules.restrict_action_events.allowed_events",
      '["push","workflow_run"]',
    ],
    [
      "a scope of every workflow",
      scope(["~ALL"]),
      "conditions.workflow_path.include",
      '["~ALL"]',
    ],
    [
      "one more workflow",
      scope([workflow, ".github/workflows/checks.yml"]),
      "conditions.workflow_path.include",
      `[".github/workflows/checks.yml","${workflow}"]`,
    ],
    [
      "an excluded workflow",
      scope([workflow], [workflow]),
      "conditions.workflow_path.exclude",
      `["${workflow}"]`,
    ],
    ["no scope", { conditions: {} }, "conditions.workflow_path", "not set"],
    [
      "a disabled policy",
      { enforcement: "disabled" },
      "enforcement",
      '"disabled"',
    ],
    [
      "a removed rule",
      { rules: [] },
      "rules.restrict_action_events",
      "not set",
    ],
    [
      "an added rule",
      { rules: [...payload.rules, { type: "require_lockfile" }] },
      "rules.require_lockfile",
      "{}",
    ],
  ])("reports %s and nothing else", (_, changes, path, value) => {
    const { status, output } = check(live(changes));
    expect(status).toBe(1);
    expect(output.match(/^- .*$/gm)).toEqual([`- ${path}`]);
    expect(output).toContain(`live:       ${value}\n`);
    expect(output).toContain("Nothing was changed.");
  });

  it("names every difference at once", () => {
    const { output } = check(live({ ...scope(["~ALL"]), ...events("push") }));
    expect(output.match(/^- .*$/gm)).toEqual([
      "- conditions.workflow_path.include",
      "- rules.restrict_action_events.allowed_events",
    ]);
  });

  it("reports an extra rule of another kind and only sends GET requests", () => {
    const extra = {
      type: "restrict_actions_actors",
      parameters: { allowed_actors: [{ id: 1, type: "User" }] },
    };
    const spawn = vi.fn((_: string, args: string[]) => ({
      status: 0,
      stderr: "",
      stdout: JSON.stringify(
        args.at(-1)!.includes("?")
          ? { policies: [{ id: 45423, name }] }
          : live({ rules: [...payload.rules, extra] }),
      ),
    }));
    const { status, output } = checkPolicy(repo, file, payload, (path) =>
      ghGet(path, spawn as unknown as typeof spawnSync),
    );

    expect(status).toBe(1);
    expect(output.match(/^- .*$/gm)).toEqual([
      "- rules.restrict_actions_actors",
    ]);
    expect(output).toContain(
      'live:       {"allowed_actors":[{"id":1,"type":"User"}]}\n',
    );
    // Every command sent to GitHub was a read.
    expect(spawn.mock.calls.map(([, args]) => args.slice(0, 3))).toEqual([
      ["api", "--method", "GET"],
      ["api", "--method", "GET"],
    ]);
  });

  it("reports a missing policy and lists the ones that exist", () => {
    const { status, output } = check(live(), [{ id: 7, name: "Renamed" }]);
    expect(status).toBe(1);
    expect(output).toContain(`No live policy is named "${name}".`);
    expect(output).toContain('live policies: "Renamed" (7)');
    expect(check(live(), []).output).toContain("live policies: none");
  });

  it("reports two policies with the same name", () => {
    const { status, output } = check(live(), [
      { id: 1, name },
      { id: 2, name },
    ]);
    expect(status).toBe(1);
    expect(output).toContain(`2 live policies are named "${name}": 1, 2`);
  });

  it("finds a policy on the second page", () => {
    const first = Array.from({ length: 100 }, (_, id) => ({
      id,
      name: `Policy ${id}`,
    }));
    const get = (path: string) => {
      if (path.endsWith("&page=1")) return { policies: first };
      if (path.endsWith("&page=2")) return { policies: [{ id: 45423, name }] };
      return live();
    };
    expect(checkPolicy(repo, file, payload, get).status).toBe(0);
  });

  it.each([
    ["an unknown answer", "text"],
    ["no conditions", { ...live(), conditions: undefined }],
    ["no rules", { ...live(), rules: undefined }],
    [
      "a repeated rule",
      { ...live(), rules: [...payload.rules, ...payload.rules] },
    ],
  ])("refuses to judge a policy with %s", (_, policy) => {
    expect(() => check(policy)).toThrow("The live policy");
  });

  it("refuses to judge an unknown list", () => {
    expect(() => checkPolicy(repo, file, payload, () => ({}))).toThrow(
      "did not return a list",
    );
    expect(() => check(live(), [{ name }])).toThrow("without ID or name");
  });
});

describe("reading through the GitHub CLI", () => {
  const run = (result: object) => {
    const spawn = vi.fn(() => ({
      status: 0,
      stdout: "",
      stderr: "",
      ...result,
    }));
    const read = () => ghGet("repos/a/b", spawn as unknown as typeof spawnSync);
    return { spawn, read };
  };

  it("only sends a GET request", () => {
    const { spawn, read } = run({ stdout: '{"id":1}' });
    expect(read()).toEqual({ id: 1 });
    expect(spawn).toHaveBeenCalledExactlyOnceWith(
      "gh",
      ["api", "--method", "GET", "repos/a/b"],
      expect.anything(),
    );
  });

  it("says that administrator access is needed when GitHub hides the policies", () => {
    const { read } = run({ status: 1, stderr: "gh: Not Found (HTTP 404)\n" });
    expect(read).toThrow(
      /^gh: Not Found \(HTTP 404\)\nOnly repository administrators/,
    );
  });

  it("passes on other failures", () => {
    expect(
      run({ status: 1, stderr: "gh: Server Error (HTTP 500)" }).read,
    ).toThrow(/^gh: Server Error \(HTTP 500\)$/);
    const missing = Object.assign(new Error("spawn gh"), { code: "ENOENT" });
    expect(run({ error: missing }).read).toThrow(
      "The GitHub CLI was not found.",
    );
  });

  it("reports a forbidden read with the admin hint and sends only GET", () => {
    const { spawn, read } = run({
      status: 1,
      stderr: "gh: Must have admin rights to Repository. (HTTP 403)\n",
    });
    expect(read).toThrow(
      /^gh: Must have admin rights to Repository\. \(HTTP 403\)\nOnly repository administrators/,
    );
    expect(spawn).toHaveBeenCalledExactlyOnceWith(
      "gh",
      ["api", "--method", "GET", "repos/a/b"],
      expect.anything(),
    );
  });
});

describe("a forbidden policy read", () => {
  it("stops before any comparison and never writes", () => {
    const get = vi.fn((path: string) => {
      if (path.includes("?")) throw new Error("gh: Forbidden (HTTP 403)");
      return live();
    });
    expect(() => checkPolicy(repo, file, payload, get)).toThrow(
      "gh: Forbidden (HTTP 403)",
    );
    expect(get).toHaveBeenCalledOnce();
  });
});

describe("quiet mode", () => {
  it("emits empty output on match while keeping default unchanged", () => {
    const get = (path: string) =>
      path.includes("?") ? { policies: [{ id: 45423, name }] } : live();
    expect(checkPolicy(repo, file, payload, get, { quiet: true })).toEqual({
      status: 0,
      output: "",
    });
    expect(checkPolicy(repo, file, payload, get)).toEqual({
      status: 0,
      output: `"${name}" (45423) matches ${file}.`,
    });
  });

  it("preserves diagnostics and status on drift or lookup failure", () => {
    const driftedGet = (path: string) =>
      path.includes("?")
        ? { policies: [{ id: 45423, name }] }
        : live({ enforcement: "disabled" });
    const quietDrift = checkPolicy(repo, file, payload, driftedGet, {
      quiet: true,
    });
    const normalDrift = checkPolicy(repo, file, payload, driftedGet);
    expect(quietDrift).toEqual(normalDrift);
    expect(quietDrift.status).toBe(1);
    expect(quietDrift.output).toContain("- enforcement");

    const failingGet = () => {
      throw new Error("gh: Server Error (HTTP 500)");
    };
    expect(() =>
      checkPolicy(repo, file, payload, failingGet, { quiet: true }),
    ).toThrow("gh: Server Error (HTTP 500)");
  });
});
