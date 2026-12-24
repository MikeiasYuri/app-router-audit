import type { Finding, RuleDefinition } from "../types.js";
import { isInternalFrameworkEnv } from "./env-missing-from-example.js";

export const envServerInClientModuleRule: RuleDefinition = {
  id: "env-server-in-client-module",
  defaultSeverity: "warn",
  category: "security",
  description:
    "Flags non-NEXT_PUBLIC_ environment variables read in 'use client' modules or in modules they import.",
  check(ctx, config) {
    const findings: Finding[] = [];
    const ignored = new Set(config.ignoreEnvNames);

    for (const [relPath, chain] of ctx.clientReachableFrom) {
      const file = ctx.files.get(relPath);
      if (!file) continue;
      const isDirect = chain.length === 1;
      const seen = new Set<string>();

      for (const usage of file.parsed.envUsages) {
        if (usage.name.startsWith("NEXT_PUBLIC_")) continue;
        if (ignored.has(usage.name) || isInternalFrameworkEnv(usage.name)) continue;
        const key = `${usage.name}:${usage.line}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: relPath,
          line: usage.line,
          column: usage.column,
          message: isDirect
            ? `'use client' module reads '${usage.name}', which is undefined in the browser.`
            : `Module reads '${usage.name}', which is undefined in the browser, and is imported by a 'use client' module via ${chain.join(" -> ")}.`,
          hint: "Read it in a Server Component, Route Handler, or 'use server' action and pass down only what the client needs. If your Next.js config inlines it on purpose, list it in `ignoreEnvNames`.",
          ...(isDirect ? {} : { chain }),
        });
      }
    }

    return findings;
  },
};
