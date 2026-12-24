import path from "node:path";
import type { RuleDefinition } from "../types.js";

export const routeMissingRootLayoutRule: RuleDefinition = {
  id: "route-missing-root-layout",
  defaultSeverity: "error",
  category: "routing",
  description: "Reports an App Router page without a root layout in its route ancestry.",
  check(ctx) {
    const appDir = ctx.appDirRelPath;
    if (!appDir || ctx.routes.get(appDir)?.layoutFile) return [];

    for (const route of ctx.routes.values()) {
      if (!route.pageFile) continue;

      // A root layout can live below the app directory, including in a route group.
      let directory = route.dirRelPath;
      while (!ctx.routes.get(directory)?.layoutFile && directory !== appDir) {
        directory = path.posix.dirname(directory);
      }
      if (directory !== appDir) continue;

      return [
        {
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: route.pageFile,
          line: 1,
          column: 1,
          message: `Page '${route.pageFile}' has no root layout.`,
          hint: `Add a layout with <html> and <body> at '${appDir}/layout.tsx' or in an ancestor segment of this page.`,
        },
      ];
    }
    return [];
  },
};
