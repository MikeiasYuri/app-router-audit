import { getLineAndColumn, maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

const GOOGLE_FONTS_URL = /^\s*(?:\{\s*)?["'`]\s*(?:https?:)?\/\/fonts\.googleapis\.com(?::\d+)?(?=[/?#"'`])/i;

function hasGoogleFontsHref(codeOnly: string, noComments: string, start: number): boolean {
  // Ignore operators and nested props inside JSX expressions. The two lexer
  // views share offsets, so only read the unmasked value for a real href.
  const tokens = /[<>{}]|\shref\s*=/g;
  tokens.lastIndex = start;
  let depth = 0;
  let token: RegExpExecArray | null;
  while ((token = tokens.exec(codeOnly)) !== null) {
    if (token[0] === "{") depth++;
    else if (token[0] === "}") depth--;
    else if (depth === 0) {
      if (token[0] === ">" || token[0] === "<") break;
      return GOOGLE_FONTS_URL.test(noComments.slice(tokens.lastIndex));
    }
  }
  return false;
}

export const routeFontGoogleLinkRule: RuleDefinition = {
  id: "route-font-google-link",
  defaultSeverity: "info",
  category: "performance",
  description: "Suggests next/font/google for Google Fonts links in the App Router.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;

    const prefix = `${ctx.appDirRelPath}/`;
    for (const file of ctx.files.values()) {
      if (!file.relPath.startsWith(prefix) || !/\.(?:tsx|jsx|[cm]?js)$/.test(file.relPath)) continue;
      if (!file.source.includes("<link")) continue;
      const { codeOnly, noComments } = maskSource(file.source);
      for (const tag of codeOnly.matchAll(/<link(?=\s)/g)) {
        if (!hasGoogleFontsHref(codeOnly, noComments, tag.index + tag[0].length)) continue;
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: file.relPath,
          ...getLineAndColumn(codeOnly, tag.index),
          message: "This <link> points to fonts.googleapis.com.",
          hint: "Use `next/font/google` to self-host the font and avoid a browser request to Google.",
        });
      }
    }
    return findings;
  },
};
