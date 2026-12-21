import { maskSource } from "../lexer.js";
import type { Finding, RuleDefinition } from "../types.js";

const ASYNC_KINDS = new Set(["async-function", "async-arrow"]);
// `export default async () => ...` / `export default async function () {}` are recorded as kind "default"
const DEFAULT_ASYNC_REGEX = /(?:^|[\n;])[ \t]*export\s+default\s+async\b/m;

function isComponentName(name: string): boolean {
  return name === "default" || /^[A-Z]/.test(name);
}

export const clientAsyncComponentRule: RuleDefinition = {
  id: "client-async-component",
  defaultSeverity: "error",
  category: "boundary",
  description:
    "Detects async function components exported from 'use client' modules (Client Components cannot be async).",
  check(ctx) {
    const findings: Finding[] = [];

    for (const file of ctx.files.values()) {
      if (file.parsed.topDirective !== "use client") continue;

      let flagged = false;
      for (const exp of file.parsed.exports) {
        if (!ASYNC_KINDS.has(exp.kind)) continue;
        if (!isComponentName(exp.name)) continue;
        flagged = true;
        findings.push(makeFinding(this, file.relPath, exp.line, exp.column, exp.name));
      }

      if (!flagged) {
        const defaultExport = file.parsed.exports.find(
          (exp) => exp.kind === "default" && exp.name === "default",
        );
        if (defaultExport) {
          const { noComments } = maskSource(file.source);
          if (DEFAULT_ASYNC_REGEX.test(noComments)) {
            findings.push(
              makeFinding(this, file.relPath, defaultExport.line, defaultExport.column, "default"),
            );
          }
        }
      }
    }

    return findings;
  },
};

function makeFinding(
  rule: RuleDefinition,
  file: string,
  line: number,
  column: number,
  name: string,
): Finding {
  const label = name === "default" ? "default export" : `'${name}'`;
  return {
    ruleId: rule.id,
    severity: rule.defaultSeverity,
    category: rule.category,
    file,
    line,
    column,
    message: `'use client' module exports async component ${label}. Client Components cannot be async functions.`,
    hint: "Fetch data in a parent Server Component and pass it down as props, or load it on the client with an effect or data library.",
  };
}
