import type {
  DirectiveInfo,
  EnvUsage,
  ExportInfo,
  ImportInfo,
  ParsedFile,
  SuppressionMap,
} from "./types.js";

export function getLineAndColumn(source: string, index: number): { line: number; column: number } {
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < index && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: index - lastNewline };
}

/**
 * Produces two length- and newline-preserving views of `source`:
 * - `noComments`: comments replaced with spaces; strings/templates kept intact.
 * - `codeOnly`: comments and string/template text contents replaced with spaces
 *   (interpolations `${ ... }` inside templates are kept).
 *
 * Single/double quoted strings terminate at unescaped newlines so an apostrophe
 * in JSX prose (e.g. `<div>Don't panic</div>`) never corrupts subsequent lines.
 */
export function maskSource(source: string): { noComments: string; codeOnly: string } {
  const len = source.length;
  const noComments = new Array<string>(len);
  const codeOnly = new Array<string>(len);

  let i = 0;
  let templateDepth = 0;
  const braceStack: number[] = [];

  const copyBoth = (ch: string, idx: number) => {
    noComments[idx] = ch;
    codeOnly[idx] = ch;
  };

  const blankBoth = (ch: string, idx: number) => {
    const out = ch === "\n" || ch === "\r" ? ch : " ";
    noComments[idx] = out;
    codeOnly[idx] = out;
  };

  const keepNoCommentsBlankCode = (ch: string, idx: number) => {
    noComments[idx] = ch;
    codeOnly[idx] = ch === "\n" || ch === "\r" ? ch : " ";
  };

  const scanTemplateText = () => {
    while (i < len) {
      const ch = source[i]!;
      const next = source[i + 1];
      if (ch === "\\" && i + 1 < len) {
        keepNoCommentsBlankCode(ch, i);
        keepNoCommentsBlankCode(next!, i + 1);
        i += 2;
        continue;
      }
      if (ch === "`") {
        copyBoth(ch, i);
        i++;
        templateDepth--;
        return;
      }
      if (ch === "$" && next === "{") {
        copyBoth("$", i);
        copyBoth("{", i + 1);
        i += 2;
        braceStack.push(1);
        return;
      }
      keepNoCommentsBlankCode(ch, i);
      i++;
    }
  };

  // Skip leading shebang
  if (source.startsWith("#!")) {
    while (i < len && source[i] !== "\n") {
      blankBoth(source[i]!, i);
      i++;
    }
  }

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1];

    // Line comment
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") {
        blankBoth(source[i]!, i);
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      blankBoth(ch, i);
      blankBoth(next, i + 1);
      i += 2;
      while (i < len) {
        const c = source[i]!;
        const n = source[i + 1];
        blankBoth(c, i);
        if (c === "*" && n === "/") {
          blankBoth(n, i + 1);
          i += 2;
          break;
        }
        i++;
      }
      continue;
    }

    // Single or double quoted string (stops at unescaped newline for JSX safety)
    if (ch === "'" || ch === '"') {
      const quote = ch;
      copyBoth(ch, i);
      i++;
      while (i < len) {
        const c = source[i]!;
        if (c === "\n") {
          // Unterminated on this line (likely JSX apostrophe)
          break;
        }
        if (c === "\\" && i + 1 < len) {
          keepNoCommentsBlankCode(c, i);
          keepNoCommentsBlankCode(source[i + 1]!, i + 1);
          i += 2;
          continue;
        }
        if (c === quote) {
          copyBoth(c, i);
          i++;
          break;
        }
        keepNoCommentsBlankCode(c, i);
        i++;
      }
      continue;
    }

    // Template literal start
    if (ch === "`") {
      copyBoth(ch, i);
      i++;
      templateDepth++;
      scanTemplateText();
      continue;
    }

    // Track braces when inside a template interpolation ${ ... }
    if (templateDepth > 0 && braceStack.length > 0) {
      if (ch === "{") {
        braceStack[braceStack.length - 1] = braceStack[braceStack.length - 1]! + 1;
      } else if (ch === "}") {
        const top = braceStack[braceStack.length - 1]! - 1;
        if (top === 0) {
          braceStack.pop();
          copyBoth(ch, i);
          i++;
          scanTemplateText();
          continue;
        }
        braceStack[braceStack.length - 1] = top;
      }
    }

    copyBoth(ch, i);
    i++;
  }

  return {
    noComments: noComments.join(""),
    codeOnly: codeOnly.join(""),
  };
}

