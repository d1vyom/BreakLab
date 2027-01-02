import { afterEach, describe, expect, it, vi } from "vitest";
import {
  claimMarker,
  expireAssignments,
  previewExpirations,
  type ExpiryApi,
  type LinkedPull,
} from "./assignment-expiry";
import { formatPreview, main } from "./preview-expiry";

afterEach(() => vi.unstubAllGlobals());

const now = new Date("2027-01-06T10:00:00Z");
const assigned = "2027-01-01T09:59:59Z";
const notified = "2027-01-01T10:00:00Z";
const pull = {
  author: { login: "learner" },
  repository: { nameWithOwner: "d1vyom/BreakLab" },
  state: "OPEN",
  createdAt: "2027-01-02T10:00:00Z",
};
type Claim = {
  labels?: string[];
  logins?: string[];
  noticed?: string | null;
  posted?: string;
  events?: { event: string; created_at: string }[];
  pulls?: LinkedPull[];
  current?: object;
  broken?: boolean;
};

// Every claim is by "Learner", and only 1 and 10 have expired.
const claims: Record<number, Claim> = {
  1: {},
  2: { noticed: "2027-01-01T10:00:00.001Z" },
  3: { noticed: null },
  4: { pulls: [pull] },
  5: {
    events: [
      { event: "assigned", created_at: assigned },
      { event: "unassigned", created_at: "2027-01-02T10:00:00Z" },
      { event: "assigned", created_at: "2027-01-02T11:00:00Z" },
    ],
  },
  6: { current: { state: "closed" } },
  7: { current: { assignees: [] } },
  8: { broken: true },
  9: { labels: [] },
  10: { logins: ["maintainer", "Learner"], pulls: [{ ...pull, state: "CLOSED" }] },
  11: { posted: "2027-01-03T10:00:00Z" },
};

function issue(number: number, latest = false) {
  const { labels = ["self-assign"], logins = ["Learner"], current } = claims[number];
  return {
    number,
    state: "open",
    labels: labels.map((name) => ({ name })),
    assignees: logins.map((login) => ({ login })),
    ...(latest && current),
  };
}
const comments = (number: number) => {
  const { noticed = notified, posted } = claims[number];
  return noticed
    ? [
        {
          body: "Assigned to @Learner.\n\n" + claimMarker("Learner"),
          user: { login: "github-actions[bot]" },
          created_at: noticed,
        },
        ...(posted
          ? [
              {
                body: "Still working on it.",
                user: { login: "Learner" },
                created_at: posted,
              },
            ]
          : []),
      ]
    : [];
};
const events = (number: number) =>
  (claims[number].events ?? [{ event: "assigned", created_at: assigned }]).map(
    (event) => ({ ...event, assignee: { login: "Learner" } }),
  );
const numbers = Object.keys(claims).map(Number);

function setup() {
  return {
    listClaimableIssues: async () => numbers.map((number) => issue(number)).reverse(),
    getIssue: async (number) => issue(number, true),
    listComments: async (number) => comments(number),
    listEvents: async (number) => events(number),
    listLinkedPulls: async (number) => {
      if (claims[number].broken) throw Error("GitHub lookup failed");
      return claims[number].pulls ?? [];
    },
    unassign: vi.fn<ExpiryApi["unassign"]>().mockResolvedValue(true),
    reply: vi.fn<ExpiryApi["reply"]>().mockResolvedValue(undefined),
  } satisfies ExpiryApi;
}

// Answers like GitHub, and refuses anything that could change it.
function github() {
  const json = (body: unknown) => Response.json(body);
  return vi.fn(async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/graphql") {
      const { query, variables } = JSON.parse(String(init.body));
      if (init.method !== "POST" || !/^\s*query\b/.test(query))
        throw Error("The preview tried to write");
      const { broken, pulls = [] } = claims[variables.number];
      if (broken) return json({ errors: [{ message: "Unavailable" }] });
      const timelineItems = {
        nodes: pulls.map((source) => ({ source })),
        pageInfo: { hasNextPage: false, endCursor: null },
      };
      return json({ data: { repository: { issue: { timelineItems } } } });
    }
    if (init.method !== "GET" || init.body)
      throw Error("The preview tried to write");
    const [, number, list] =
      /^\/repos\/d1vyom\/BreakLab\/issues(?:\/(\d+)(?:\/(\w+))?)?$/.exec(pathname)!;
    if (!number) {
      expect(searchParams.get("labels")).toBe("self-assign");
      return json(numbers.map((id) => issue(id)));
    }
    if (list === "comments") return json(comments(Number(number)));
    if (list === "events") return json(events(Number(number)));
    return json(issue(Number(number), true));
  });
}

