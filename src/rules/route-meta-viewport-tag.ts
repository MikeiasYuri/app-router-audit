import { lineAt, maskSource } from "../lexer.js";
import type { AuditRule, Finding } from "../types.js";

export const routeMetaViewportTagRule: AuditRule = {
  id: "route-meta-viewport-tag",
  defaultSeverity: "warn",
  category: "config",
  check({ scannedFiles }) {
    const findings: Finding[] = [];
    const tagPattern = /<meta\b[^>]*>/g;
    for (const file of scannedFiles) {
      if (!file.parsed.isRouteFile) continue;
      const masked = maskSource(file.source);
      for (const match of masked.matchAll(tagPattern)) {
        const tag = file.source.slice(match.index, match.index + match[0].length);
        if (!/\bname\s*=\s*(?:\{\s*)?["']viewport["']/.test(tag)) continue;
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relativePath,
          line: lineAt(file.source, match.index),
          message: "Manual viewport <meta> tag found. Use the viewport export or generateViewport instead.",
        });
      }
    }
    return findings;
  },
};
