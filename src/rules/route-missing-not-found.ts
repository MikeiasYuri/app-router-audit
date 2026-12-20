import type { Finding, ProjectContext, RuleDefinition } from "../types.js";

export const routeMissingNotFoundRule: RuleDefinition = {
  id: "route-missing-not-found",
  defaultSeverity: "info",
  category: "resilience",
  description:
    "Reports App Router projects with page routes but no not-found.tsx at the app root to handle missing routes gracefully.",
  check(ctx: ProjectContext) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;

    const rootRoute = ctx.routes.get(ctx.appDirRelPath);
    if (rootRoute?.notFoundFile) return findings;

    // Only warn when the project actually has page routes; an app dir with
    // no pages (e.g. route handlers only) does not need a not-found page.
    let firstPageFile: string | null = null;
    for (const route of ctx.routes.values()) {
      if (route.pageFile) {
        firstPageFile = route.pageFile;
        break;
      }
    }
    if (!firstPageFile) return findings;

    findings.push({
      ruleId: this.id,
      severity: this.defaultSeverity,
      category: this.category,
      file: rootRoute?.layoutFile ?? firstPageFile,
      line: 1,
      column: 1,
      message: `App root '${ctx.appDirRelPath}' has page routes but no not-found.tsx to handle missing routes gracefully.`,
      hint: `Add a not-found.tsx (or not-found.jsx) at '${ctx.appDirRelPath}/not-found.tsx' so unknown URLs render a helpful page instead of the default 404.`,
    });
    return findings;
  },
};
