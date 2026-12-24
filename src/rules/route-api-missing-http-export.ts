import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

export const HTTP_METHODS: ReadonlySet<string> = new Set([
  "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS",
]);

// `export { GET, handler as POST }` and `export { GET } from './handlers'`
const EXPORT_LIST_REGEX = /(?:^|[\n;])[ \t]*export\s*\{([^}]*)\}/gm;
// `export * from './handlers'` may re-export handlers we cannot see statically
const WILDCARD_REEXPORT_REGEX = /(?:^|[\n;])[ \t]*export\s+\*\s*(?:as\s+[A-Za-z_$][\w$]*\s*)?from\b/m;

function listExportsHttpMethod(noComments: string): boolean {
  let match: RegExpExecArray | null;
  EXPORT_LIST_REGEX.lastIndex = 0;
  while ((match = EXPORT_LIST_REGEX.exec(noComments)) !== null) {
    for (const raw of match[1]!.split(",")) {
      const specifier = raw.trim();
      if (!specifier || /^type\s+/.test(specifier)) continue;
      const parts = specifier.split(/\s+as\s+/);
      const exportedName = (parts[1] ?? parts[0]!).trim();
      if (HTTP_METHODS.has(exportedName)) return true;
    }
  }
  return false;
}

export const routeApiMissingHttpExportRule: RuleDefinition = {
  id: "route-api-missing-http-export",
  defaultSeverity: "error",
  category: "routing",
  description:
    "Detects App Router route.* files that export no HTTP method handler (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS).",
  check(ctx) {
    const findings: Finding[] = [];
    for (const route of ctx.routes.values()) {
      if (!route.routeFile) continue;
      const file = ctx.files.get(route.routeFile);
      if (!file) continue;

      if (
        file.parsed.exports.some(
          (exp) =>
            exp.kind !== "type" &&
            exp.kind !== "interface" &&
            HTTP_METHODS.has(exp.name),
        )
      ) {
        continue;
      }

      const { noComments } = maskSource(file.source);
      if (listExportsHttpMethod(noComments)) continue;
      // Skip wildcard re-exports to avoid false positives
      if (WILDCARD_REEXPORT_REGEX.test(noComments)) continue;

      findings.push({
        ruleId: this.id,
        severity: this.defaultSeverity,
        category: this.category,
        file: route.routeFile,
        line: 1,
        column: 1,
        message: `Route handler '${route.routeFile}' does not export any HTTP method (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS).`,
        hint: "Export at least one handler such as `export async function GET()` or `export const POST = ...`; a default export is not a Route Handler.",
      });
    }
    return findings;
  },
};
