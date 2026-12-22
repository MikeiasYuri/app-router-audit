import type { Finding, RuleDefinition } from "../types.js";

const ROUTE_SEGMENT_CONFIG_EXPORTS = new Set([
  "dynamic",
  "revalidate",
  "fetchCache",
  "runtime",
  "preferredRegion",
  "maxDuration",
  "dynamicParams",
]);

export const clientRouteSegmentConfigRule: RuleDefinition = {
  id: "client-route-segment-config",
  defaultSeverity: "error",
  category: "boundary",
  description:
    "Flags 'use client' App Router files (page.*, layout.*, route.*) that export Next.js route segment config constants.",
  check(ctx) {
    const findings: Finding[] = [];
    for (const route of ctx.routes.values()) {
      for (const filePath of [route.pageFile, route.layoutFile, route.routeFile]) {
        if (!filePath) continue;
        const file = ctx.files.get(filePath);
        if (!file || file.parsed.topDirective !== "use client") continue;

        for (const exp of file.parsed.exports) {
          if (exp.kind === "type" || exp.kind === "interface") continue;
          if (!ROUTE_SEGMENT_CONFIG_EXPORTS.has(exp.name)) continue;

          findings.push({
            ruleId: this.id,
            severity: this.defaultSeverity,
            category: this.category,
            file: filePath,
            line: exp.line,
            column: exp.column,
            message: `Client Component '${filePath}' exports route segment config '${exp.name}', which is only supported in Server Components.`,
            hint: "Remove `'use client'` from the route file and move interactive UI into a child Client Component.",
          });
        }
      }
    }
    return findings;
  },
};
