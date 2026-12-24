import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

// `export default ...` (named or anonymous)
const EXPORT_DEFAULT_REGEX = /(?:^|[\n;])[ \t]*export\s+default\b/m;
// `export { Page as default }` and `export { default } from './page'`
const EXPORT_LIST_REGEX = /(?:^|[\n;])[ \t]*export\s*\{([^}]*)\}/gm;

function listExportsDefault(noComments: string): boolean {
  let match: RegExpExecArray | null;
  EXPORT_LIST_REGEX.lastIndex = 0;
  while ((match = EXPORT_LIST_REGEX.exec(noComments)) !== null) {
    for (const raw of match[1]!.split(",")) {
      const specifier = raw.trim();
      if (!specifier || /^type\s+/.test(specifier)) continue;
      const parts = specifier.split(/\s+as\s+/);
      const exportedName = (parts[1] ?? parts[0]!).trim();
      if (exportedName === "default") return true;
    }
  }
  return false;
}

export const routeMissingDefaultExportRule: RuleDefinition = {
  id: "route-missing-default-export",
  defaultSeverity: "error",
  category: "routing",
  description:
    "Detects App Router page.*, layout.*, loading.*, error.*, and not-found.* files that are missing a runtime default export.",
  check(ctx) {
    const findings: Finding[] = [];
    for (const route of ctx.routes.values()) {
      const componentFiles = {
        page: route.pageFile,
        layout: route.layoutFile,
        loading: route.loadingFile,
        error: route.errorFile,
        "not-found": route.notFoundFile,
      };
      for (const [kind, filePath] of Object.entries(componentFiles)) {
        if (!filePath) continue;
        const file = ctx.files.get(filePath);
        if (!file) continue;

        if (
          file.parsed.exports.some(
            (exp) =>
              exp.name === "default" &&
              exp.kind !== "type" &&
              exp.kind !== "interface",
          )
        ) {
          continue;
        }

        const { noComments } = maskSource(file.source);
        if (EXPORT_DEFAULT_REGEX.test(noComments)) continue;
        if (listExportsDefault(noComments)) continue;

        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: filePath,
          line: 1,
          column: 1,
          message: `App Router ${kind} file '${filePath}' is missing a runtime default export.`,
          hint: "Export a React component as the default export (e.g. `export default function Page()` or `export { Page as default }`).",
        });
      }
    }
    return findings;
  },
};