describe("previewing expired claims", () => {
  it("picks the same claims as the live sweep", async () => {
    const live = setup();
    await expect(expireAssignments(live, now)).rejects.toThrow("#8");
    const released = live.unassign.mock.calls;
    expect(released).toEqual([
      [1, "Learner"],
      [10, "Learner"],
    ]);

    const { decisions, problems } = await previewExpirations(setup(), now);
    expect(
      decisions.filter((d) => d.release).map((d) => [d.issue, d.login]),
    ).toEqual(released);
    expect(problems).toEqual(["#8: Error: GitHub lookup failed"]);
  });

  it("leaves the same claims for a later run as the live sweep", async () => {
    const live = setup();
    await expect(expireAssignments(live, now, 1)).rejects.toThrow("#8");
    expect(live.unassign.mock.calls).toEqual([[1, "Learner"]]);

    const { decisions } = await previewExpirations(setup(), now, 1);
    expect(decisions.filter((d) => d.release).map((d) => d.issue)).toEqual([1]);
    expect(decisions).toContainEqual({
      issue: 10,
      login: "Learner",
      release: false,
      reason: "expired, but one run releases at most 1 claim(s)",
    });
  });

  it("never unassigns or comments, even when it is given the means to", async () => {
    const api = setup();
    await previewExpirations(api, now);
    expect(api.unassign).not.toHaveBeenCalled();
    expect(api.reply).not.toHaveBeenCalled();
  });

  it("only sends reads to GitHub and explains every claim", async () => {
    const fetchMock = github();
    vi.stubGlobal("fetch", fetchMock);
    const { output, failed } = await main("test-token", now);
    expect(output).toBe(`Expiry preview for 2027-01-06T10:00:00.000Z. Nothing was changed.

Would be released (2)
- #1 Learner: no linked open or merged pull request, and no update since 2027-01-01T10:00:00.000Z
- #10 Learner: no linked open or merged pull request, and no update since 2027-01-01T10:00:00.000Z

Would be kept (8)
- #2 Learner: can't expire before 2027-01-06T10:00:00.001Z
- #3 Learner: no expiry notice, so it is a manual or older assignment
- #4 Learner: has a linked open or merged pull request
- #5 Learner: the expiry notice does not belong to the current assignment
- #6 Learner: the issue is no longer open for self-assignment
- #7 Learner: no longer assigned
- #10 maintainer: no expiry notice, so it is a manual or older assignment
- #11 Learner: can't expire before 2027-01-08T10:00:00.000Z

Could not be checked (1)
- #8: Error: Could not verify linked pull requests for #8`);
    expect(failed).toBe(true);
    const sent = fetchMock.mock.calls.map(
      ([url, { method }]) => method + " " + new URL(url).pathname,
    );
    expect(new Set(sent.map((call) => call.replace(/\/\d+/g, "/N")))).toEqual(
      new Set([
        "GET /repos/d1vyom/BreakLab/issues",
        "GET /repos/d1vyom/BreakLab/issues/N",
        "GET /repos/d1vyom/BreakLab/issues/N/comments",
        "GET /repos/d1vyom/BreakLab/issues/N/events",
        "POST /graphql",
      ]),
    );
  });

  it("says so when there is nothing to check", () => {
    expect(formatPreview({ decisions: [], problems: [] }, now)).toBe(
      "Expiry preview for 2027-01-06T10:00:00.000Z. Nothing was changed.\n\nNo assigned claims.",
    );
  });

  it("needs a token", async () => {
    await expect(main(undefined, now)).rejects.toThrow("Set GH_TOKEN");
  });
});
