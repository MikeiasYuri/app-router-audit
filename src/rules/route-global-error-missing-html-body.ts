import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

const GLOBAL_ERROR_FILES = ["global-error.tsx", "global-error.jsx", "global-error.ts", "global-error.js"];
const REQUIRED_TAGS = [
  ["<html>", /<html(?=[\s>/])/],
  ["<body>", /<body(?=[\s>/])/],
] as const;

export const routeGlobalErrorMissingHtmlBodyRule: RuleDefinition = {
  id: "route-global-error-missing-html-body",
  defaultSeverity: "warn",
  category: "resilience",
  description: "Flags root global-error files missing their own html or body elements.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;

    for (const filename of GLOBAL_ERROR_FILES) {
      const filePath = `${ctx.appDirRelPath}/${filename}`;
      const file = ctx.files.get(filePath);
      if (!file) continue;

      const { codeOnly } = maskSource(file.source);
      const missingTags = REQUIRED_TAGS.filter(([, pattern]) => !pattern.test(codeOnly));
      if (missingTags.length === 0) continue;

      findings.push({
        ruleId: this.id,
        severity: this.defaultSeverity,
        category: this.category,
        file: filePath,
        line: 1,
        column: 1,
        message: `Global error boundary is missing ${missingTags.map(([tag]) => tag).join(" and ")}.`,
        hint: "Render <html> and <body> in the global error boundary because it replaces the root layout.",
      });
    }
    return findings;
  },
};
