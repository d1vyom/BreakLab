import { catalog, type Lab } from "../content";

export const VALID_ROLES = ["detective", "developer", "tester", "reviewer"] as const;
const validRoleSet = new Set<string>(VALID_ROLES);

export const REPO_SITE_ORIGIN = "https://breaklab-three.vercel.app";

export interface DocLinkError {
  file: string;
  line: number;
  target: string;
  reason: string;
}

export interface DocLinkReport {
  ok: boolean;
  checked: number;
  errors: DocLinkError[];
}

// Matches inline Markdown link destinations `[label](destination)`.
const markdownLinkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

/**
 * Checks Markdown documentation links targeting shipped labs (`labs/<id>...`)
 * or BreakLab workshop role routes (`#/lab/<id>/<role>` or the repo's own
 * Vercel origin). Unrelated external URLs are skipped with zero network calls.
 */
export function checkDocLabLinks(
  docs: Record<string, string>,
  labs: readonly Lab[] = catalog,
): DocLinkReport {
  const labIds = new Set(labs.map((lab) => lab.id));
  const errors: DocLinkError[] = [];
  let checked = 0;

  for (const [file, content] of Object.entries(docs)) {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      markdownLinkRe.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = markdownLinkRe.exec(line)) !== null) {
        const rawTarget = match[1];
        const normalized = classifyTarget(rawTarget);
        if (!normalized) continue;

        checked++;
        if (normalized.kind === "folder") {
          if (!labIds.has(normalized.labId)) {
            errors.push({
              file,
              line: i + 1,
              target: rawTarget,
              reason: `Unknown lab ID "${normalized.labId}"`,
            });
          }
        } else {
          if (!labIds.has(normalized.labId)) {
            errors.push({
              file,
              line: i + 1,
              target: rawTarget,
              reason: `Unknown lab ID "${normalized.labId}"`,
            });
          } else if (normalized.role !== undefined && !validRoleSet.has(normalized.role)) {
            errors.push({
              file,
              line: i + 1,
              target: rawTarget,
              reason: `Unknown role "${normalized.role}" (expected one of ${VALID_ROLES.join(", ")})`,
            });
          }
        }
      }
    }
  }

  return { ok: errors.length === 0, checked, errors };
}

function classifyTarget(
  target: string,
): { kind: "folder"; labId: string } | { kind: "route"; labId: string; role?: string } | null {
  // Check repository workshop role routes (bare `#/lab/...` or on our site origin).
  if (target.startsWith("#/lab/")) {
    return parseHashRoute(target.slice("#/lab/".length));
  }
  if (target.startsWith(`${REPO_SITE_ORIGIN}/#/lab/`)) {
    return parseHashRoute(target.slice(`${REPO_SITE_ORIGIN}/#/lab/`.length));
  }
  // Ignore all other absolute URLs (external sites, GitHub links, etc.).
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
    return null;
  }
  // Relative repository lab folder links (`labs/<id>` or `./labs/<id>/file`).
  const clean = target.replace(/^\.\//, "").split(/[?#]/, 1)[0];
  const folderMatch = /^labs\/([^/]+)/.exec(clean);
  if (folderMatch) {
    return { kind: "folder", labId: folderMatch[1] };
  }
  return null;
}

function parseHashRoute(rest: string): { kind: "route"; labId: string; role?: string } | null {
  const parts = rest.split(/[?#]/, 1)[0].split("/").filter(Boolean);
  if (parts.length === 0) return null;
  return { kind: "route", labId: parts[0], role: parts[1] };
}
