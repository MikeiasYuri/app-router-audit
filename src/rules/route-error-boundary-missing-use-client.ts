import type { Finding, RuleDefinition } from "../types.js";

const GLOBAL_ERROR_FILE = /^global-error\.(tsx|ts|jsx|js)$/;

export const routeErrorBoundaryMissingUseClientRule: RuleDefinition = {
  id: "route-error-boundary-missing-use-client",
  defaultSeverity: "error",
  category: "boundary",
  description:
    "Detects App Router error.* and global-error.* files without a top-level 'use client' directive.",
  check(ctx) {
    const candidates: string[] = [];
    for (const route of ctx.routes.values()) {
      if (route.errorFile) candidates.push(route.errorFile);
    }
    if (ctx.appDirRelPath) {
      const prefix = `${ctx.appDirRelPath}/`;
      for (const relPath of ctx.files.keys()) {
        if (relPath.startsWith(prefix) && GLOBAL_ERROR_FILE.test(relPath.slice(prefix.length))) {
          candidates.push(relPath);
        }
      }
    }

    const findings: Finding[] = [];
    for (const relPath of candidates) {
      const file = ctx.files.get(relPath);
      if (!file || file.parsed.topDirective === "use client") continue;
      findings.push({
        ruleId: this.id,
        severity: this.defaultSeverity,
        category: this.category,
        file: relPath,
        line: 1,
        column: 1,
        message: `'${relPath}' is an error boundary without a top-level 'use client' directive. Error boundaries must be Client Components.`,
        hint: "Add 'use client' as the first statement of the file.",
      });
    }
    return findings;
  },
};
