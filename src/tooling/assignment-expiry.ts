import { appendFileSync } from "node:fs";

const inactivityDays = 5;
const inactivityMs = inactivityDays * 24 * 60 * 60 * 1000;
const actionsBot = "github-actions[bot]";

export const expiryNotice =
  `Open a linked pull request within ${inactivityDays} days of claiming an issue. If you need more time, post a progress update on the issue. The bot releases your assignment after ${inactivityDays} days without an update if you have no linked open or merged pull request.`;

/** Open self-assign issues that nobody has claimed. */
export const claimableQueueUrl =
  "https://github.com/d1vyom/BreakLab/issues?q=" +
  encodeURIComponent("is:issue is:open no:assignee label:self-assign");

const normalLogin = (login: string) => login.toLowerCase();
export const claimMarker = (login: string) =>
  `<!-- breaklab-assignment-expiry:v1:${normalLogin(login)} -->`;

type User = { login: string };
export type ClaimIssue = {
  number: number;
  state: string;
  labels: { name: string }[];
  assignees: User[];
  pull_request?: unknown;
};
type ClaimComment = {
  body: string;
  user: User | null;
  created_at: string;
  html_url?: string | null;
};
type ClaimEvent = {
  event: string;
  assignee?: User | null;
  created_at: string;
};
export type LinkedPull = {
  repository: { nameWithOwner: string };
  author: User | null;
  state: string;
  createdAt: string;
};

export type ExpiryApi = {
  listClaimableIssues(): Promise<ClaimIssue[]>;
  getIssue(number: number): Promise<ClaimIssue>;
  listComments(number: number): Promise<ClaimComment[]>;
  listEvents(number: number): Promise<ClaimEvent[]>;
  listLinkedPulls(number: number): Promise<LinkedPull[]>;
  unassign(number: number, login: string): Promise<boolean>;
  reply(number: number, body: string): Promise<void>;
};

export type SweepSummary = {
  inspected: number;
  insideWindow: number;
  protected: number;
  unverifiable: number;
  released: number;
  failed: string[];
};

type Tally = Omit<SweepSummary, "failed">;

const emptyTally = (): Tally => ({
  inspected: 0,
  insideWindow: 0,
  protected: 0,
  unverifiable: 0,
  released: 0,
});

/** Carries the sweep's tally so the job summary can be written even when the
 * run fails on an API error. */
export class ExpirySweepError extends Error {
  summary: SweepSummary;

  constructor(summary: SweepSummary) {
    super("Assignment expiration failed for " + summary.failed.join("\n"));
    this.summary = summary;
  }
}

/** A count-only report: no comment bodies, no source, no logins. */
export function formatSweepSummary(summary: SweepSummary) {
  const rows = [
    ["Released now", summary.released],
    ["Protected by a linked pull request", summary.protected],
    ["Kept as unverifiable", summary.unverifiable],
    [`Still inside the ${inactivityDays}-day inactivity window`, summary.insideWindow],
  ] as const;
  // `inspected` only counts claims past the window. A run where every claim is
  // still inside it examined those claims without inspecting one, so it must
  // keep its in-window count instead of reading as an empty run.
  const nothingToDo =
    summary.inspected === 0 && summary.insideWindow === 0 && summary.failed.length === 0;
  const lead = nothingToDo
    ? `No candidate work found: no claim is past the ${inactivityDays}-day inactivity window, and no assignment was changed.`
    : summary.inspected === 0
      ? `No claim is past the ${inactivityDays}-day inactivity window; ${summary.insideWindow} claim(s) are still inside it.`
      : `Examined ${summary.inspected} claim(s) past the ${inactivityDays}-day inactivity window.`;
  const lines = ["### Assignment expiry sweep", "", lead];
  if (!nothingToDo)
    lines.push(
      "",
      "| Outcome | Count |",
      "| --- | --- |",
      ...rows.map(([label, count]) => `| ${label} | ${count} |`),
    );
  if (summary.unverifiable)
    lines.push(
      "",
      "Unverifiable claims were kept: their assignment could not be confirmed from GitHub metadata.",
    );
  if (summary.failed.length)
    lines.push(
      "",
      "The sweep failed on " +
        summary.failed.length +
        " issue(s): " +
        summary.failed.join("; "),
    );
  return lines.join("\n") + "\n";
}

/** Appends the summary to the job's step summary file when the runner
 * provides one, and returns it so the caller can also log it. */
export function writeStepSummary(
  markdown: string,
  path = process.env.GITHUB_STEP_SUMMARY,
) {
  if (path) appendFileSync(path, markdown);
  return markdown;
}

function claimable(issue: ClaimIssue) {
  return (
    issue.state === "open" &&
    !issue.pull_request &&
    issue.labels.some(({ name }) => name === "self-assign")
  );
}

function trustedConfirmationUrl(
  url: string | null | undefined,
  issueNumber: number,
): string | null {
  if (typeof url !== "string") return null;
  const pattern = new RegExp(
    `^https://github\\.com/d1vyom/BreakLab/issues/${issueNumber}#issuecomment-\\d+$`,
  );
  return pattern.test(url) ? url : null;
}

function claimNotice(comments: ClaimComment[], login: string, issueNumber: number) {
  const notice = comments
    .slice()
    .reverse()
    .find(
      (comment) =>
        comment.user?.login === actionsBot &&
        comment.body.endsWith(claimMarker(login)),
    );
  return {
    noticed: notice ? Date.parse(notice.created_at) : NaN,
    confirmationUrl: notice
      ? trustedConfirmationUrl(notice.html_url, issueNumber)
      : null,
  };
}

