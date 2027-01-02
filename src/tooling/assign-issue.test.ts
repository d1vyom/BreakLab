import { afterEach, describe, expect, it, vi } from "vitest";
import {
  githubApi,
  handleAssignment,
  type AssignmentEvent,
} from "./assign-issue";
import { expireAssignments } from "./assignment-expiry";

const event: AssignmentEvent = {
  action: "created",
  issue: { number: 23 },
  comment: { body: "/assign", user: { login: "learner", type: "User" } },
};

const open = {
  state: "open",
  labels: [{ name: "self-assign" }],
  assignees: [],
};

const replyFooter =
  "Please join the [BreakLab WhatsApp discussion group](https://chat.whatsapp.com/J1kCN1IrLVi64zhe4EKOyc) for project updates and support.\n\n" +
  "Also, A star on this repository would be appreciated!";
const assignFooter =
  "Open a linked pull request within 5 days of claiming an issue. If you need more time, post a progress update on the issue. The bot releases your assignment after 5 days without an update if you have no linked open or merged pull request.\n\n" +
  replyFooter;
const confirmedFooter =
  assignFooter + "\n\n<!-- breaklab-assignment-expiry:v1:learner -->";

function setup() {
  return {
    getIssue: vi.fn().mockResolvedValue(open),
    listAssigned: vi.fn().mockResolvedValue([]),
    assign: vi.fn().mockResolvedValue(true),
    unassign: vi.fn().mockResolvedValue(true),
    reply: vi.fn().mockResolvedValue(undefined),
  };
}

describe("standalone assignment commands", () => {
  it.each([" /assign", "\t/assign", "/assign\n", " \t/assign \r\n"])(
    "accepts %j as /assign",
    async (body) => {
      const api = setup();
      await handleAssignment(
        { ...event, comment: { ...event.comment, body } },
        api,
      );
      expect(api.listAssigned).toHaveBeenCalledExactlyOnceWith("learner", 1);
      expect(api.assign).toHaveBeenCalledExactlyOnceWith(23, "learner");
      expect(api.unassign).not.toHaveBeenCalled();
    },
  );

  it.each([" /unassign", "\t/unassign", "/unassign\n", " \t/unassign \r\n"])(
    "accepts %j as /unassign",
    async (body) => {
      const api = setup();
      api.getIssue.mockResolvedValue({
        ...open,
        assignees: [{ login: "learner" }],
      });
      await handleAssignment(
        { ...event, comment: { ...event.comment, body } },
        api,
      );
      expect(api.unassign).toHaveBeenCalledExactlyOnceWith(23, "learner");
      expect(api.assign).not.toHaveBeenCalled();
      expect(api.listAssigned).not.toHaveBeenCalled();
    },
  );

  it.each([
    "/assign @other",
    "Please /assign",
    "/Assign",
    "/assign\nthanks",
    "`/assign`",
    "`/unassign`",
    "/assign\n/unassign",
    "/unassign /assign",
    "/unassign @other",
    "Please /unassign",
    "/Unassign",
    "/unassign\nthanks",
    " \t\n",
  ])("ignores %j without making API calls", async (body) => {
    const api = setup();
    await handleAssignment(
      { ...event, comment: { ...event.comment, body } },
      api,
    );
    for (const method of Object.values(api)) {
      expect(method).not.toHaveBeenCalled();
    }
  });
});

