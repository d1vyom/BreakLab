import { appendFileSync } from "node:fs";

const inactivityDays = 5;
const inactivityMs = inactivityDays * 24 * 60 * 60 * 1000;
const actionsBot = "github-actions[bot]";

export const expiryNotice =
  `Open a linked pull request within ${inactivityDays} days of claiming an issue. If you need more time, post a progress update on the issue. The bot releases your assignment after ${inactivityDays} days without an update if you have no linked open or merged pull request.`;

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

type ExpiryReads = Omit<ExpiryApi, "unassign" | "reply">;
export type ClaimDecision = {
  issue: number;
  login: string;
  release: boolean;
  reason: string;
};
type Release = (
  issue: number,
  login: string,
  tally: Tally,
  confirmationUrl: string | null,
) => Promise<void>;

// The only eligibility check. The live sweep and the preview both use it.
async function decide(
  api: ExpiryReads,
  issue: number,
  login: string,
  comments: ClaimComment[],
  now: number,
  tally: Tally,
): Promise<ClaimDecision> {
  const keep = (reason: string, outcome?: keyof Tally) => {
    if (outcome) tally[outcome]++;
    return { issue, login, release: false, reason };
  };
  const noticed = noticeTime(comments, login);
  // An assignee without the bot's own claim notice was never a tracked
  // claim, so the sweep leaves it alone and does not count it.
  if (!Number.isFinite(noticed))
    return keep("no expiry notice, so it is a manual or older assignment");
  const active = (latest: number) =>
    keep(
      "can't expire before " + new Date(latest + inactivityMs).toISOString(),
      "insideWindow",
    );
  const activity = lastActivity(comments, login, noticed);
  if (now - activity < inactivityMs) return active(activity);
  tally.inspected++;

  const current = await api.getIssue(issue);
  const user = normalLogin(login);
  if (!claimable(current))
    return keep(
      "the issue is no longer open for self-assignment",
      "unverifiable",
    );
  if (!current.assignees.some(({ login }) => normalLogin(login) === user))
    return keep("no longer assigned", "unverifiable");

  const events = (await api.listEvents(issue)).filter(
    (event) => event.assignee && normalLogin(event.assignee.login) === user,
  );
  const latest = events
    .slice()
    .reverse()
    .find(({ event }) => event === "assigned" || event === "unassigned");
  // GitHub can attribute a bot assignment event to the assignee itself.
  // The bot-authored confirmation identifies the claim instead.
  const assigned =
    latest?.event === "assigned" ? Date.parse(latest.created_at) : NaN;
  if (
    !Number.isFinite(assigned) ||
    assigned > noticed ||
    events.some(
      ({ event, created_at }) =>
        event === "unassigned" && Date.parse(created_at) >= noticed,
    )
  )
    return keep(
      "the expiry notice does not belong to the current assignment",
      "unverifiable",
    );

  const pulls = await api.listLinkedPulls(issue);
  if (
    pulls.some(
      (pull) =>
        pull.author &&
        normalLogin(pull.author.login) === user &&
        pull.repository.nameWithOwner.toLowerCase() === "d1vyom/breaklab" &&
        (pull.state === "OPEN" ||
          (pull.state === "MERGED" && Date.parse(pull.createdAt) >= assigned)),
    )
  )
    return keep("has a linked open or merged pull request", "protected");

  // The assignee may have posted while the sweep was looking up the PRs.
  const refreshed = await api.listComments(issue);
  if (noticeTime(refreshed, login) !== noticed)
    return keep("the expiry notice changed during the check", "unverifiable");
  const latestActivity = lastActivity(refreshed, login, noticed);
  if (now - latestActivity < inactivityMs) {
    tally.inspected--;
    return active(latestActivity);
  }

  return {
    issue,
    login,
    release: true,
    reason:
      "no linked open or merged pull request, and no update since " +
      new Date(latestActivity).toISOString(),
  };
}

async function sweepIssue(
  api: ExpiryReads,
  issue: ClaimIssue,
  now: number,
  tally: Tally,
  release?: Release,
) {
  if (!claimable(issue) || !issue.assignees.length) return [];
  const comments = await api.listComments(issue.number);
  const decisions: ClaimDecision[] = [];
  for (const { login } of issue.assignees) {
    const decision = await decide(
      api,
      issue.number,
      login,
      comments,
      now,
      tally,
    );
    if (decision.release) {
      const { confirmationUrl } = claimNotice(comments, login, issue.number);
      await release?.(issue.number, login, tally, confirmationUrl);
    }
    decisions.push(decision);
  }
  return decisions;
}

async function sweep(api: ExpiryReads, now: Date, release?: Release) {
  const issues = await api.listClaimableIssues();
  const problems: string[] = [];
  // Counted while the sweep runs: a release that did happen must still show up
  // in the summary even when a later call for the same issue fails.
  const tally = emptyTally();
  const decisions: ClaimDecision[] = [];
  for (let offset = 0; offset < issues.length; offset += 4) {
    const batch = issues.slice(offset, offset + 4);
    const results = await Promise.allSettled(
      batch.map((issue) =>
        sweepIssue(api, issue, now.getTime(), tally, release),
      ),
    );
    results.forEach((result, index) => {
      if (result.status === "fulfilled") decisions.push(...result.value);
      else problems.push(`#${batch[index].number}: ${String(result.reason)}`);
    });
  }
  return { decisions, problems, tally };
}

/** Makes the same decisions as the live sweep, without any way to act on them. */
export async function previewExpirations(api: ExpiryReads, now: Date) {
  const { decisions, problems } = await sweep(api, now);
  return { decisions, problems };
}

export async function expireAssignments(
  api: ExpiryApi,
  now: Date,
): Promise<SweepSummary> {
  const { problems, tally } = await sweep(
    api,
    now,
    async (issue, login, tally, confirmationUrl) => {
      if (!(await api.unassign(issue, login)))
        throw Error("GitHub did not confirm removal of the assignee");
      tally.released++;
      const confirmationLink = confirmationUrl
        ? ` [Original assignment confirmation](${confirmationUrl}) identifies the recorded claim.`
        : "";
      await api.reply(
        issue,
        `@${login} Your assignment was released after five days without an issue update or a linked open or merged pull request from you. This issue no longer counts toward your assignment limit.${confirmationLink}`,
      );
    },
  );
  const summary: SweepSummary = { ...tally, failed: problems };
  // A read failure is a failed sweep, not a quiet skip.
  if (problems.length) throw new ExpirySweepError(summary);
  return summary;
}
