import { extractExports, maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

export const routeDefaultExportInRouteHandlerRule: RuleDefinition = {
  id: "route-default-export-in-route-handler",
  defaultSeverity: "warn",
  category: "routing",
  description: "Flags runtime default exports in App Router route.* files.",
  check(ctx) {
    const findings: Finding[] = [];
    for (const route of ctx.routes.values()) {
      if (!route.routeFile) continue;
      const file = ctx.files.get(route.routeFile);
      if (!file) continue;

      // Mask strings as well as comments so template examples aren't mistaken for exports.
      const { codeOnly } = maskSource(file.source);
      const exp = extractExports(codeOnly).find(
        (item) => item.isDefault && item.kind !== "type" && item.kind !== "interface",
      );
      if (!exp) continue;

      findings.push({
        ruleId: this.id,
        severity: this.defaultSeverity,
        category: this.category,
        file: file.relPath,
        line: exp.line,
        column: exp.column,
        message: "App Router route handlers ignore runtime default exports.",
        hint: "Export handlers by HTTP method name, such as GET or POST.",
      });
    }
    return findings;
  },
};
