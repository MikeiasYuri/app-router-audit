import type { Finding, RuleDefinition } from "../types.js";

const HEAVY_ROOT_PACKAGES = new Set(["lodash", "moment"]);

export const clientHeavyPackageImportRule: RuleDefinition = {
  id: "client-heavy-package-import",
  defaultSeverity: "warn",
  category: "performance",
  description:
    "Warns when a 'use client' module or a file reachable from one imports the root entry of a heavy library such as lodash or moment.",
  check(ctx) {
    const findings: Finding[] = [];

    for (const [relPath, chain] of ctx.clientReachableFrom.entries()) {
      const file = ctx.files.get(relPath);
      if (!file) continue;

      for (const imp of file.resolvedImports) {
        if (imp.info.isTypeOnly) continue;
        if (!HEAVY_ROOT_PACKAGES.has(imp.info.specifier)) continue;

        const fullChain = [...chain, imp.info.specifier];
        const isDirect = chain.length === 1;
        const entryFile = chain[0]!;

        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: entryFile,
          line: isDirect ? imp.info.line : 1,
          column: isDirect ? imp.info.column : 1,
          message: isDirect
            ? `'use client' module imports the full '${imp.info.specifier}' package.`
            : `'use client' module transitively imports the full '${imp.info.specifier}' package via ${fullChain.join(" -> ")}.`,
          hint: imp.info.specifier === "lodash"
            ? "Import individual functions instead (e.g. 'lodash/debounce') or use a lighter alternative, to keep the client bundle small."
            : "Use a lighter date library or the built-in Intl APIs, to keep the client bundle small."
,
          chain: fullChain,
        });
      }
    }

    return findings;
  },
};