describe("/assign", () => {
  it("ignores edited comments, pull requests and bots", async () => {
    const api = setup();
    await handleAssignment({ ...event, action: "edited" }, api);
    await handleAssignment(
      { ...event, issue: { ...event.issue, pull_request: {} } },
      api,
    );
    await handleAssignment(
      {
        ...event,
        comment: { ...event.comment, user: { login: "app[bot]", type: "Bot" } },
      },
      api,
    );
    expect(api.getIssue).not.toHaveBeenCalled();
  });

  it.each([
    { ...open, state: "closed" },
    { ...open, labels: [{ name: "SWoC 2027" }] },
  ])("rejects an unavailable issue", async (issue) => {
    const api = setup();
    api.getIssue.mockResolvedValue(issue);
    await handleAssignment(event, api);
    expect(api.assign).not.toHaveBeenCalled();
    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      23,
      expect.stringContaining("\n\n" + assignFooter),
    );
  });

  it.each(["learner", "LeArNeR"])(
    "skips slot lookup and writes when %s repeats /assign",
    async (login) => {
      const api = setup();
      api.getIssue.mockResolvedValue({
        ...open,
        assignees: [{ login }],
      });
      await handleAssignment(event, api);
      expect(api.reply).toHaveBeenCalledExactlyOnceWith(
        23,
        "You’re already assigned to this issue.\n\n" + assignFooter,
      );
      expect(api.listAssigned).not.toHaveBeenCalled();
      expect(api.assign).not.toHaveBeenCalled();
      expect(api.unassign).not.toHaveBeenCalled();
    },
  );

  it("keeps the existing assignee when someone else requests the issue", async () => {
    const api = setup();
    api.getIssue.mockResolvedValue({
      ...open,
      assignees: [{ login: "another" }],
    });
    await handleAssignment(event, api);
    expect(api.assign).not.toHaveBeenCalled();
    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      23,
      "This issue already has an assignee.\n\n" + assignFooter,
    );
  });

  it("allows a fifth issue and assigns only the commenter", async () => {
    const api = setup();
    api.listAssigned.mockResolvedValue([
      { number: 10 },
      { number: 11 },
      { number: 12 },
      { number: 13 },
      { number: 20, pull_request: {} },
    ]);
    await handleAssignment(event, api);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 1);
    expect(api.assign).toHaveBeenCalledWith(23, "learner");
    expect(api.reply).toHaveBeenCalledWith(
      23,
      "Assigned to @learner. Please share your approach here before opening a PR.\n\n" +
        confirmedFooter,
    );
  });

  it("refuses a sixth issue even when prior assignments have different labels", async () => {
    const api = setup();
    api.listAssigned.mockResolvedValue([
      { number: 10, labels: [{ name: "woc-2027" }] },
      { number: 20, labels: [{ name: "SWoC27" }] },
      { number: 30, labels: [] },
      { number: 40, labels: [{ name: "self-assign" }] },
      { number: 50, labels: [{ name: "documentation" }] },
    ]);
    await handleAssignment(event, api);
    expect(api.assign).not.toHaveBeenCalled();
    expect(api.reply).toHaveBeenCalledWith(
      23,
      "You’ve reached the limit of 5 open issues per person. Your assigned issues include #10, #20, #30, #40, #50. Wait for a completed issue to close or use `/unassign` to free a slot before claiming another.\n\n" +
        assignFooter,
    );
  });

  it("counts issues beyond a page of assigned pull requests", async () => {
    const api = setup();
    api.listAssigned
      .mockResolvedValueOnce(
        Array.from({ length: 100 }, (_, i) => ({
          number: i + 100,
          pull_request: {},
        })),
      )
      .mockResolvedValueOnce([
        { number: 10 },
        { number: 20 },
        { number: 30 },
        { number: 40 },
        { number: 50 },
      ]);
    await handleAssignment(event, api);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 2);
    expect(api.assign).not.toHaveBeenCalled();
  });

  it("counts only issues when a full first page of pull requests precedes a final partial page", async () => {
    const api = setup();
    api.listAssigned
      .mockResolvedValueOnce(
        Array.from({ length: 100 }, (_, i) => ({
          number: i + 100,
          pull_request: {},
        })),
      )
      .mockResolvedValueOnce([{ number: 10 }]);
    await handleAssignment(event, api);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 1);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 2);
    expect(api.listAssigned).toHaveBeenCalledTimes(2);
    expect(api.assign).toHaveBeenCalledExactlyOnceWith(23, "learner");
    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      23,
      "Assigned to @learner. Please share your approach here before opening a PR.\n\n" +
        confirmedFooter,
    );
  });

  it("does not claim success when GitHub refuses the assignment", async () => {
    const api = setup();
    api.assign.mockResolvedValue(false);
    await handleAssignment(event, api);
    expect(api.reply).toHaveBeenCalledWith(
      23,
      "GitHub could not assign you to this issue. Please ask a maintainer for help.\n\n" +
        assignFooter,
    );
  });

  // Regression test 1: Issue gets closed during slot counting.
  it("does not assign an issue that gets closed during slot counting", async () => {
    const api = setup();

    api.getIssue
      .mockResolvedValueOnce(open)
      .mockResolvedValueOnce({
        ...open,
        state: "closed",
      });

    await handleAssignment(event, api);

    expect(api.getIssue).toHaveBeenCalledTimes(2);
    expect(api.assign).not.toHaveBeenCalled();

    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      23,
      "This issue is closed.\n\n" + assignFooter,
    );
  });

  // Regression test 2: Another user gets assigned during slot counting.
  it("does not assign an issue that gets assigned during slot counting", async () => {
    const api = setup();

    api.getIssue
      .mockResolvedValueOnce(open)
      .mockResolvedValueOnce({
        ...open,
        assignees: [{ login: "another" }],
      });

    await handleAssignment(event, api);

    expect(api.getIssue).toHaveBeenCalledTimes(2);
    expect(api.assign).not.toHaveBeenCalled();

    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      23,
      "This issue already has an assignee.\n\n" + assignFooter,
    );
  });

  // Regression test 3: Maintainer removes the self-assign label.
  it("does not assign an issue when self-assign label is removed during slot counting", async () => {
    const api = setup();

    api.getIssue
      .mockResolvedValueOnce(open)
      .mockResolvedValueOnce({
        ...open,
        labels: [],
      });

    await handleAssignment(event, api);

    expect(api.getIssue).toHaveBeenCalledTimes(2);
    expect(api.assign).not.toHaveBeenCalled();

    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      23,
      "A maintainer needs to assign this issue. Look for the `self-assign` label to claim another issue.\n\n" +
        assignFooter,
    );
  });
});

