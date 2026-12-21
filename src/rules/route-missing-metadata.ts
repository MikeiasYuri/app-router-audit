import path from "node:path";
import type { Finding, ProjectContext, RuleDefinition, ScannedFile } from "../types.js";

const METADATA_EXPORTS = new Set(["metadata", "generateMetadata"]);

function exportsMetadata(file: ScannedFile | undefined): boolean {
  if (!file) return false;
  return file.parsed.exports.some(
    (exp) => METADATA_EXPORTS.has(exp.name) && exp.kind !== "type" && exp.kind !== "interface",
  );
}

function ancestorLayoutExportsMetadata(ctx: ProjectContext, startDir: string): boolean {
  if (!ctx.appDirRelPath) return false;
  let current = startDir;
  while (true) {
    const entry = ctx.routes.get(current);
    if (entry?.layoutFile && exportsMetadata(ctx.files.get(entry.layoutFile))) return true;
    if (current === ctx.appDirRelPath) break;
    const parent = path.posix.dirname(current);
    if (parent === current || !parent.startsWith(ctx.appDirRelPath)) break;
    current = parent;
  }
  return false;
}

export const routeMissingMetadataRule: RuleDefinition = {
  id: "route-missing-metadata",
  defaultSeverity: "info",
  category: "config",
  description:
    "Reports Server Component page.* files where neither the page nor any ancestor layout.* exports metadata or generateMetadata.",
  check(ctx) {
    const findings: Finding[] = [];
    if (!ctx.appDirRelPath) return findings;

    for (const route of ctx.routes.values()) {
      if (!route.pageFile) continue;
      const page = ctx.files.get(route.pageFile);
      if (!page) continue;
      // Client pages cannot export metadata; covered by client-metadata-export / client-root-entry
      if (page.parsed.topDirective === "use client") continue;
      if (exportsMetadata(page)) continue;
      if (ancestorLayoutExportsMetadata(ctx, route.dirRelPath)) continue;

      findings.push({
        ruleId: this.id,
        severity: this.defaultSeverity,
        category: this.category,
        file: route.pageFile,
        line: 1,
        column: 1,
        message: `Page '${route.pageFile}' has no metadata or generateMetadata export in the page or any ancestor layout up to '${ctx.appDirRelPath}'.`,
        hint: "Export `metadata` or `generateMetadata` from the page or a parent layout to set the document title and description for SEO and link previews.",
      });
    }
    return findings;
  },
};
