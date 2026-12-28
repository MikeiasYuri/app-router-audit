import path from "node:path";
import { getLineAndColumn, maskSource } from "../lexer.js";
import type { Finding, ProjectContext, RuleDefinition } from "../types.js";

/** Hooks that Next.js rejects or that fail at runtime in a Server Component, by package. */
const CLIENT_ONLY_HOOKS: Record<string, Set<string>> = {
  react: new Set([
    "useActionState",
    "useContext",
    "useDeferredValue",
    "useEffect",
    "useImperativeHandle",
    "useInsertionEffect",
    "useLayoutEffect",
    "useOptimistic",
    "useReducer",
    "useRef",
    "useState",
    "useSyncExternalStore",
    "useTransition",
  ]),
  "react-dom": new Set(["useFormState", "useFormStatus"]),
  "next/navigation": new Set([
    "useParams",
    "usePathname",
    "useRouter",
    "useSearchParams",
    "useSelectedLayoutSegment",
    "useSelectedLayoutSegments",
  ]),
};

/** Files that Next.js renders on the server unless they declare 'use client'. */
const SERVER_ENTRY_STEMS = new Set(["page", "layout", "template", "loading", "not-found", "default"]);

// `import { a, type b } from 'spec'` and `import React, { a } from 'spec'`
const NAMED_IMPORT_REGEX = /(^|[\n;])[ \t]*import\s+(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]*)\}\s*from\s*(['"])([^'"\n]+)\3/g;

/**
 * Files in the server module graph. A hook file without a directive is fine
 * when only 'use client' modules import it, so follow imports from the server
 * entry files and stop at modules that declare a directive.
 */
function collectServerModules(ctx: ProjectContext): Set<string> {
  const serverModules = new Set<string>();
  const visit = (relPath: string) => {
    const file = ctx.files.get(relPath);
    if (file && file.parsed.topDirective === null) serverModules.add(relPath);
  };

  for (const relPath of ctx.files.keys()) {
    if (ctx.appDirRelPath === null || !relPath.startsWith(`${ctx.appDirRelPath}/`)) continue;
    if (SERVER_ENTRY_STEMS.has(path.posix.parse(relPath).name)) visit(relPath);
  }
  // A Set also iterates over the entries added during the loop.
  for (const relPath of serverModules) {
    for (const { info, targetRelPath } of ctx.files.get(relPath)!.resolvedImports) {
      if (!info.isTypeOnly && targetRelPath) visit(targetRelPath);
    }
  }
  return serverModules;
}

export const clientHooksMissingUseClientRule: RuleDefinition = {
  id: "client-hooks-missing-use-client",
  defaultSeverity: "error",
  category: "boundary",
  description:
    "Detects client-only React and Next.js hooks imported by Server Component modules that lack a 'use client' directive.",
  check(ctx) {
    const findings: Finding[] = [];

    for (const relPath of collectServerModules(ctx)) {
      const { source } = ctx.files.get(relPath)!;
      const { noComments, codeOnly } = maskSource(source);

      for (const match of noComments.matchAll(NAMED_IMPORT_REGEX)) {
        const specifier = match[4]!;
        const clientHooks = Object.hasOwn(CLIENT_ONLY_HOOKS, specifier) ? CLIENT_ONLY_HOOKS[specifier] : undefined;
        const index = match.index + match[0].indexOf("import");
        // `codeOnly` blanks string contents, so this skips imports inside a template literal.
        if (!clientHooks || !codeOnly.startsWith("import", index)) continue;

        const hooks = match[2]!
          .split(",")
          .map((binding) => binding.trim().split(/\s+/)[0]!)
          .filter((name) => clientHooks.has(name));
        if (hooks.length === 0) continue;

        findings.push({
          ruleId: this.id,
          severity: this.defaultSeverity,
          category: this.category,
          file: relPath,
          ...getLineAndColumn(source, index),
          message: `Server Component module imports ${hooks.map((hook) => `\`${hook}\``).join(", ")} from '${specifier}' without a 'use client' directive.`,
          hint: "Add 'use client' at the top of this file, or move the code that uses the hook into its own 'use client' component.",
        });
      }
    }

    return findings;
  },
};