export function extractSuppressions(source: string): SuppressionMap {
  const fileIgnores = new Set<string>();
  const lineIgnores = new Map<number, Set<string>>();

  const addRules = (target: Set<string>, rawList: string | undefined) => {
    const cleaned = (rawList ?? "").trim();
    if (!cleaned || cleaned === "*") {
      target.add("*");
      return;
    }
    for (const part of cleaned.split(/[,\s]+/)) {
      const ruleId = part.trim();
      if (ruleId && /^[a-z0-9-]+$/i.test(ruleId)) {
        target.add(ruleId);
      }
    }
  };

  const commentRegex = /\/\/([^\n]*)|\/\*([\s\S]*?)\*\//g;
  let match: RegExpExecArray | null;
  while ((match = commentRegex.exec(source)) !== null) {
    const body = (match[1] ?? match[2] ?? "").trim();
    const fileMatch = /^app-router-audit-ignore-file(?:\s+(\*|[a-z0-9-,\s]+))?$/i.exec(body);
    if (fileMatch) {
      addRules(fileIgnores, fileMatch[1]);
      continue;
    }
    const nextLineMatch =
      /^app-router-audit-ignore-next-line(?:\s+(\*|[a-z0-9-,\s]+))?$/i.exec(body);
    if (nextLineMatch) {
      const { line } = getLineAndColumn(source, match.index);
      const targetLine = line + 1;
      let set = lineIgnores.get(targetLine);
      if (!set) {
        set = new Set<string>();
        lineIgnores.set(targetLine, set);
      }
      addRules(set, nextLineMatch[1]);
    }
  }

  return { fileIgnores, lineIgnores };
}

function getBraceDepthAt(codeOnly: string, index: number): number {
  let depth = 0;
  for (let i = 0; i < index && i < codeOnly.length; i++) {
    const ch = codeOnly.charCodeAt(i);
    if (ch === 123) depth++; // '{'
    else if (ch === 125 && depth > 0) depth--; // '}'
  }
  return depth;
}

