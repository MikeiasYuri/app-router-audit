import type { Finding, RuleDefinition } from "../types.js";

const HTML_METADATA_EXPORTS = new Set(["metadata", "generateMetadata", "viewport"]);

export const routeMetadataInRouteHandlerRule: RuleDefinition = {
  id: "route-metadata-in-route-handler",
  defaultSeverity: "warn",
  category: "routing",
  description:
    "Flags App Router route.* files exporting metadata, generateMetadata, or viewport, which have no effect in Route Handlers.",
  check(ctx) {
    const findings: Finding[] = [];
    for (const route of ctx.routes.values()) {
      if (!route.routeFile) continue;
      const file = ctx.files.get(route.routeFile);
      if (!file) continue;

      for (const exp of file.parsed.exports) {
        if (exp.kind === "type" || exp.kind === "interface") continue;
        if (!HTML_METADATA_EXPORTS.has(exp.name)) continue;

        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: route.routeFile,
          line: exp.line,
          column: exp.column,
          message: `Route handler '${route.routeFile}' exports '${exp.name}', which has no effect because Route Handlers do not render HTML pages.`,
          hint: "Remove the unused metadata/viewport export or move it to the corresponding `page.tsx` or `layout.tsx` file.",
        });
      }
    }
    return findings;
  },
};
