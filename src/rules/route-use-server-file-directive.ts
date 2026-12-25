import type { Finding, RuleDefinition } from "../types.js";

export const routeUseServerFileDirectiveRule: RuleDefinition = {
  id: "route-use-server-file-directive",
  defaultSeverity: "error",
  category: "boundary",
  description: "Flags a file-level 'use server' directive in App Router pages, layouts, and route handlers.",
  check(ctx) {
    const findings: Finding[] = [];
    for (const route of ctx.routes.values()) {
      for (const filePath of [route.pageFile, route.layoutFile, route.routeFile]) {
        if (!filePath) continue;
        const file = ctx.files.get(filePath);
        const directive = file?.parsed.directives.find((d) => d.isTopLevel && d.value === "use server");
        if (!directive) continue;

        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: filePath,
          line: directive.line,
          column: directive.column,
          message: "File-level 'use server' marks the route entry's runtime exports as Server Functions.",
          hint: "Move Server Functions to a dedicated module or put 'use server' inside an async function.",
        });
      }
    }
    return findings;
  },
};
