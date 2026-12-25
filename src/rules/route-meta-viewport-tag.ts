import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

export const routeMetaViewportTagRule: RuleDefinition = {
  id: "route-meta-viewport-tag",
  defaultSeverity: "warn",
  category: "config",
  description: "Flags manual viewport <meta> tags; use the viewport export or generateViewport.",
  check(ctx) {
    const findings: Finding[] = [];
    const tagPattern = /<meta\b[^>]*>/g;
    for (const [, file] of ctx.files) {
      if (!ctx.appDirRelPath || !file.relPath.startsWith(`${ctx.appDirRelPath}/`)) continue;
      const masked = maskSource(file.source).codeOnly;
      for (const match of masked.matchAll(tagPattern)) {
        const tag = file.source.slice(match.index, match.index + match[0].length);
        if (!/\bname\s*=\s*(?:\{\s*)?["']viewport["']/.test(tag)) continue;
        const before = file.source.slice(0, match.index);
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          line: before.split("\n").length,
          column: match.index - before.lastIndexOf("\n"),
          message: "Manual viewport <meta> tag found.",
          hint: "Use the viewport export or generateViewport instead.",
        });
      }
    }
    return findings;
  },
};
