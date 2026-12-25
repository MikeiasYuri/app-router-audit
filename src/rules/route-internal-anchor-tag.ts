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

export const routeInternalAnchorTagRule: RuleDefinition = {
  id: "route-internal-anchor-tag",
  defaultSeverity: "info",
  category: "performance",
  description: "Suggests next/link for internal anchor tags in the App Router.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;
    const prefix = `${ctx.appDirRelPath}/`;
    for (const file of ctx.files.values()) {
      if (!file.relPath.startsWith(prefix) || !/\.(?:tsx|jsx|[cm]?js)$/.test(file.relPath)) continue;
      if (!file.source.includes("<a")) continue;
      const { codeOnly, noComments } = maskSource(file.source);
      for (const tag of codeOnly.matchAll(/<a(?=[\s/>])/g)) {
        const text = tagText(codeOnly, noComments, tag.index);
        const href = /(?:^|\s)href\s*=\s*(?:\{\s*)?["'`]([^"'`]+)["'`]/.exec(text)?.[1];
        if (!href || !href.startsWith("/") || href.startsWith("//")) continue;
        if (/(?:^|\s)download(?=[\s=/>])/.test(text)) continue;
        if (/target\s*=\s*(?:\{\s*)?["'`]_blank["'`]/.test(text)) continue;
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          ...getLineAndColumn(codeOnly, tag.index),
          message: `Internal <a href="${href}"> causes a full page reload.`,
          hint: "Use <Link> from 'next/link' for client-side navigation and prefetching.",
        });
      }
    }
    return findings;
  },
};
