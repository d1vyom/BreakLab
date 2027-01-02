import { githubApi } from "./assign-issue.ts";
import { previewExpirations } from "./assignment-expiry.ts";

type Preview = Awaited<ReturnType<typeof previewExpirations>>;

export function formatPreview({ decisions, problems }: Preview, now: Date) {
  const section = (title: string, lines: string[]) =>
    lines.length ? ["", `${title} (${lines.length})`, ...lines] : [];
  const claims = (release: boolean) =>
    decisions
      .filter((decision) => decision.release === release)
      .map(({ issue, login, reason }) => `- #${issue} ${login}: ${reason}`);
  return [
    `Expiry preview for ${now.toISOString()}. Nothing was changed.`,
    ...section("Would be released", claims(true)),
    ...section("Would be kept", claims(false)),
    ...section(
      "Could not be checked",
      problems.map((problem) => "- " + problem),
    ),
    ...(decisions.length || problems.length ? [] : ["", "No assigned claims."]),
  ].join("\n");
}

export async function main(token: string | undefined, now = new Date()) {
  if (!token) throw new Error("Set GH_TOKEN to a token that can read issues.");
  const preview = await previewExpirations(
    githubApi("d1vyom/BreakLab", token),
    now,
  );
  return {
    output: formatPreview(preview, now),
    failed: preview.problems.length > 0,
  };
}

if (import.meta.main) {
  const { output, failed } = await main(process.env.GH_TOKEN);
  console.log(output);
  if (failed) process.exitCode = 1;
}