describe("/unassign", () => {
  const drop: AssignmentEvent = {
    ...event,
    comment: { ...event.comment, body: "/unassign" },
  };

  const shared = {
    ...open,
    labels: [],
    assignees: [{ login: "Learner" }, { login: "another" }],
  };

  afterEach(() => vi.unstubAllGlobals());

  it("reports a rejected DELETE without commenting that the slot is free", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(shared))
      .mockResolvedValueOnce(Response.json({}, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      handleAssignment(drop, githubApi("d1vyom/BreakLab", "test-token")),
    ).rejects.toThrow("GitHub API returned HTTP 403 for /issues/23/assignees");

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/repos/d1vyom/BreakLab/issues/23/assignees",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sends a DELETE request naming only the commenter, even without the label", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(shared))
      .mockResolvedValueOnce(
        Response.json({ ...shared, assignees: [{ login: "another" }] }),
      )
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await handleAssignment(drop, githubApi("d1vyom/BreakLab", "test-token"));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/repos/d1vyom/BreakLab/issues/23/assignees",
      expect.objectContaining({
        method: "DELETE",
        body: JSON.stringify({ assignees: ["learner"] }),
      }),
    );
    const reply = JSON.parse(fetchMock.mock.calls[2][1].body).body;
    expect(reply).toBe(
      "You’re no longer assigned to this issue. Your assignment slot is now free.\n\n" +
        replyFooter,
    );
  });

  it.each([
    [{ ...shared, assignees: [{ login: "another" }] }, "You aren’t assigned"],
    [{ ...shared, state: "closed" }, "This issue is closed."],
  ])(
    "leaves the issue alone when release is ineligible",
    async (issue, message) => {
      const api = setup();
      api.getIssue.mockResolvedValue(issue);
      await handleAssignment(drop, api);
      expect(api.unassign).not.toHaveBeenCalled();
      expect(api.reply).toHaveBeenCalledWith(
        23,
        expect.stringContaining(message),
      );
    },
  );

  it("ignores commands targeting another user and ignores PR comments", async () => {
    const api = setup();
    await handleAssignment(
      { ...drop, comment: { ...drop.comment, body: "/unassign @another" } },
      api,
    );
    await handleAssignment(
      { ...drop, issue: { ...drop.issue, pull_request: {} } },
      api,
    );
    expect(api.getIssue).not.toHaveBeenCalled();
  });

  it("reports failure if GitHub still lists the commenter as assigned", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(shared))
      .mockResolvedValueOnce(Response.json(shared))
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await handleAssignment(drop, githubApi("d1vyom/BreakLab", "test-token"));
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).body).toContain(
      "could not unassign",
    );
  });
});