export function extractDirectives(
  noComments: string,
  codeOnly: string = noComments,
): {
  directives: DirectiveInfo[];
  topDirective: "use client" | "use server" | null;
} {
  const directives: DirectiveInfo[] = [];
  const directiveRegex = /(^|[;\n])[ \t]*(['"])(use client|use server)\2[ \t]*(?=;|\r?\n|$)/g;

  const firstNonWhitespaceIndex = noComments.search(/\S/);
  let topDirective: "use client" | "use server" | null = null;

  let match: RegExpExecArray | null;
  while ((match = directiveRegex.exec(noComments)) !== null) {
    const prefixLen = match[1]?.length ?? 0;
    const rawSlice = match[0].slice(prefixLen);
    const quoteOffset = rawSlice.search(/['"]/);
    const directiveIndex = match.index + prefixLen + Math.max(0, quoteOffset);
    const value = match[3] as "use client" | "use server";
    const isTopLevel = directiveIndex === firstNonWhitespaceIndex;

    // Inline `'use server'` inside a function body (brace depth > 0) is valid in Next.js App Router
    if (!isTopLevel && value === "use server" && getBraceDepthAt(codeOnly, directiveIndex) > 0) {
      continue;
    }

    const { line, column } = getLineAndColumn(noComments, directiveIndex);
    if (isTopLevel) {
      topDirective = value;
    }
    directives.push({ value, line, column, isTopLevel });
  }

  return { directives, topDirective };
}

function isNamedImportAllTypeOnly(clause: string): boolean {
  const trimmed = clause.trim();
  const braceMatch = /^\{([\s\S]*)\}$/.exec(trimmed);
  if (!braceMatch) return false;
  const inner = braceMatch[1]!.trim();
  if (!inner) return true;
  const items = inner
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 && items.every((item) => /^type\s+/.test(item));
}

export function extractImports(noComments: string): ImportInfo[] {
  const imports: ImportInfo[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (info: ImportInfo) => {
    const key = `${info.line}:${info.column}:${info.specifier}:${info.isReexport ? "re" : "im"}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    imports.push(info);
  };

  // Static imports with `from`: match only a valid ES/TS import clause so
  // side-effect imports, import(), and TS `import x = ...` cannot span into a later import.
  const staticImportFrom =
    /(?:^|[\n;])[ \t]*import(?:\s+(type)(?=\s+[A-Za-z_$]|\s*[*{]))?(?:\s+(?=[A-Za-z_$])|\s*(?=[*{]))(\*\s*as\s+[A-Za-z_$][\w$]*|\{[^};]*\}|[A-Za-z_$][\w$]*(?:\s*,\s*(?:\*\s*as\s+[A-Za-z_$][\w$]*|\{[^};]*\}))?)(?:\s+|(?<=\}))from\s*(['"])([^'"\n]+)\3/gm;
  let match: RegExpExecArray | null;
  while ((match = staticImportFrom.exec(noComments)) !== null) {
    const hasTypeKeyword = Boolean(match[1]);
    const clause = match[2] ?? "";
    const specifier = match[4]!;
    const isTypeOnly = hasTypeKeyword || isNamedImportAllTypeOnly(clause);
    const idx = match.index + match[0].indexOf("import");
    const { line, column } = getLineAndColumn(noComments, idx);
    pushUnique({
      specifier,
      line,
      column,
      isTypeOnly,
      isDynamic: false,
      isReexport: false,
      isWildcardReexport: false,
    });
  }

  // Side-effect imports: import 'spec'
  const sideEffectImport = /(?:^|[\n;])[ \t]*import\s*(['"])([^'"\n]+)\1/gm;
  while ((match = sideEffectImport.exec(noComments)) !== null) {
    const specifier = match[2]!;
    const idx = match.index + match[0].indexOf("import");
    const { line, column } = getLineAndColumn(noComments, idx);
    pushUnique({
      specifier,
      line,
      column,
      isTypeOnly: false,
      isDynamic: false,
      isReexport: false,
      isWildcardReexport: false,
    });
  }

  // Re-exports: export * from 'spec' | export { ... } from 'spec'
  const reexportRegex =
    /(?:^|[\n;])[ \t]*export(?:\s+(type)(?=\s*[*{]))?\s*(\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^};]*\})(?:\s+|(?<=[*}]))from\s*(['"])([^'"\n]+)\3/gm;
  while ((match = reexportRegex.exec(noComments)) !== null) {
    const hasTypeKeyword = Boolean(match[1]);
    const clause = match[2]!.trim();
    const specifier = match[4]!;
    const isWildcard = clause.startsWith("*");
    const isTypeOnly = hasTypeKeyword || (!isWildcard && isNamedImportAllTypeOnly(clause));
    const idx = match.index + match[0].indexOf("export");
    const { line, column } = getLineAndColumn(noComments, idx);
    pushUnique({
      specifier,
      line,
      column,
      isTypeOnly,
      isDynamic: false,
      isReexport: true,
      isWildcardReexport: isWildcard && !isTypeOnly,
    });
  }

  // Dynamic import('spec')
  const dynamicImportRegex = /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*(?:,[\s\S]*?)?\)/g;
  while ((match = dynamicImportRegex.exec(noComments)) !== null) {
    const specifier = match[2]!;
    const { line, column } = getLineAndColumn(noComments, match.index);
    pushUnique({
      specifier,
      line,
      column,
      isTypeOnly: false,
      isDynamic: true,
      isReexport: false,
      isWildcardReexport: false,
    });
  }

  // CommonJS require('spec')
  const requireRegex = /\brequire\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g;
  while ((match = requireRegex.exec(noComments)) !== null) {
    const specifier = match[2]!;
    const { line, column } = getLineAndColumn(noComments, match.index);
    pushUnique({
      specifier,
      line,
      column,
      isTypeOnly: false,
      isDynamic: false,
      isReexport: false,
      isWildcardReexport: false,
    });
  }

  return imports;
}

export function extractExports(noComments: string): ExportInfo[] {
  const exports: ExportInfo[] = [];

  const exportDeclRegex =
    /^[ \t]*export\s+(default\s+)?(async\s+)?(function|class|const|let|var|enum|type|interface)\b\s*([A-Za-z_$][\w$]*)?([^\n]*)/gm;
  let match: RegExpExecArray | null;
  while ((match = exportDeclRegex.exec(noComments)) !== null) {
    const isDefault = Boolean(match[1]);
    const isAsync = Boolean(match[2]);
    const keyword = match[3]!;
    const name = match[4] ?? (isDefault ? "default" : "<anonymous>");
    const rest = match[5] ?? "";
    const { line, column } = getLineAndColumn(noComments, match.index + match[0].indexOf("export"));

    let kind: ExportInfo["kind"] = "unknown";
    if (keyword === "function") {
      kind = isAsync ? "async-function" : "function";
    } else if (keyword === "class") {
      kind = "class";
    } else if (keyword === "enum") {
      kind = "enum";
    } else if (keyword === "type") {
      kind = "type";
    } else if (keyword === "interface") {
      kind = "interface";
    } else if (keyword === "const" || keyword === "let" || keyword === "var") {
      if (/=\s*async(?:\s*\(|\s+[A-Za-z_$][\w$]*\s*=>|\s+function\b|\s*<)/.test(rest)) {
        kind = "async-arrow";
      } else {
        kind = keyword;
      }
    }

    exports.push({
      name: isDefault && keyword === "function" ? name || "default" : name,
      kind,
      line,
      column,
      ...(isDefault ? { isDefault: true } : {}),
    });
  }

  // `export default <expr>` (skip declarations already caught above).
  const defaultExprRegex =
    /^[ \t]*export\s+default\b(?!\s+(?:(?:async\s+)?(?:function|class)\b|(?:type|interface)\s+[A-Za-z_$]))\s+/gm;
  while ((match = defaultExprRegex.exec(noComments)) !== null) {
    const { line, column } = getLineAndColumn(noComments, match.index + match[0].indexOf("export"));
    exports.push({ name: "default", kind: "default", line, column, isDefault: true });
  }

  // Named local export lists (without `from`): export { metadata, foo as bar }
  const namedExportListRegex = /^[ \t]*export\s+(type\s+)?\{([^}]*)\}(?!\s*from\b)/gm;
  while ((match = namedExportListRegex.exec(noComments)) !== null) {
    if (match[1]) continue; // `export type { ... }`
    const rawItems = match[2]!.split(",");
    const { line, column } = getLineAndColumn(noComments, match.index + match[0].indexOf("export"));
    for (const rawItem of rawItems) {
      const item = rawItem.trim();
      if (!item || /^type\s+/.test(item)) continue;
      const parts = item.split(/\s+as\s+/);
      const exportedName = (parts[1] ?? parts[0]!).trim();
      if (exportedName) {
        exports.push({
          name: exportedName,
          kind: "unknown",
          line,
          column,
          ...(exportedName === "default" ? { isDefault: true } : {}),
        });
      }
    }
  }

  return exports;
}

export function extractEnvUsages(noComments: string, codeOnly: string = noComments): EnvUsage[] {
  const usages: EnvUsage[] = [];
  const envStartRegex = /\bprocess\.env\b/g;
  const suffixRegex = /^\.([A-Z_][A-Z0-9_]*)|^\[\s*(['"])([A-Z_][A-Z0-9_]*)\2\s*\]/;

  let match: RegExpExecArray | null;
  while ((match = envStartRegex.exec(codeOnly)) !== null) {
    const afterOffset = match.index + match[0].length;
    const suffix = suffixRegex.exec(noComments.slice(afterOffset));
    if (!suffix) continue;
    const name = (suffix[1] ?? suffix[3])!;
    const { line, column } = getLineAndColumn(codeOnly, match.index);
    usages.push({ name, line, column });
  }
  return usages;
}

export function findImgElements(codeOnly: string): Array<{ line: number; column: number }> {
  const hits: Array<{ line: number; column: number }> = [];
  const imgRegex = /<img(?=[\s/>])/g;
  let match: RegExpExecArray | null;
  while ((match = imgRegex.exec(codeOnly)) !== null) {
    const prevChar = codeOnly[match.index - 1] ?? "";
    // Avoid matching generic type arguments like `Foo<img>`
    if (/[A-Za-z0-9_$]/.test(prevChar)) continue;
    hits.push(getLineAndColumn(codeOnly, match.index));
  }
  return hits;
}

const CLIENT_HOOK_REGEX =
  /\b(?:useState|useEffect|useLayoutEffect|useReducer|useRef|useContext|useCallback|useMemo|useTransition|useDeferredValue|useOptimistic|useActionState|useSyncExternalStore|useImperativeHandle|useInsertionEffect|useFormStatus|useParams|usePathname|useRouter|useSearchParams|useSelectedLayoutSegment|useSelectedLayoutSegments|useId|createContext|forwardRef)\s*(?:<[^>]*>)?\s*\(/;

const CUSTOM_HOOK_CALL_REGEX = /\buse[A-Z][A-Za-z0-9_]*\s*(?:<[^>]*>)?\s*\(/;

const BROWSER_GLOBAL_REGEX =
  /\b(?:window|document|localStorage|sessionStorage|navigator|matchMedia|ResizeObserver|IntersectionObserver|MutationObserver|requestAnimationFrame|cancelAnimationFrame|EventSource|WebSocket|Notification|BroadcastChannel|FileReader|XMLHttpRequest|history|location)\b/;

const EVENT_HANDLER_PROP_REGEX = /\bon[A-Z][A-Za-z0-9_]*\s*=\s*\{/;

const CLASS_COMPONENT_REGEX = /\bextends\s+(?:React\.)?(?:Pure)?Component\b/;

const DIALOG_CALL_REGEX = /\b(?:alert|confirm|prompt)\s*\(/;

const DANGEROUS_HTML_REGEX = /\bdangerouslySetInnerHTML\b|\bformAction\b|\b<style\s+jsx\b/;

export function hasClientUsageSignals(codeOnly: string): boolean {
  return (
    CLIENT_HOOK_REGEX.test(codeOnly) ||
    CUSTOM_HOOK_CALL_REGEX.test(codeOnly) ||
    BROWSER_GLOBAL_REGEX.test(codeOnly) ||
    EVENT_HANDLER_PROP_REGEX.test(codeOnly) ||
    CLASS_COMPONENT_REGEX.test(codeOnly) ||
    DIALOG_CALL_REGEX.test(codeOnly) ||
    DANGEROUS_HTML_REGEX.test(codeOnly)
  );
}

export function hasAsyncDefaultExport(noComments: string): boolean {
  return /^export\s+default\s+async\s+function\b/m.test(noComments);
}

export function parseSourceFile(source: string): ParsedFile {
  const { noComments, codeOnly } = maskSource(source);
  const { directives, topDirective } = extractDirectives(noComments, codeOnly);
  const imports = extractImports(noComments);
  const exports = extractExports(noComments);
  const envUsages = extractEnvUsages(noComments, codeOnly);
  const imgLines = findImgElements(codeOnly);
  const suppressions = extractSuppressions(source);

  return {
    directives,
    topDirective,
    imports,
    exports,
    envUsages,
    imgLines,
    hasClientSignals: hasClientUsageSignals(codeOnly),
    hasAsyncDefaultExport: hasAsyncDefaultExport(noComments),
    suppressions,
  };
}
