import { lineAt, maskSource } from "../lexer.js";
import type { AuditRule, Finding } from "../types.js";

export const routeMetaCharsetTagRule: AuditRule = {
  id: "route-meta-charset-tag",
  defaultSeverity: "info",
  category: "config",
  check({ scannedFiles }) {
    const findings: Finding[] = [];
    const tagPattern = /<meta\b[^>]*>/g;
    for (const file of scannedFiles) {
      if (!file.parsed.isRouteFile) continue;
      const masked = maskSource(file.source);
      for (const match of masked.matchAll(tagPattern)) {
        const tag = file.source.slice(match.index, match.index + match[0].length);
        if (!/\bcharSet\s*=/.test(tag)) continue;
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relativePath,
          line: lineAt(file.source, match.index),
          message: "Manual <meta charSet> tag found. The Metadata API sets the charset automatically; remove the manual tag.",
        });
      }
    }
    return findings;
  },
};
