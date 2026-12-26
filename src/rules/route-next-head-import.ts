import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

export const routeNextHeadImportRule: RuleDefinition = {
  id: "route-next-head-import",
  defaultSeverity: "warn",
  category: "routing",
  description: "Flags runtime imports of next/head in the App Router.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;
    const prefix = `${ctx.appDirRelPath}/`;
    for (const file of ctx.files.values()) {
      if (!file.relPath.startsWith(prefix)) continue;
      const imports = file.parsed.imports.filter((imp) => !imp.isTypeOnly && imp.specifier === "next/head");
      if (!imports.length) continue;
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
          message: "'next/head' is ignored in the App Router.",
          hint: "Export metadata or generateMetadata from the page or layout instead.",
        });
      }
    }
    return findings;
  },
};
