import type { Finding, RuleDefinition } from "../types.js";
import { HTTP_METHODS } from "./route-api-missing-http-export.js";

export const routeLowercaseHttpMethodRule: RuleDefinition = {
  id: "route-lowercase-http-method",
  defaultSeverity: "warn",
  category: "routing",
  description: "Flags mis-cased HTTP method exports in App Router route.* files.",
  check(ctx) {
    const findings: Finding[] = [];
    for (const route of ctx.routes.values()) {
      if (!route.routeFile) continue;
      const file = ctx.files.get(route.routeFile);
      if (!file) continue;

      for (const exp of file.parsed.exports) {
        if (exp.isDefault || exp.kind === "type" || exp.kind === "interface") continue;
        const method = exp.name.toUpperCase();
        if (exp.name === method || !HTTP_METHODS.has(method)) continue;

        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          line: exp.line,
          column: exp.column,
          message: `Route handler exports '${exp.name}' with incorrect casing.`,
          hint: `Export the handler as ${method}.`,
        });
      }
    }
    return findings;
  },
};