describe("GitHub adapter for /assign", () => {
  afterEach(() => vi.unstubAllGlobals());

  const repo = "https://api.github.com/repos/d1vyom/BreakLab";

  const assigned = (page: number) =>
    repo + "/issues?state=open&assignee=learner&page=" + page + "&per_page=100";

  const sent = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls.map(([url, init]) => [
      init.method,
      url,
      init.body && JSON.parse(init.body),
    ]);

  it("pages through assigned items, assigns, then confirms in a comment", async () => {
    const pulls = Array.from({ length: 100 }, (_, i) => ({
      number: i + 100,
      pull_request: {},
    }));
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json(pulls))
      .mockResolvedValueOnce(Response.json([{ number: 10 }]))
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(
        Response.json(
          { ...open, assignees: [{ login: "learner" }] },
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await handleAssignment(event, githubApi("d1vyom/BreakLab", "test-token"));

    expect(sent(fetchMock)).toEqual([
      ["GET", repo + "/issues/23", undefined],
      ["GET", assigned(1), undefined],
      ["GET", assigned(2), undefined],
      ["GET", repo + "/issues/23", undefined],
      ["POST", repo + "/issues/23/assignees", { assignees: ["learner"] }],
      [
        "POST",
        repo + "/issues/23/comments",
        {
          body:
            "Assigned to @learner. Please share your approach here before opening a PR.\n\n" +
            confirmedFooter,
        },
      ],
    ]);

    for (const [, init] of fetchMock.mock.calls)
      expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("reports the status and path of a failed request without claiming success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json({}, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      handleAssignment(event, githubApi("d1vyom/BreakLab", "test-token")),
    ).rejects.toThrow("GitHub API returned HTTP 403 for /issues/23/assignees");

    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe("GitHub adapter for claim expiry", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads connected and cross-referenced PRs across timeline pages", async () => {
    const pull = {
      author: { login: "learner" },
      repository: { nameWithOwner: "d1vyom/BreakLab" },
      state: "OPEN",
      createdAt: "2027-01-01T00:00:00Z",
    };
    const page = (nodes: unknown[], endCursor: string | null) =>
      Response.json({
        data: {
          repository: {
            issue: {
              timelineItems: {
                nodes,
                pageInfo: { hasNextPage: endCursor !== null, endCursor },
              },
            },
          },
        },
      });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(page([{ source: {} }, { source: pull }], "next"))
      .mockResolvedValueOnce(
        page([{ subject: { ...pull, state: "MERGED" } }], null),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      githubApi("d1vyom/BreakLab", "test-token").listLinkedPulls(23),
    ).resolves.toEqual([pull, { ...pull, state: "MERGED" }]);
    expect(
      fetchMock.mock.calls.map(([url, init]) => [
        url,
        init.method,
        JSON.parse(init.body).variables,
      ]),
    ).toEqual([
      [
        "https://api.github.com/graphql",
        "POST",
        { owner: "d1vyom", name: "BreakLab", number: 23, after: null },
      ],
      [
        "https://api.github.com/graphql",
        "POST",
        { owner: "d1vyom", name: "BreakLab", number: 23, after: "next" },
      ],
    ]);
  });

  it("treats GraphQL errors as unavailable evidence", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({
            errors: [{ message: "Some timeline data is unavailable." }],
          }),
        ),
    );
    await expect(
      githubApi("d1vyom/BreakLab", "test-token").listLinkedPulls(23),
    ).rejects.toThrow("Could not verify linked pull requests for #23");
  });
});

describe("expiry scan over paged comments", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("finds a claim notice on the second page and releases only that claim", async () => {
    const claimed = {
      number: 42,
      state: "open",
      labels: [{ name: "self-assign" }],
      assignees: [{ login: "Learner" }, { login: "maintainer" }],
    };
    const chatter = Array.from({ length: 100 }, () => ({
      body: "Following this one.",
      user: { login: "bystander" },
      created_at: "2027-01-01T09:00:00Z",
    }));
    const notice = {
      body: "Assigned to @Learner.\n\n<!-- breaklab-assignment-expiry:v1:learner -->",
      user: { login: "github-actions[bot]" },
      created_at: "2027-01-01T10:00:00Z",
    };
    const assigned = {
      event: "assigned",
      assignee: { login: "Learner" },
      created_at: "2027-01-01T09:59:59Z",
    };
    const noPulls = {
      data: {
        repository: {
          issue: {
            timelineItems: {
              nodes: [],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      },
    };
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const { pathname, searchParams } = new URL(url);
      const page = searchParams.get("page");
      if (pathname === "/graphql") return Response.json(noPulls);
      if (pathname.endsWith("/comments") && init.method === "GET")
        return Response.json(page === "1" ? chatter : [notice]);
      if (pathname.endsWith("/comments")) return Response.json({});
      if (pathname.endsWith("/events")) return Response.json([assigned]);
      if (pathname.endsWith("/assignees"))
        return Response.json({ assignees: [{ login: "maintainer" }] });
      if (pathname.endsWith("/issues/42")) return Response.json(claimed);
      return Response.json([claimed]);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      expireAssignments(
        githubApi("d1vyom/BreakLab", "test-token"),
        new Date("2027-01-04T10:00:00Z"),
      ),
    ).resolves.toBe(1);

    const urls = fetchMock.mock.calls.map(([url]) => url);
    const comments =
      "https://api.github.com/repos/d1vyom/BreakLab/issues/42/comments";
    expect(urls).toContain(`${comments}?per_page=100&page=1`);
    expect(urls).toContain(`${comments}?per_page=100&page=2`);
    const removals = fetchMock.mock.calls.filter(
      ([, init]) => init.method === "DELETE",
    );
    expect(removals.map(([, init]) => JSON.parse(init.body as string))).toEqual(
      [{ assignees: ["Learner"] }],
    );
  });
});
