import { getLineAndColumn, maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

function tagText(codeOnly: string, noComments: string, start: number): string {
  let depth = 0;
  for (let i = start; i < codeOnly.length; i++) {
    const ch = codeOnly[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) return noComments.slice(start, i + 1);
  }
  return noComments.slice(start);
}

export const routeScriptTagInAppRule: RuleDefinition = {
  id: "route-script-tag-in-app",
  defaultSeverity: "info",
  category: "performance",
  description: "Suggests next/script instead of raw script tags in the App Router.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;
    const prefix = `${ctx.appDirRelPath}/`;
    for (const file of ctx.files.values()) {
      if (!file.relPath.startsWith(prefix) || !/\.(?:tsx|jsx|[cm]?js)$/.test(file.relPath)) continue;
      if (!file.source.includes("<script")) continue;
      const { codeOnly, noComments } = maskSource(file.source);
      for (const tag of codeOnly.matchAll(/<script(?=[\s/>])/g)) {
        const text = tagText(codeOnly, noComments, tag.index);
        if (!/(?:^|\s)src\s*=/.test(text)) continue;
        if (/type\s*=\s*(?:\{\s*)?["'`]application\/ld\+json["'`]/.test(text)) continue;
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          ...getLineAndColumn(codeOnly, tag.index),
          message: "Raw <script src> tag in the App Router.",
          hint: "Use <Script> from 'next/script' for loading strategy and optimization.",
        });
      }
    }
    return findings;
  },
};
