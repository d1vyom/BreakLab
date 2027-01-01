import { readFileSync } from "node:fs";

const pageSize = 100;
const maxOpenIssues = 5;
const whatsAppLine =
  "Please join the [BreakLab WhatsApp discussion group](https://chat.whatsapp.com/J1kCN1IrLVi64zhe4EKOyc) for project updates and support.";
const starLine = "Also, A star on this repository would be appreciated!";

export type AssignmentEvent = {
  action: string;
  issue: { number: number; pull_request?: unknown };
  comment: { body: string; user: { login: string; type: string } };
};

type Assignee = { login: string };
type Issue = {
  state: string;
  labels: { name: string }[];
  assignees: Assignee[];
};
type AssignedItem = { number: number; pull_request?: unknown };

type AssignmentApi = {
  getIssue(number: number): Promise<Issue>;
  listAssigned(login: string, page: number): Promise<AssignedItem[]>;
  assign(number: number, login: string): Promise<boolean>;
  unassign(number: number, login: string): Promise<boolean>;
  reply(number: number, body: string): Promise<void>;
};

function hasAssignee(issue: Issue, login: string) {
  return issue.assignees.some(
    (user) => user.login.toLowerCase() === login.toLowerCase(),
  );
}

function unavailable(issue: Issue, login: string) {
  if (issue.state !== "open") return "This issue is closed.";
  if (hasAssignee(issue, login))
    return "You’re already assigned to this issue.";
  if (issue.assignees.length) return "This issue already has an assignee.";
  if (!issue.labels.some((label) => label.name === "self-assign"))
    return "A maintainer needs to assign this issue. Look for the `self-assign` label to claim another issue.";
}

export async function handleAssignment(
  event: AssignmentEvent,
  api: AssignmentApi,
) {
  const { issue, action, comment } = event;
  const command = comment.body.trim();
  if (
    action !== "created" ||
    issue.pull_request ||
    comment.user.type !== "User" ||
    (command !== "/assign" && command !== "/unassign")
  )
    return;

  const { number } = issue;
  const { login } = comment.user;
  const reply = (body: string) =>
    api.reply(number, [body, whatsAppLine, starLine].join("\n\n"));
  const current = await api.getIssue(number);
  if (command === "/unassign") {
    if (current.state !== "open") return reply("This issue is closed.");
    if (!hasAssignee(current, login))
      return reply("You aren’t assigned to this issue.");

    const removed = await api.unassign(number, login);
    return reply(
      removed
        ? "You’re no longer assigned to this issue. Your assignment slot is now free."
        : "GitHub could not unassign you from this issue. Please ask a maintainer for help.",
    );
  }

  const reason = unavailable(current, login);
  if (reason) return reply(reason);

  const numbers: number[] = [];
  for (let page = 1; ; page++) {
    const items = await api.listAssigned(login, page);
    numbers.push(
      ...items.filter((item) => !item.pull_request).map((item) => item.number),
    );
    if (numbers.length >= maxOpenIssues) {
      const examples = numbers
        .slice(0, maxOpenIssues)
        .map((id) => "#" + id)
        .join(", ");
      return reply(
        `You’ve reached the limit of ${maxOpenIssues} open issues per person. Your assigned issues include ${examples}. ` +
          "Wait for a completed issue to close or use `/unassign` to free a slot before claiming another.",
      );
    }
    if (items.length < pageSize) break;
  }

  // Recheck in case a maintainer changed the issue while we counted assignments.
  const latest = unavailable(await api.getIssue(number), login);
  if (latest) return reply(latest);

  const confirmed = await api.assign(number, login);
  await reply(
    confirmed
      ? "Assigned to @" +
          login +
          ". Please share your approach here before opening a PR."
      : "GitHub could not assign you to this issue. Please ask a maintainer for help.",
  );
}

export function githubApi(repository: string, token: string): AssignmentApi {
  async function request<T>(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
  ): Promise<T> {
    const response = await fetch(
      "https://api.github.com/repos/" + repository + path,
      {
        method,
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok)
      throw new Error(
        "GitHub API returned HTTP " + response.status + " for " + path,
      );
    return (await response.json()) as T;
  }

  return {
    getIssue: (number) => request<Issue>("/issues/" + number),
    listAssigned: (login, page) => {
      const params = new URLSearchParams({
        state: "open",
        assignee: login,
        page: String(page),
        per_page: String(pageSize),
      });
      return request<AssignedItem[]>("/issues?" + params);
    },
    assign: async (number, login) => {
      const result = await request<Issue>("/issues/" + number + "/assignees", {
        assignees: [login],
      });
      return hasAssignee(result, login);
    },
    unassign: async (number, login) => {
      const result = await request<Issue>(
        "/issues/" + number + "/assignees",
        { assignees: [login] },
        "DELETE",
      );
      return !hasAssignee(result, login);
    },
    reply: async (number, body) => {
      await request("/issues/" + number + "/comments", { body });
    },
  };
}

if (import.meta.main) {
  const { GH_TOKEN, GITHUB_EVENT_PATH, GITHUB_REPOSITORY } = process.env;
  if (
    !GH_TOKEN ||
    !GITHUB_EVENT_PATH ||
    GITHUB_REPOSITORY !== "d1vyom/BreakLab"
  ) {
    throw new Error(
      "GitHub Actions context and repository token are required.",
    );
  }
  const event = JSON.parse(
    readFileSync(GITHUB_EVENT_PATH, "utf8"),
  ) as AssignmentEvent;
  await handleAssignment(event, githubApi(GITHUB_REPOSITORY, GH_TOKEN));
}
