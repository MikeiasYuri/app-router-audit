import type { Finding, RuleDefinition } from "../types.js";

// Each kind of dynamic segment has its own slot at a given URL prefix.
function dynamicSlot(segment: string): string | null {
  if (/^\[\[\.\.\.[^\[\]]+\]\]$/.test(segment)) return "[[...]]";
  if (/^\[\.\.\.[^\[\]]+\]$/.test(segment)) return "[...]";
  if (/^\[[^\[\]]+\]$/.test(segment)) return "[]";
  return null;
}

export const routeDuplicateDynamicParamRule: RuleDefinition = {
  id: "route-duplicate-dynamic-param",
  defaultSeverity: "error",
  category: "routing",
  description: "Detects different parameter names for the same dynamic URL segment.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;
    const slots = new Map<string, { first: string; file: string; seen: Set<string> }>();

    for (const route of ctx.routes.values()) {
      const file = route.pageFile ?? route.routeFile;
      if (!file) continue;
      const segments = route.dirRelPath.slice(ctx.appDirRelPath.length + 1).split("/");
      if (segments.some((part) => part.startsWith("_"))) continue;

      let prefix = "";
      for (const segment of segments) {
        // Route groups and parallel slots do not contribute to the URL.
        if (segment.startsWith("@") || (segment.startsWith("(") && segment.endsWith(")"))) continue;
        const slot = dynamicSlot(segment);
        prefix += "/" + (slot ?? segment);
        if (!slot) continue;

        const previous = slots.get(prefix);
        if (!previous) {
          slots.set(prefix, { first: segment, file, seen: new Set([segment]) });
          continue;
        }
        // Several pages can descend from a single conflicting directory.
        if (previous.seen.has(segment)) continue;
        previous.seen.add(segment);
        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file,
          line: 1,
          column: 1,
          message: `Parameter '${segment}' conflicts with '${previous.first}' in '${previous.file}' at the same URL segment.`,
          hint: "Use the same parameter name for this segment in all routes sharing the URL prefix.",
        });
      }
    }
    return findings;
  },
};
