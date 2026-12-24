import type { Finding, RuleDefinition } from "../types.js";

const EXPORT_PAIRS = [
  ["metadata", "generateMetadata"],
  ["viewport", "generateViewport"],
] as const;

export const routeMetadataConflictRule: RuleDefinition = {
  id: "route-metadata-conflict",
  defaultSeverity: "error",
  category: "routing",
  description: "Detects conflicting static and dynamic metadata or viewport exports in App Router pages and layouts.",
  check(ctx) {
    const findings: Finding[] = [];

    for (const route of ctx.routes.values()) {
      for (const filePath of [route.pageFile, route.layoutFile]) {
        if (!filePath) continue;
        const file = ctx.files.get(filePath);
        if (!file) continue;

        const exports = file.parsed.exports.filter(
          (exp) => !exp.isDefault && exp.kind !== "type" && exp.kind !== "interface",
        );
        for (const [staticName, dynamicName] of EXPORT_PAIRS) {
          const dynamicExport = exports.find((exp) => exp.name === dynamicName);
          if (!dynamicExport || !exports.some((exp) => exp.name === staticName)) continue;

          findings.push({
            ruleId: this.id,
            severity: this.defaultSeverity,
            category: this.category,
            file: filePath,
            line: dynamicExport.line,
            column: dynamicExport.column,
            message: `'${filePath}' exports both '${staticName}' and '${dynamicName}'.`,
            hint: `Keep '${staticName}' for static values or '${dynamicName}' for values computed at runtime.`,
          });
        }
      }
    }
    return findings;
  },
};