function noticeTime(comments: ClaimComment[], login: string) {
  return claimNotice(comments, login, 0).noticed;
}

function lastActivity(comments: ClaimComment[], login: string, noticed: number) {
  const assignee = normalLogin(login);
  let latest = noticed;
  for (const comment of comments) {
    const body = comment.body.trim();
    if (
      !comment.user ||
      normalLogin(comment.user.login) !== assignee ||
      !body ||
      body === "/assign" ||
      body === "/unassign"
    )
      continue;
    const posted = Date.parse(comment.created_at);
    if (posted > latest) latest = posted;
  }
  return latest;
}

async function sweepIssue(
  api: ExpiryApi,
  issue: ClaimIssue,
  now: number,
  tally: Tally,
): Promise<void> {
  if (!claimable(issue) || !issue.assignees.length) return;
  const comments = await api.listComments(issue.number);
  for (const { login } of issue.assignees) {
    const { noticed, confirmationUrl } = claimNotice(
      comments,
      login,
      issue.number,
    );
    // An assignee without the bot's own claim notice was never a tracked
    // claim, so the sweep leaves it alone and does not count it.
    if (!Number.isFinite(noticed)) continue;
    if (now - lastActivity(comments, login, noticed) < inactivityMs) {
      tally.insideWindow++;
      continue;
    }
    tally.inspected++;

    const current = await api.getIssue(issue.number);
    const user = normalLogin(login);
    if (
      !claimable(current) ||
      !current.assignees.some(({ login }) => normalLogin(login) === user)
    ) {
      tally.unverifiable++;
      continue;
    }

    const events = (await api.listEvents(issue.number)).filter(
      (event) => event.assignee && normalLogin(event.assignee.login) === user,
    );
    const latest = events
      .slice()
      .reverse()
      .find(({ event }) => event === "assigned" || event === "unassigned");
    // GitHub can attribute a bot assignment event to the assignee itself.
    // The bot-authored confirmation identifies the claim instead.
    if (latest?.event !== "assigned") {
      tally.unverifiable++;
      continue;
    }
    const assigned = Date.parse(latest.created_at);
    if (
      !Number.isFinite(assigned) ||
      assigned > noticed ||
      events.some(
        ({ event, created_at }) =>
          event === "unassigned" && Date.parse(created_at) >= noticed,
      )
    ) {
      tally.unverifiable++;
      continue;
    }

    const pulls = await api.listLinkedPulls(issue.number);
    if (
      pulls.some(
        (pull) =>
          pull.author &&
          normalLogin(pull.author.login) === user &&
          pull.repository.nameWithOwner.toLowerCase() === "d1vyom/breaklab" &&
          (pull.state === "OPEN" ||
            (pull.state === "MERGED" &&
              Date.parse(pull.createdAt) >= assigned)),
      )
    ) {
      tally.protected++;
      continue;
    }

    // The assignee may have posted while the sweep was looking up the PRs.
    const refreshedComments = await api.listComments(issue.number);
    if (noticeTime(refreshedComments, login) !== noticed) {
      tally.unverifiable++;
      continue;
    }
    if (now - lastActivity(refreshedComments, login, noticed) < inactivityMs) {
      tally.inspected--;
      tally.insideWindow++;
      continue;
    }

    if (!(await api.unassign(issue.number, login)))
      throw Error("GitHub did not confirm removal of the assignee");
    tally.released++;
    const confirmationLink = confirmationUrl
      ? ` [Original assignment confirmation](${confirmationUrl}) identifies the recorded claim.`
      : "";
    await api.reply(
      issue.number,
      `@${login} Your assignment was released after five days without an issue update or a linked open or merged pull request from you. This issue no longer counts toward your assignment limit.${confirmationLink} [Pick another open issue](${claimableQueueUrl}).`,
    );
  }
}

/** Tallies one issue's sweep, and carries whatever it already counted when a
 * later call fails: a release that did happen must still show up in the summary
 * even though the run fails. */
async function expireIssue(
  api: ExpiryApi,
  issue: ClaimIssue,
  now: number,
): Promise<Tally> {
  const tally = emptyTally();
  try {
    await sweepIssue(api, issue, now, tally);
  } catch (error) {
    if (error && typeof error === "object")
      (error as { tally?: Tally }).tally = tally;
    throw error;
  }
  return tally;
}

export async function expireAssignments(
  api: ExpiryApi,
  now: Date,
): Promise<SweepSummary> {
  const issues = await api.listClaimableIssues();
  const summary: SweepSummary = { ...emptyTally(), failed: [] };
  for (let offset = 0; offset < issues.length; offset += 4) {
    const batch = issues.slice(offset, offset + 4);
    const results = await Promise.allSettled(
      batch.map((issue) => expireIssue(api, issue, now.getTime())),
    );
    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        for (const key of Object.keys(emptyTally()) as (keyof Tally)[])
          summary[key] += result.value[key];
      } else {
        // A rejected issue keeps the tally of the releases it already made.
        const partial = (result.reason as { tally?: Tally } | null)?.tally;
        if (partial)
          for (const key of Object.keys(emptyTally()) as (keyof Tally)[])
            summary[key] += partial[key];
        summary.failed.push(`#${batch[index].number}: ${String(result.reason)}`);
      }
    });
  }
  // A read failure is a failed sweep, not a quiet skip.
  if (summary.failed.length) throw new ExpirySweepError(summary);
  return summary;
}
