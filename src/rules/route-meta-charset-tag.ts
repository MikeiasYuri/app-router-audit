import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

export const routeMetaCharsetTagRule: RuleDefinition = {
  id: "route-meta-charset-tag",
  defaultSeverity: "info",
  category: "config",
  description: "Flags manual <meta charSet> tags; the Metadata API sets charset automatically.",
  check(ctx) {
    const findings: Finding[] = [];
    const tagPattern = /<meta\b[^>]*>/g;
    for (const [, file] of ctx.files) {
      if (!ctx.appDirRelPath || !file.relPath.startsWith(`${ctx.appDirRelPath}/`)) continue;
      const masked = maskSource(file.source).codeOnly;
      for (const match of masked.matchAll(tagPattern)) {
        const tag = file.source.slice(match.index, match.index + match[0].length);
        if (!/\bcharSet\s*=/.test(tag)) continue;
        const before = file.source.slice(0, match.index);
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          line: before.split("\n").length,
          column: match.index - before.lastIndexOf("\n"),
          message: "Manual <meta charSet> tag found.",
          hint: "The Metadata API sets the charset automatically; remove the manual tag.",
        });
      }
    }
    return findings;
  },
};
