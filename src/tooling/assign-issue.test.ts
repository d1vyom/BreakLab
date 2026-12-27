import { afterEach, describe, expect, it, vi } from "vitest";
import {
  githubApi,
  handleAssignment,
  type AssignmentEvent,
} from "./assign-issue";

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
const starLine = "Also, A star on this repository would be appreciated!";

afterEach(() => vi.unstubAllGlobals());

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
    expect(api.reply.mock.calls[0][1].split("\n").at(-1)).toBe(starLine);
  });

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
      "This issue already has an assignee.\n\n" + starLine,
    );
  });

  it("allows a third issue and assigns only the commenter", async () => {
    const api = setup();
    api.listAssigned.mockResolvedValue([
      { number: 10 },
      { number: 11 },
      { number: 20, pull_request: {} },
    ]);
    await handleAssignment(event, api);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 1);
    expect(api.assign).toHaveBeenCalledWith(23, "learner");
    expect(api.reply).toHaveBeenCalledWith(
      23,
      "Assigned to @learner. Please share your approach here before opening a PR.\n\n" +
        starLine,
    );
  });

  it("counts all open issues without depending on program labels", async () => {
    const api = setup();
    api.listAssigned.mockResolvedValue([
      { number: 10, labels: [{ name: "ECWoC 2027" }] },
      { number: 20, labels: [{ name: "SWoC 2027" }] },
      { number: 30, labels: [] },
    ]);
    await handleAssignment(event, api);
    expect(api.assign).not.toHaveBeenCalled();
    expect(api.reply).toHaveBeenCalledWith(
      23,
      "You already have 3 or more open issues assigned (#10, #20, #30). Finish an issue or use `/unassign` on one of your issues before claiming another.\n\n" +
        starLine,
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
      .mockResolvedValueOnce([{ number: 10 }, { number: 20 }, { number: 30 }]);
    await handleAssignment(event, api);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 2);
    expect(api.assign).not.toHaveBeenCalled();
  });

  it("does not claim success when GitHub refuses the assignment", async () => {
    const api = setup();
    api.assign.mockResolvedValue(false);
    await handleAssignment(event, api);
    expect(api.reply).toHaveBeenCalledWith(
      23,
      "GitHub could not assign you to this issue. Please ask a maintainer for help.\n\n" +
        starLine,
    );
  });

  it("sends the assignee query, POST assignment and confirmation comment", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(
        Response.json({ ...open, assignees: [{ login: "learner" }] }),
      )
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await handleAssignment(event, githubApi("d1vyom/BreakLab", "test-token"));
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.github.com/repos/d1vyom/BreakLab/issues/23",
      expect.objectContaining({ method: "GET" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/repos/d1vyom/BreakLab/issues?state=open&assignee=learner&page=1&per_page=100",
      expect.objectContaining({ method: "GET" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "https://api.github.com/repos/d1vyom/BreakLab/issues/23/assignees",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-token",
        }),
        body: JSON.stringify({ assignees: ["learner"] }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      "https://api.github.com/repos/d1vyom/BreakLab/issues/23/comments",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          body:
            "Assigned to @learner. Please share your approach here before opening a PR.\n\n" +
            starLine,
        }),
      }),
    );
  });

  it("requests the next page of assigned issues with the same query parameters", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(
        Response.json(
          Array.from({ length: 100 }, (_, i) => ({
            number: i + 100,
            pull_request: {},
          })),
        ),
      )
      .mockResolvedValueOnce(
        Response.json([{ number: 10 }, { number: 20 }, { number: 30 }]),
      )
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await handleAssignment(event, githubApi("d1vyom/BreakLab", "test-token"));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/repos/d1vyom/BreakLab/issues?state=open&assignee=learner&page=1&per_page=100",
      expect.objectContaining({ method: "GET" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "https://api.github.com/repos/d1vyom/BreakLab/issues?state=open&assignee=learner&page=2&per_page=100",
      expect.objectContaining({ method: "GET" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "https://api.github.com/repos/d1vyom/BreakLab/issues/23/comments",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          body:
            "You already have 3 or more open issues assigned (#10, #20, #30). Finish an issue or use `/unassign` on one of your issues before claiming another.\n\n" +
            starLine,
        }),
      }),
    );
  });

  it("reports a refused assignment when the response omits the commenter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json({}, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await handleAssignment(event, githubApi("d1vyom/BreakLab", "test-token"));
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      "https://api.github.com/repos/d1vyom/BreakLab/issues/23/comments",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          body:
            "GitHub could not assign you to this issue. Please ask a maintainer for help.\n\n" +
            starLine,
        }),
      }),
    );
  });

  it("reports the failing path when GitHub returns a non-2xx response", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(open))
      .mockResolvedValueOnce(
        Response.json({ message: "Server Error" }, { status: 500 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      handleAssignment(event, githubApi("d1vyom/BreakLab", "test-token")),
    ).rejects.toThrow("GitHub API returned HTTP 500 for /issues/23/assignees");
    expect(fetchMock).toHaveBeenCalledTimes(4);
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
    expect(reply).toContain("Your assignment slot is now free.");
    expect(reply.split("\n").at(-1)).toBe(starLine);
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
