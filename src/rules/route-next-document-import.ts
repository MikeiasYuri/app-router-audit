import type { Finding, RuleDefinition } from "../types.js";

export const routeNextDocumentImportRule: RuleDefinition = {
  id: "route-next-document-import",
  defaultSeverity: "error",
  category: "routing",
  description: "Flags runtime imports of next/document in the App Router.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;

    const prefix = `${ctx.appDirRelPath}/`;
    for (const file of ctx.files.values()) {
      if (!file.relPath.startsWith(prefix)) continue;
      for (const imp of file.parsed.imports) {
        if (imp.isTypeOnly || imp.specifier !== "next/document") continue;
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          line: imp.line,
          column: imp.column,
          message: "'next/document' is only supported in the Pages Router's custom Document.",
          hint: "Define <html> and <body> in the root layout.tsx instead.",
        });
      }
    }
    return findings;
  },
};
