import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

export const routeNextRouterImportRule: RuleDefinition = {
  id: "route-next-router-import",
  defaultSeverity: "error",
  category: "routing",
  description: "Flags runtime imports of next/router in the App Router.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;

    const prefix = `${ctx.appDirRelPath}/`;
    for (const file of ctx.files.values()) {
      if (!file.relPath.startsWith(prefix)) continue;
      const imports = file.parsed.imports.filter((imp) => !imp.isTypeOnly && imp.specifier === "next/router");
      if (!imports.length) continue;

      // The lexer keeps strings when matching import() and require() calls.
      const lines = maskSource(file.source).codeOnly.split("\n");
      for (const imp of imports) {
        if (lines[imp.line - 1]?.[imp.column - 1] === " ") continue;
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          line: imp.line,
          column: imp.column,
          message: "'next/router' requires the Pages Router and does not work in the App Router.",
          hint: "Import useRouter, usePathname, or useSearchParams from 'next/navigation' in a Client Component.",
        });
      }
    }
    return findings;
  },
};
