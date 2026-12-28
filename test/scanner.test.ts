import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { loadTsPathAliases, resolveImportToFile } from "../src/resolver.js";
import { scanProject } from "../src/scanner.js";

const tempDirs: string[] = [];
const ROOT_LAYOUT = "export default function Layout({ children }) { return <html><body>{children}</body></html>; }";

function createFixture(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-router-audit-"));
  tempDirs.push(dir);
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("scanProject", () => {
  it("names the env example it read when reporting a missing variable", () => {
    const root = createFixture({
      ".env.sample": "KNOWN_FLAG=\n",
      "app/page.ts": "export const flags = [process.env.KNOWN_FLAG, process.env.MISSING_FLAG];\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["env-missing-from-example"] });
    assert.deepEqual(result.findings.map((finding) => finding.message), [
      "Environment variable 'MISSING_FLAG' is referenced in code but missing from .env.sample.",
    ]);
  });

  it("counts exported and empty assignments but skips commented-out env keys", () => {
    const root = createFixture({
      ".env.example": "  # COMMENTED=unused\nexport API_URL=https://example.com\nEMPTY=\n",
      "app/page.ts": "export const values = [process.env.COMMENTED, process.env.API_URL, process.env.EMPTY];\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["env-missing-from-example"] });
    assert.deepEqual(result.findings.map((finding) => finding.message), [
      "Environment variable 'COMMENTED' is referenced in code but missing from .env.example.",
    ]);
  });

  it("ignores configured names and internal Next.js prefixes but still checks public env keys", () => {
    const root = createFixture({
      ".env.example": "",
      "app-router-audit.config.json": JSON.stringify({ ignoreEnvNames: ["BUILD_ID"] }),
      "app/page.ts": [
        "export const build = process.env.BUILD_ID;",
        "export const debug = process.env.NEXT_PRIVATE_DEBUG;",
        "export const trace = process.env.NEXT_OTEL_TRACE;",
        "export const base = process.env.__NEXT_ROUTER_BASEPATH;",
        "export const url = process.env.NEXT_PUBLIC_API_URL;",
      ].join("\n"),
    });
    const result = scanProject({ rootDir: root, onlyRules: ["env-missing-from-example"] });
    assert.deepEqual(result.findings.map((finding) => finding.message), [
      "Environment variable 'NEXT_PUBLIC_API_URL' is referenced in code but missing from .env.example.",
    ]);
  });

  for (const ext of ["mts", "cts", "mjs", "cjs"]) {
    it(`registers .${ext} pages and route handlers without treating dotted filenames as routes`, () => {
      const page = `app/page.${ext}`;
      const route = `app/api/health/route.${ext}`;
      const root = createFixture({
        [page]: "export const title = 'Home';\n",
        [route]: "export const runtime = 'nodejs';\n",
        [`app/other/page.test.${ext}`]: "export {};\n",
      });

      const result = scanProject({
        rootDir: root,
        onlyRules: ["route-missing-default-export", "route-api-missing-http-export"],
      });
      assert.equal(result.summary.routesFound, 2);
      assert.deepEqual(result.findings.map((f) => f.file).sort(), [route, page]);
    });
  }

  it("resolves exact aliases without matching unrelated prefixed packages", () => {
    const root = createFixture({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: { utils: ["./src/utils.ts"], "lib/*": ["./src/*"] },
        },
      }),
      "src/utils.ts": "export const util = 1;",
      "src/date.ts": "export const date = 1;",
      "app/page.tsx": "export default function Page() {}",
    });
    const aliases = loadTsPathAliases(root);
    const utils = path.join(root, "src/utils.ts");
    const date = path.join(root, "src/date.ts");
    const from = path.join(root, "app/page.tsx");
    const files = new Set([utils, date, from]);

    assert.equal(resolveImportToFile("utils", from, aliases, files), utils);
    assert.equal(resolveImportToFile("utils-extra", from, aliases, files), null);
    assert.equal(resolveImportToFile("utils/date", from, aliases, files), null);
    assert.equal(resolveImportToFile("lib/date", from, aliases, files), date);
  });

  it("detects transitive server-only import via tsconfig alias and respects 'use server' RPC boundary", () => {
    const root = createFixture({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: { "@/*": ["src/*"] },
        },
      }),
      "src/lib/db.ts": "import 'server-only';\nexport const db = {};\n",
      "src/lib/shared.ts": "import { db } from '@/lib/db';\nexport const getDb = () => db;\n",
      "src/lib/actions.ts": "'use server';\nimport 'node:fs';\nexport async function save() { return true; }\n",
      "src/components/BadClient.tsx": [
        "'use client';",
        "import { useState } from 'react';",
        "import { getDb } from '@/lib/shared';",
        "export function BadClient() { useState(0); return String(getDb()); }",
      ].join("\n"),
      "src/components/GoodClient.tsx": [
        "'use client';",
        "import { useState } from 'react';",
        "import { save } from '@/lib/actions';",
        "import type { Dirent } from 'node:fs';",
        "export function GoodClient(_d?: Dirent) { useState(0); return <button onClick={() => save()}>Save</button>; }",
      ].join("\n"),
    });

    const result = scanProject({ rootDir: root });
    const boundaryFindings = result.findings.filter((f) => f.ruleId === "client-server-only-import");
    assert.equal(boundaryFindings.length, 1);
    assert.equal(boundaryFindings[0]?.file, "src/components/BadClient.tsx");
    assert.deepEqual(boundaryFindings[0]?.chain, [
      "src/components/BadClient.tsx",
      "src/lib/shared.ts",
      "src/lib/db.ts",
      "server-only",
    ]);
  });

  it("flags strictly Node-only node:* builtins imported in 'use client' modules", () => {
    const root = createFixture({
      "src/components/AsyncHooksClient.tsx": [
        "'use client';",
        "import { AsyncLocalStorage } from 'node:async_hooks';",
        "export function AsyncHooksClient() { return String(typeof AsyncLocalStorage); }",
      ].join("\n"),
      "src/components/ZlibClient.tsx": [
        "'use client';",
        "import { gzipSync } from 'node:zlib';",
        "export function ZlibClient() { return String(typeof gzipSync); }",
      ].join("\n"),
      "src/components/SafeTypeOnly.tsx": [
        "'use client';",
        "import type { IncomingMessage } from 'node:http';",
        "export function SafeTypeOnly(_req?: IncomingMessage) { return null; }",
      ].join("\n"),
    });

    const result = scanProject({ rootDir: root, onlyRules: ["client-server-only-import"] });
    const findings = result.findings.filter((f) => f.ruleId === "client-server-only-import");
    assert.deepEqual(
      findings.map((f) => f.file).sort(),
      ["src/components/AsyncHooksClient.tsx", "src/components/ZlibClient.tsx"],
    );
    assert.deepEqual(
      findings.map((f) => f.chain?.at(-1)).sort(),
      ["node:async_hooks", "node:zlib"],
    );
  });

  it("flags metadata exports, misplaced directives, invalid server action exports, and page/route conflicts", () => {
    const root = createFixture({
      "app/layout.tsx": [
        "'use client';",
        "export const metadata = { title: 'Oops' };",
        "export default function Layout({ children }: { children: React.ReactNode }) { return <html><body>{children}</body></html>; }",
      ].join("\n"),
      "app/dashboard/page.tsx": "export default async function Page() { return <div />; }\n",
      "app/dashboard/route.ts": "export async function GET() { return new Response('ok'); }\n",
      "app/components/Late.tsx": "import React from 'react';\n'use client';\nexport function Late() { return <div />; }\n",
      "app/actions.ts": [
        "'use server';",
        "export const ALLOWED = async () => 'ok';",
        "export const BAD_CONST = 123;",
        "export function badSync() { return 1; }",
      ].join("\n"),
    });

    const result = scanProject({ rootDir: root });
    const ids = new Set(result.findings.map((f) => f.ruleId));

    assert.ok(ids.has("client-metadata-export"));
    assert.ok(ids.has("client-root-entry"));
    assert.ok(ids.has("route-and-page-conflict"));
    assert.ok(ids.has("client-directive-misplaced"));
    assert.ok(ids.has("use-server-non-async-export"));
    assert.ok(ids.has("route-missing-error-boundary"));
    assert.ok(ids.has("route-missing-loading-boundary"));

    const serverActionFindings = result.findings.filter(
      (f) => f.ruleId === "use-server-non-async-export",
    );
    assert.equal(serverActionFindings.length, 2);
  });

  it("handles env rules without false positives on public publishable keys", () => {
    const root = createFixture({
      ".env.example": "KNOWN_VAR=\nNEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=\n",
      "app/config.ts": [
        "export const a = process.env.KNOWN_VAR;",
        "export const b = process.env.NODE_ENV;",
        "export const c = process.env.MISSING_API_URL;",
        "export const d = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;",
        "export const e = process.env.NEXT_PUBLIC_STRIPE_SECRET;",
      ].join("\n"),
    });

    const result = scanProject({ rootDir: root });
    const secretFindings = result.findings.filter((f) => f.ruleId === "env-public-secret-name");
    assert.equal(secretFindings.length, 1);
    assert.match(secretFindings[0]!.message, /NEXT_PUBLIC_STRIPE_SECRET/);

    const missingFindings = result.findings.filter((f) => f.ruleId === "env-missing-from-example");
    assert.deepEqual(
      missingFindings.map((f) => f.message.match(/'([^']+)'/)?.[1]).sort(),
      ["MISSING_API_URL", "NEXT_PUBLIC_STRIPE_SECRET"],
    );
  });

  it("flags secret-looking NEXT_PUBLIC_ names but not safe public keys or server-only names", () => {
    const flagged = [
      "NEXT_PUBLIC_DATABASE_URL",
      "NEXT_PUBLIC_SERVICE_ROLE_KEY",
      "NEXT_PUBLIC_JWT_SECRET",
      "NEXT_PUBLIC_SMTP_PASS",
    ];
    // PASSWORD also matches a secret pattern; these public keys must take precedence.
    const ignored = [
      "NEXT_PUBLIC_PASSWORD_RESET_PUBLIC_KEY",
      "NEXT_PUBLIC_PASSWORD_RESET_SITE_KEY",
      "NEXT_PUBLIC_PASSWORD_RESET_ANON_KEY",
      "NEXT_PUBLIC_PASSWORD_RESET_PUBLISHABLE_KEY",
      "DATABASE_URL",
      "SMTP_PASS",
    ];
    const root = createFixture({
      "app/config.ts": [...flagged, ...ignored].map((name) => `void process.env.${name};`).join("\n"),
    });

    const { findings } = scanProject({ rootDir: root, onlyRules: ["env-public-secret-name"] });
    assert.deepEqual(findings.map((f) => f.message.match(/'([^']+)'/)?.[1]), flagged);
  });

  it("deduplicates public secret findings per variable and line within each file", () => {
    const database = "process.env.NEXT_PUBLIC_DATABASE_URL";
    const root = createFixture({
      "app/a.ts": [
        `[${database}, ${database}, process.env.NEXT_PUBLIC_SMTP_PASS];`,
        `void ${database};`,
      ].join("\n"),
      "app/b.ts": `void ${database};`,
    });

    const { findings } = scanProject({ rootDir: root, onlyRules: ["env-public-secret-name"] });
    assert.deepEqual(
      findings.map((f) => [f.file, f.line, f.message.match(/'([^']+)'/)?.[1]]),
      [
        ["app/a.ts", 1, "NEXT_PUBLIC_DATABASE_URL"],
        ["app/a.ts", 1, "NEXT_PUBLIC_SMTP_PASS"],
        ["app/a.ts", 2, "NEXT_PUBLIC_DATABASE_URL"],
        ["app/b.ts", 1, "NEXT_PUBLIC_DATABASE_URL"],
      ],
    );
  });

  it("flags error.* and global-error.* files without a top-level 'use client'", () => {
    const scan = (files: Record<string, string>) =>
      scanProject({
        rootDir: createFixture(files),
        onlyRules: ["route-error-boundary-missing-use-client"],
      }).findings;
    const boundary = "export default function ErrorPage() { return <p>Something went wrong</p>; }\n";
    const client = `'use client';\n${boundary}`;

    const flagged = scan({
      "app/error.tsx": boundary,
      "app/global-error.jsx": boundary,
      "app/(shop)/cart/error.js": `'use server';\n${boundary}`,
      "app/late/error.tsx": `import x from './x';\n${client}`,
    });
    assert.deepEqual(flagged.map((f) => f.file).sort(), [
      "app/(shop)/cart/error.js",
      "app/error.tsx",
      "app/global-error.jsx",
      "app/late/error.tsx",
    ]);
    assert.ok(flagged.every((f) => f.severity === "error" && f.category === "boundary" && f.line === 1));

    const srcApp = scan({ "src/app/global-error.tsx": boundary, "src/app/page.tsx": boundary });
    assert.deepEqual(srcApp.map((f) => f.file), ["src/app/global-error.tsx"]);

    const clean = scan({
      "app/error.tsx": `// Shown when a page throws\n${client}`,
      "app/global-error.tsx": client,
      "app/docs/global-error.tsx": boundary,
      "app/not-found.tsx": boundary,
      "components/error.tsx": boundary,
      "lib/global-error.ts": "export const globalError = 1;\n",
    });
    assert.deepEqual(clean, []);
  });

  describe("inline suppressions", () => {
    // This line reports all three rules.
    const line = "<img src={process.env.NEXT_PUBLIC_API_SECRET} alt='' />";
    const rules = ["env-missing-from-example", "env-public-secret-name", "route-img-element"];

    function scanPage(...pageLines: string[]): string[] {
      const root = createFixture({
        ".env.example": "OTHER=\n",
        "app/page.tsx": pageLines.join("\n"),
      });
      return scanProject({ rootDir: root, onlyRules: rules })
        .findings.map((f) => `${f.line} ${f.ruleId}`)
        .sort();
    }

    it("reports every rule on a line without a suppression", () => {
      assert.deepEqual(scanPage(line), rules.map((id) => `1 ${id}`));
    });

    it("ignores one rule in the whole file and still reports the others", () => {
      const findings = scanPage(
        "// app-router-audit-ignore-file route-img-element",
        "export const a = <img src='/a.png' alt='' />;",
        line,
      );
      assert.deepEqual(findings, ["3 env-missing-from-example", "3 env-public-secret-name"]);
    });

    it("ignores every rule in the file without a rule ID or with *", () => {
      for (const comment of [
        "// app-router-audit-ignore-file",
        "// app-router-audit-ignore-file *",
        "/* app-router-audit-ignore-file * */",
      ]) {
        assert.deepEqual(scanPage(comment, line), [], comment);
      }
    });

    it("ignores every rule on the next line only with *", () => {
      assert.deepEqual(
        scanPage("// app-router-audit-ignore-next-line *", line, "<img src='/a.png' alt='' />;"),
        ["3 route-img-element"],
      );
    });

    it("ignores comma-separated rules on the next line and still reports the others", () => {
      const findings = scanPage(
        "// app-router-audit-ignore-next-line route-img-element, env-public-secret-name",
        line,
        "<img src='/a.png' alt='' />;",
      );
      assert.deepEqual(findings, ["2 env-missing-from-example", "3 route-img-element"]);
    });

    it("does not read the * of a block comment line as a wildcard", () => {
      const findings = scanPage(
        "/* app-router-audit-ignore-file route-img-element",
        " * because these images are external",
        " */",
        line,
      );
      assert.deepEqual(findings, rules.map((id) => `4 ${id}`));
    });
  });

  it("respects inline suppressions, ancestor boundaries, client packages, and barrel detection", () => {
    const root = createFixture({
      "app/layout.tsx": ROOT_LAYOUT,
      "app/error.tsx": "'use client';\nexport default function ErrorPage() { return <p>Err</p>; }\n",
      "app/loading.tsx": "export default function Loading() { return <p>Loading</p>; }\n",
      "app/nested/page.tsx": [
        "export default async function NestedPage() {",
        "  // app-router-audit-ignore-next-line route-img-element",
        "  return <img src='/ok.png' alt='ok' />;",
        "}",
      ].join("\n"),
      "components/MotionBox.tsx": [
        "'use client';",
        "import { motion } from 'framer-motion';",
        "export function MotionBox() { return <motion.div />; }",
      ].join("\n"),
      "components/StaticClient.tsx": [
        "'use client';",
        "export function StaticClient() { return <p>Hello</p>; }",
      ].join("\n"),
      "lib/index.ts": [
        "export * from './a';",
        "export * from './b';",
        "export * from './c';",
      ].join("\n"),
    });

    const result = scanProject({ rootDir: root });
    const ids = result.findings.map((f) => f.ruleId);

    assert.equal(ids.includes("route-img-element"), false);
    assert.equal(ids.includes("route-missing-error-boundary"), false);
    assert.equal(ids.includes("route-missing-loading-boundary"), false);
    assert.ok(ids.includes("barrel-wildcard-reexport"));

    const unnecessary = result.findings.filter((f) => f.ruleId === "client-unnecessary-directive");
    assert.equal(unnecessary.length, 1);
    assert.equal(unnecessary[0]?.file, "components/StaticClient.tsx");
    assert.equal(result.passed, true);
  });

  for (const ext of ["ts", "tsx", "js", "jsx", "mts", "cts", "mjs", "cjs"]) {
    it(`flags .${ext} index barrels with at least three wildcard re-exports`, () => {
      const wildcards = [
        "export * from './a';",
        "export * from './b';",
        "export * from './c';",
      ].join("\n");
      const rootDir = createFixture({
        [`lib/index.${ext}`]: wildcards,
        [`small/index.${ext}`]: "export * from './a';\nexport * from './b';",
        [`named/index.${ext}`]: "export { a } from './a';\nexport { b } from './b';\nexport { c } from './c';",
        [`lib/exports.${ext}`]: wildcards,
        [`lib/index.test.${ext}`]: wildcards,
      });

      const result = scanProject({ rootDir, onlyRules: ["barrel-wildcard-reexport"] });
      assert.deepEqual(result.findings.map((finding) => finding.file), [`lib/index.${ext}`]);
      assert.equal(result.findings[0]?.line, 1);
      assert.match(result.findings[0]?.message ?? "", /contains 3 wildcard re-exports/);
    });
  }

  it("flags a conflicting parameter once even when several pages use it", () => {
    const rootDir = createFixture({
      "app/users/[id]/page.tsx": "",
      "app/users/[userId]/edit/page.tsx": "",
      "app/users/[userId]/settings/page.tsx": "",
    });
    const result = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
    assert.equal(result.findings.length, 1);
    const finding = result.findings[0]!;
    assert.equal(finding.severity, "error");
    assert.equal(finding.category, "routing");
    assert.match(finding.message, /\[id\]/);
    assert.match(finding.message, /\[userId\]/);
  });

  it("checks nested parameters across groups and parallel slots in src/app", () => {
    const rootDir = createFixture({
      "src/app/(public)/teams/[team]/users/[id]/page.tsx": "",
      "src/app/(admin)/teams/[team]/@panel/users/[userId]/edit/page.tsx": "",
    });
    const result = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
    assert.equal(result.findings.length, 1);
    assert.match(result.findings[0]!.message, /\[userId\]/);
  });

  for (const [first, second] of [["[...slug]", "[...path]"], ["[[...slug]]", "[[...path]]"]]) {
    it(`flags conflicting ${first} and ${second} route handlers`, () => {
      const rootDir = createFixture({
        [`app/api/${first}/route.ts`]: "",
        [`app/api/${second}/route.ts`]: "",
      });
      const result = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
      assert.equal(result.findings.length, 1);
    });
  }

  it("allows consistent names, distinct prefixes and different parameter kinds", () => {
    const rootDir = createFixture({
      "app/(public)/users/[id]/page.tsx": "",
      "app/(admin)/users/[id]/edit/page.tsx": "",
      "app/users/[id]/posts/[postId]/page.tsx": "",
      "app/(admin)/teams/[team]/page.tsx": "",
      "app/users/[...rest]/page.tsx": "",
      "app/docs/[id]/page.tsx": "",
      "app/docs/[[...slug]]/page.tsx": "",
      "app/users/[unused]/layout.tsx": "",
      "app/users/[other]/_private/page.tsx": "",
    });
    const result = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
    assert.deepEqual(result.findings, []);
  });

  it("flags an app root without not-found, and stays quiet when one exists or there is no app dir", () => {
    const missing = createFixture({
      "app/layout.tsx":
        "export default function Layout({ children }: { children: React.ReactNode }) { return <html><body>{children}</body></html>; }\n",
      "app/page.tsx": "export default function Page() { return <div />; }\n",
    });
    const missingFindings = scanProject({ rootDir: missing }).findings.filter(
      (f) => f.ruleId === "route-missing-not-found",
    );
    assert.equal(missingFindings.length, 1);
    assert.equal(missingFindings[0]?.severity, "info");
    assert.equal(missingFindings[0]?.file, "app/layout.tsx");

    const withNotFound = createFixture({
      "src/app/page.tsx": "export default function Page() { return <div />; }\n",
      "src/app/not-found.tsx": "export default function NotFound() { return <p>404</p>; }\n",
    });
    assert.equal(
      scanProject({ rootDir: withNotFound }).findings.some(
        (f) => f.ruleId === "route-missing-not-found",
      ),
      false,
    );

    const noAppDir = createFixture({
      "pages/index.tsx": "export default function Page() { return <div />; }\n",
    });
    assert.equal(
      scanProject({ rootDir: noAppDir }).findings.some(
        (f) => f.ruleId === "route-missing-not-found",
      ),
      false,
    );
  });

  it("applies custom JSON config overrides", () => {
    const root = createFixture({
      "app/layout.tsx": ROOT_LAYOUT,
      "app-router-audit.config.json": JSON.stringify({
        rules: {
          "route-img-element": "error",
          "route-missing-error-boundary": "off",
        },
      }),
      "app/page.tsx": "export default function Page() { return <img src='/a.png' alt='a' />; }\n",
    });

    const result = scanProject({ rootDir: root });
    assert.equal(result.passed, false);
    assert.equal(result.summary.errors, 1);
    assert.equal(result.findings[0]?.ruleId, "route-img-element");
    assert.equal(result.findings[0]?.severity, "error");
    assert.equal(
      result.findings.some((f) => f.ruleId === "route-missing-error-boundary"),
      false,
    );
  });

  it("skips gitignored folders, custom Next.js build output dirs, minified files, and internal NEXT_PRIVATE_* env vars", () => {
    const root = createFixture({
      ".gitignore": "generated-out/\n",
      ".env.example": "APP_URL=\n",
      "generated-out/index.ts": "export const x = process.env.IGNORED_GEN_VAR;\n",
      "custom-build/BUILD_ID": "abc123",
      "custom-build/server/app/page.js": "export const y = process.env.CUSTOM_BUILD_VAR;\n",
      "custom-build/static/chunk.js": "",
      "public/vendor.min.js": "console.log(process.env.MINIFIED_VAR);\n",
      "app/page.tsx": [
        "export const a = process.env.NEXT_PRIVATE_DEBUG_MODE;",
        "export const b = process.env.APP_URL;",
        "export default function Page() { return <p>ok</p>; }",
      ].join("\n"),
    });

    const result = scanProject({ rootDir: root });
    assert.equal(result.summary.filesScanned, 1);
    assert.equal(
      result.findings.some((f) => f.ruleId === "env-missing-from-example"),
      false,
    );
  });
});

describe("route-global-error-missing-html-body", () => {
  const ruleId = "route-global-error-missing-html-body";

  for (const [file, markup, missingTags] of [
    ["app/global-error.tsx", "<body />", "<html>"],
    ["src/app/global-error.jsx", "<html lang='en'><main /></html>", "<body>"],
    ["app/global-error.tsx", "<><html-shell /><body-part /></>", "<html> and <body>"],
  ] as const) {
    it(`reports ${missingTags} in ${file} for ${markup}`, () => {
      const root = createFixture({
        [file]: `"use client";\n// <html><body />\nconst example = '<html><body>';\nexport default function GlobalError() { return ${markup}; }`,
      });
      const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
      assert.equal(findings.length, 1);
      assert.equal(findings[0]?.file, file);
      assert.equal(findings[0]?.message, `Global error boundary is missing ${missingTags}.`);
      assert.equal(findings[0]?.severity, "warn");
      assert.equal(findings[0]?.category, "resilience");
    });
  }

  it("accepts both root tags and ignores nested global-error files and regular boundaries", () => {
    const root = createFixture({
      "src/app/global-error.tsx":
        '"use client";\nexport default function GlobalError() { return <html lang="en"><body><main /></body></html>; }',
      "src/app/error.tsx": "export default function Error() { return <main />; }",
      "src/app/shop/global-error.tsx": "export default function OtherError() { return <main />; }",
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(findings, []);
  });
});

describe("route-api-missing-http-export", () => {
  const ruleId = "route-api-missing-http-export";

  it("flags route files without any HTTP method export", () => {
    const root = createFixture({
      "app/api/default/route.ts": "export default function handler() {\n  return new Response('ok');\n}\n",
      "app/api/helpers/route.ts": "export function buildResponse() {\n  return new Response('ok');\n}\n",
      "app/api/empty/route.js": "// nothing exported\n",
      "app/api/lowercase/route.ts": "export async function get() {\n  return new Response('ok');\n}\n",
      "app/api/type-only/route.ts": "type GET = () => Response;\nexport type { GET };\n",
      "app/api/type-alias/route.ts": "export type GET = () => Response;\n",
      "app/api/interface-only/route.ts": "export interface POST { ok: boolean }\n",
    });

    const result = scanProject({ rootDir: root });
    const files = result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.file).sort();
    assert.deepEqual(files, [
      "app/api/default/route.ts",
      "app/api/empty/route.js",
      "app/api/helpers/route.ts",
      "app/api/interface-only/route.ts",
      "app/api/lowercase/route.ts",
      "app/api/type-alias/route.ts",
      "app/api/type-only/route.ts",
    ]);
    const finding = result.findings.find((f) => f.ruleId === ruleId)!;
    assert.equal(finding.severity, "error");
    assert.equal(finding.category, "routing");
  });

  it("accepts declared, const, local list, and re-exported HTTP method handlers", () => {
    const root = createFixture({
      "app/api/fn/route.ts": "export async function GET() {\n  return new Response('ok');\n}\n",
      "app/api/const/route.ts": "export const POST = async () => new Response('ok');\n",
      "app/api/list/route.ts": "function handler() {\n  return new Response('ok');\n}\nexport { handler as DELETE };\n",
      "app/api/reexport/route.ts": "export { GET, POST } from './handlers';\n",
      "app/api/reexport/handlers.ts": "export function GET() {}\nexport function POST() {}\n",
      "app/api/wildcard/route.ts": "export * from './handlers';\n",
      "app/api/wildcard/handlers.ts": "export function PUT() {}\n",
      "app/api/comment/route.ts": "// export function GET() {}\nexport default function handler() {}\n",
      "app/not-a-route/page.tsx": "export default function Page() { return null; }\n",
    });

    const result = scanProject({ rootDir: root });
    const files = result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.file);
    assert.deepEqual(files, ["app/api/comment/route.ts"]);
  });
});




describe("client-async-component", () => {
  const ruleId = "client-async-component";

  it("flags async components exported from 'use client' modules", () => {
    const root = createFixture({
      "app/dashboard.tsx": "'use client';\nexport default async function Dashboard() {\n  return <div />;\n}\n",
      "app/profile.tsx": "'use client';\nexport async function ProfileCard() {\n  return <section />;\n}\n",
      "app/card.tsx": "'use client';\nexport const Card = async () => <div />;\n",
      "app/arrow.tsx": "'use client';\nexport default async () => <div />;\n",
    });

    const result = scanProject({ rootDir: root });
    const files = result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.file).sort();
    assert.deepEqual(files, ["app/arrow.tsx", "app/card.tsx", "app/dashboard.tsx", "app/profile.tsx"]);
    const finding = result.findings.find((f) => f.ruleId === ruleId)!;
    assert.equal(finding.severity, "error");
    assert.equal(finding.category, "boundary");
  });

  it("ignores server components, lowercase async helpers, and 'use server' modules", () => {
    const root = createFixture({
      "app/server-page.tsx": "export default async function Page() {\n  return <div />;\n}\n",
      "app/helpers.tsx": "'use client';\nexport async function fetchData() {\n  return [];\n}\nexport const loadItems = async () => [];\nexport function Button() {\n  return <button />;\n}\n",
      "app/actions.ts": "'use server';\nexport async function SaveForm() {\n  return true;\n}\n",
      "app/sync-default.tsx": "'use client';\nconst Widget = () => <div />;\nexport default Widget;\n",
      "app/comment.tsx": "'use client';\n// export default async () => <div />;\nexport default function Real() {\n  return <div />;\n}\n",
    });

    const result = scanProject({ rootDir: root });
    const files = result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.file);
    assert.deepEqual(files, []);
  });
});

describe("client-heavy-package-import", () => {
  const ruleId = "client-heavy-package-import";

  it("warns on root lodash/moment imports from client modules and their dependencies", () => {
    const root = createFixture({
      "app/a.tsx": "'use client';\nimport _ from 'lodash';\nexport const a = () => _;\n",
      "app/b.tsx": "'use client';\nimport moment from 'moment';\nexport const b = () => moment;\n",
      "app/c.tsx": "'use client';\nimport { fmt } from '../lib/dates';\nexport const c = () => fmt;\n",
      "lib/dates.ts": "import moment from 'moment';\nexport const fmt = moment;\n",
      "app/d.tsx": "'use client';\nconst load = () => import('lodash');\nexport const d = load;\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.deepEqual(findings.map((f) => f.file).sort(), ["app/a.tsx", "app/b.tsx", "app/c.tsx", "app/d.tsx"]);
    assert.equal(findings[0]?.severity, "warn");
    assert.equal(findings[0]?.category, "performance");
    const transitive = findings.find((f) => f.file === "app/c.tsx")!;
    assert.deepEqual(transitive.chain, ["app/c.tsx", "lib/dates.ts", "moment"]);
  });

  it("ignores subpath imports, type-only imports, and server-only modules", () => {
    const root = createFixture({
      "app/sub.tsx": "'use client';\nimport debounce from 'lodash/debounce';\nexport const sub = debounce;\n",
      "app/types.tsx": "'use client';\nimport type { Moment } from 'moment';\nimport { type LoDashStatic } from 'lodash';\nexport type T = Moment | LoDashStatic;\n",
      "app/server.ts": "import _ from 'lodash';\nimport moment from 'moment';\nexport const s = [_, moment];\n",
      "app/similar.tsx": "'use client';\nimport x from 'lodash-es';\nimport y from 'moment-timezone';\nexport const z = [x, y];\n",
    });

    const result = scanProject({ rootDir: root });
    const files = result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.file);
    assert.deepEqual(files, []);
  });
});

describe("route-metadata-conflict", () => {
  const ruleId = "route-metadata-conflict";

  it("reports both export pairs with the location of the generator", () => {
    const root = createFixture({
      "app/page.tsx": [
        "export const metadata = { title: 'Home' };",
        "export async function generateMetadata() { return { title: 'Dynamic' }; }",
        "export default function Page() { return null; }",
      ].join("\n"),
      "app/layout.tsx": [
        "export const viewport = { width: 'device-width' };",
        "export function generateViewport() { return { initialScale: 1 }; }",
        "export default function Layout() { return null; }",
      ].join("\n"),
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.equal(findings.length, 2);
    const pageFinding = findings.find((finding) => finding.file === "app/page.tsx");
    const layoutFinding = findings.find((finding) => finding.file === "app/layout.tsx");
    assert.match(pageFinding?.message ?? "", /metadata.*generateMetadata/);
    assert.match(layoutFinding?.message ?? "", /viewport.*generateViewport/);
    for (const finding of findings) {
      assert.equal(finding.line, 2);
      assert.equal(finding.severity, "error");
      assert.equal(finding.category, "routing");
    }
  });

  it("ignores type-only exports, default declarations, and pairs in separate files", () => {
    const root = createFixture({
      "app/page.tsx": [
        "export const metadata = {};",
        "export default function generateMetadata() { return null; }",
        "export function generateViewport() { return {}; }",
        "export type viewport = { width: number };",
      ].join("\n"),
      "app/layout.tsx": [
        "export function generateMetadata() { return {}; }",
        "export interface metadata { title: string }",
        "export const viewport = {};",
        "export default function Layout() { return null; }",
      ].join("\n"),
      "app/api/route.ts": "export const metadata = {};\nexport function generateMetadata() {}",
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(findings, []);
  });
});

describe("route-missing-metadata", () => {
  const ruleId = "route-missing-metadata";

  it("reports server pages without metadata in the page or ancestor layouts", () => {
    const root = createFixture({
      "app/layout.tsx": "export default function RootLayout({ children }: { children: unknown }) { return children; }\n",
      "app/pricing/page.tsx": "export default function Pricing() { return null; }\n",
      "app/client/page.tsx": "'use client';\nexport default function ClientPage() { return null; }\n",
      "src-unused.ts": "export const x = 1;\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.deepEqual(findings.map((f) => f.file), ["app/pricing/page.tsx"]);
    assert.equal(findings[0]?.severity, "info");
    assert.equal(findings[0]?.category, "config");
  });

  it("stays quiet when the page or an ancestor layout exports metadata or generateMetadata", () => {
    const root = createFixture({
      "app/layout.tsx": "export default function RootLayout({ children }: { children: unknown }) { return children; }\n",
      "app/own/page.tsx": "export const metadata = { title: 'Own' };\nexport default function Own() { return null; }\n",
      "app/gen/page.tsx": "export async function generateMetadata() { return { title: 'Gen' }; }\nexport default function Gen() { return null; }\n",
      "app/listed/page.tsx": "const metadata = { title: 'Listed' };\nexport { metadata };\nexport default function Listed() { return null; }\n",
      "app/blog/layout.tsx": "export const metadata = { title: 'Blog' };\nexport default function BlogLayout({ children }: { children: unknown }) { return children; }\n",
      "app/blog/post/page.tsx": "export default function Post() { return null; }\n",
      "app/typed/page.tsx": "export type metadata = { title: string };\nexport default function Typed() { return null; }\n",
    });

    const result = scanProject({ rootDir: root });
    const files = result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.file);
    assert.deepEqual(files, ["app/typed/page.tsx"]);
  });

  it("does not treat a layout in a child segment or metadata on a non-layout file as inherited", () => {
    const root = createFixture({
      "app/shop/page.tsx": "export default function Shop() { return null; }\n",
      "app/shop/item/layout.tsx": "export const metadata = { title: 'Item' };\nexport default function ItemLayout({ children }: { children: unknown }) { return children; }\n",
      "app/shop/item/page.tsx": "export default function Item() { return null; }\n",
    });

    const result = scanProject({ rootDir: root });
    const files = result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.file).sort();
    assert.deepEqual(files, ["app/shop/page.tsx"]);
  });
});

describe("client-route-segment-config", () => {
  const ruleId = "client-route-segment-config";

  it("flags route segment config exports in 'use client' page, layout, and route files", () => {
    const root = createFixture({
      "app/page.tsx": "'use client';\nexport const dynamic = 'force-dynamic';\nexport const revalidate = 60;\nexport default function Page() { return null; }\n",
      "app/layout.tsx": "'use client';\nexport const runtime = 'edge';\nexport default function Layout({ children }: { children: unknown }) { return children; }\n",
      "app/api/route.ts": "'use client';\nexport const maxDuration = 30;\nexport async function GET() { return new Response('ok'); }\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.equal(findings.length, 4);
    assert.deepEqual(
      findings.map((f) => f.file).sort(),
      ["app/api/route.ts", "app/layout.tsx", "app/page.tsx", "app/page.tsx"],
    );
    assert.equal(findings[0]?.severity, "error");
    assert.equal(findings[0]?.category, "boundary");
  });

  it("allows Server Component config exports and type/interface exports", () => {
    const root = createFixture({
      "app/server/page.tsx": "export const dynamic = 'force-dynamic';\nexport const fetchCache = 'force-no-store';\nexport default function Page() { return null; }\n",
      "app/typed/page.tsx": "'use client';\nexport type dynamic = string;\nexport interface runtime { name: string }\nexport default function Page() { return null; }\n",
      "app/helper.ts": "'use client';\nexport const preferredRegion = 'iad1';\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.deepEqual(findings, []);
  });
});

describe("route-missing-root-layout", () => {
  const ruleId = "route-missing-root-layout";
  const page = "export default function Page() { return null; }";

  it("reports an uncovered page even when another branch has its own layout", () => {
    const root = createFixture({
      "app/(covered)/layout.tsx": ROOT_LAYOUT,
      "app/(covered)/covered/page.tsx": page,
      "app/uncovered/page.tsx": page,
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.file, "app/uncovered/page.tsx");
    assert.equal(findings[0]?.severity, "error");
    assert.equal(findings[0]?.category, "routing");
  });

  it("accepts a top-level layout in src/app", () => {
    const root = createFixture({
      "src/app/page.tsx": page,
      "src/app/layout.tsx": ROOT_LAYOUT,
      "src/app/help/page.tsx": page,
    });
    assert.deepEqual(scanProject({ rootDir: root, onlyRules: [ruleId] }).findings, []);
  });

  it("accepts separate root layouts below the app directory", () => {
    const root = createFixture({
      "app/(marketing)/layout.tsx": ROOT_LAYOUT,
      "app/(marketing)/page.tsx": page,
      "app/[lang]/layout.tsx": ROOT_LAYOUT,
      "app/[lang]/docs/page.tsx": page,
    });
    assert.deepEqual(scanProject({ rootDir: root, onlyRules: [ruleId] }).findings, []);
  });

  it("ignores route handlers without pages and projects without an app directory", () => {
    const api = createFixture({ "app/api/route.ts": "export function GET() { return new Response(); }" });
    const pages = createFixture({ "pages/index.tsx": page });
    for (const root of [api, pages]) {
      assert.deepEqual(scanProject({ rootDir: root, onlyRules: [ruleId] }).findings, []);
    }
  });
});

describe("route-lowercase-http-method", () => {
  const ruleId = "route-lowercase-http-method";

  it("suggests uppercase names for lower- and mixed-case route handlers", () => {
    const file = "app/api/items/route.ts";
    const root = createFixture({
      [file]: [
        "export async function get() { return new Response(); }",
        "export const pOsT = () => new Response();",
        "const handler = () => new Response();",
        "export { handler as Head };",
      ].join("\n"),
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });

    assert.deepEqual(findings.map((finding) => [finding.file, finding.line]), [
      [file, 1],
      [file, 2],
      [file, 4],
    ]);
    assert.ok(findings.every((finding) =>
      finding.ruleId === ruleId && finding.severity === "warn" && finding.category === "routing",
    ));
    assert.match(findings[0]!.hint, /\bGET\b/);
    assert.match(findings[1]!.hint, /\bPOST\b/);
    assert.match(findings[2]!.hint, /\bHEAD\b/);
  });

  it("ignores uppercase methods, type-only exports, default exports, and non-route files", () => {
    const root = createFixture({
      "app/api/items/route.ts": [
        "export function GET() { return new Response(); }",
        "export interface post { ok: boolean }",
        "export type put = () => Response;",
        "export default function head() { return new Response(); }",
        "export const helper = () => new Response();",
      ].join("\n"),
      "app/page.tsx": "export function get() { return null; }\n",
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(findings, []);
  });
});

describe("route-metadata-in-route-handler", () => {
  const ruleId = "route-metadata-in-route-handler";

  it("flags metadata, generateMetadata, and viewport exports in route.* files", () => {
    const root = createFixture({
      "app/api/a/route.ts": "export const metadata = { title: 'API' };\nexport async function GET() { return new Response('ok'); }\n",
      "app/api/b/route.ts": "export async function generateMetadata() { return { title: 'B' }; }\nexport const viewport = { width: 'device-width' };\nexport async function GET() { return new Response('ok'); }\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.equal(findings.length, 3);
    assert.deepEqual(
      findings.map((f) => f.file).sort(),
      ["app/api/a/route.ts", "app/api/b/route.ts", "app/api/b/route.ts"],
    );
    assert.equal(findings[0]?.severity, "warn");
    assert.equal(findings[0]?.category, "routing");
  });

  it("ignores page.tsx files and type/interface exports in route.* files", () => {
    const root = createFixture({
      "app/page.tsx": "export const metadata = { title: 'Home' };\nexport const viewport = { width: 'device-width' };\nexport default function Page() { return null; }\n",
      "app/api/typed/route.ts": "export type metadata = { title: string };\nexport interface viewport { width: string }\nexport async function GET() { return new Response('ok'); }\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.deepEqual(findings, []);
  });
});

describe("env-server-in-client-module", () => {
  const ruleId = "env-server-in-client-module";
  const scan = (files: Record<string, string>) =>
    scanProject({ rootDir: createFixture(files), onlyRules: [ruleId] }).findings;

  it("flags a server variable read in a 'use client' module once per line", () => {
    const findings = scan({
      "components/pay.tsx":
        "'use client';\nexport const key = process.env.STRIPE_SECRET_KEY || process.env['STRIPE_SECRET_KEY'];\nexport const again = process.env.STRIPE_SECRET_KEY;\n",
    });
    assert.deepEqual(findings.map((f) => [f.file, f.line]), [["components/pay.tsx", 2], ["components/pay.tsx", 3]]);
    assert.equal(findings[0]?.severity, "warn");
    assert.equal(findings[0]?.category, "security");
    assert.equal(findings[0]?.chain, undefined);
  });

  it("flags transitive reads where they happen, with the import chain", () => {
    const findings = scan({
      "app/page.tsx": "'use client';\nimport { load } from '../lib/load';\nexport default function Page() { return load(); }\n",
      "lib/load.ts": "import { url } from './db';\nexport const load = () => url;\n",
      "lib/db.ts": "\nexport const url = process.env.DATABASE_URL;\n",
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.file, "lib/db.ts");
    assert.equal(findings[0]?.line, 2);
    assert.deepEqual(findings[0]?.chain, ["app/page.tsx", "lib/load.ts", "lib/db.ts"]);
  });

  it("allows public, ignored, and framework variables, and reads the client never loads", () => {
    const findings = scan({
      "app-router-audit.config.json": JSON.stringify({ ignoreEnvNames: ["BUILD_ID"] }),
      "app/page.tsx": "import { Form } from './form';\nexport default function Page() { return process.env.DATABASE_URL; }\n",
      "app/form.tsx":
        "'use client';\nimport { save } from './actions';\nimport type { Row } from '../lib/db';\n// process.env.IN_COMMENT\nexport const Form = () => [process.env.NEXT_PUBLIC_URL, process.env.NODE_ENV, process.env.BUILD_ID, process.env.__NEXT_ROUTER_BASEPATH];\n",
      "app/actions.ts": "'use server';\nimport { url } from '../lib/db';\nexport async function save() { return url ?? process.env.API_KEY; }\n",
      "lib/db.ts": "export interface Row { id: string }\nexport const url = process.env.DATABASE_URL;\n",
    });
    assert.deepEqual(findings, []);
  });
});

describe("route-font-google-link", () => {
  const ruleId = "route-font-google-link";

  for (const appDir of ["app", "src/app"]) {
    it(`reports Google Fonts links at the opening tag under ${appDir}`, () => {
      const file = `${appDir}/blog/head.tsx`;
      const root = createFixture({
        [file]: [
          "export const Head = () => <>",
          '  <link rel="stylesheet" hrefLang="en"',
          '    href="https://fonts.googleapis.com/css2?family=Inter" />',
          "  <link media={wide > 0 ? 'print' : 'all'} href={'//fonts.googleapis.com/css'} />",
          "</>;",
        ].join("\n"),
      });
      const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
      assert.deepEqual(findings.map((f) => [f.file, f.line, f.column, f.severity, f.category]), [
        [file, 2, 3, "info", "performance"],
        [file, 4, 3, "info", "performance"],
      ]);
      assert.match(findings[0]?.hint ?? "", /next\/font\/google/);
    });
  }

  it("ignores comments, strings, other hosts and unrelated elements or attributes", () => {
    const tag = '<link href="https://fonts.googleapis.com/css" />';
    const root = createFixture({
      "pages/index.jsx": tag,
      "app/head.jsx": [
        `// ${tag}`,
        `const example = '${tag}';`,
        "export const Head = () => <>",
        `  {/* ${tag} */}`,
        '  <Link href="https://fonts.googleapis.com/css" />',
        '  <link title=" href=\'https://fonts.googleapis.com/css\'" href="/local.css" />',
        '  <link data-href="https://fonts.googleapis.com/css" />',
        '  <link href="https://fonts.googleapis.com.example.org/css" />',
        '  <link href="/redirect?to=https://fonts.googleapis.com/css" />',
        '  <link rel="icon" /><a href="https://fonts.googleapis.com/css">Docs</a>',
        "</>;",
      ].join("\n"),
    });
    assert.deepEqual(scanProject({ rootDir: root, onlyRules: [ruleId] }).findings, []);
  });
});

describe("route-next-document-import", () => {
  const ruleId = "route-next-document-import";

  for (const appDir of ["app", "src/app"]) {
    it(`reports runtime next/document imports under ${appDir}`, () => {
      const file = `${appDir}/blog/components/header.tsx`;
      const root = createFixture({
        [file]: "// Header\nimport { type DocumentProps, Head } from 'next/document';",
      });
      const result = scanProject({ rootDir: root, onlyRules: [ruleId] });
      assert.deepEqual(result.findings.map((f) => [f.file, f.line, f.column, f.severity, f.category]), [
        [file, 2, 1, "error", "routing"],
      ]);
      assert.match(result.findings[0]!.hint, /<html>.*<body>.*layout\.tsx/);
    });
  }

  it("checks dynamic imports and require calls at their source locations", () => {
    const root = createFixture({
      "app/page.tsx": "const load = () => import('next/document');\nconst doc = require('next/document');",
    });
    const result = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(result.findings.map((f) => [f.line, f.column]), [[1, 20], [2, 13]]);
  });

  it("ignores type-only imports, other packages, and files outside the app directory", () => {
    const root = createFixture({
      "app/layout.tsx": "import type { DocumentProps } from 'next/document';",
      "app/types.ts": "import { type DocumentContext } from 'next/document';",
      "app/page.tsx": "import Head from 'next/head';",
      "pages/_document.tsx": "import { Html, Head } from 'next/document';",
      "app-old/header.tsx": "import { Head } from 'next/document';",
    });
    assert.deepEqual(scanProject({ rootDir: root, onlyRules: [ruleId] }).findings, []);
  });
});

describe("route-next-router-import", () => {
  const ruleId = "route-next-router-import";

  for (const appDir of ["app", "src/app"]) {
    it(`reports next/router even in client components under ${appDir}`, () => {
      const file = `${appDir}/(shop)/components/nav.tsx`;
      const root = createFixture({
        [file]: "'use client';\nimport { type NextRouter, useRouter } from 'next/router';",
      });
      const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
      assert.deepEqual(findings.map((f) => [f.file, f.line, f.column, f.severity, f.category]), [
        [file, 2, 1, "error", "routing"],
      ]);
      assert.match(findings[0]!.hint, /useRouter.*usePathname.*useSearchParams.*next\/navigation/);
    });
  }

  it("reports runtime re-exports, dynamic imports, and require calls", () => {
    const root = createFixture({
      "app/router.ts": [
        "export { default as router } from 'next/router';",
        "const load = () => import('next/router');",
        "const router = require('next/router');",
      ].join("\n"),
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(findings.map((f) => f.line), [1, 2, 3]);
  });

  it("distinguishes a real import from an example on the same line", () => {
    const root = createFixture({
      "app/help.ts": "const example = \"require('next/router')\"; import('next/router');",
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(findings.map((f) => f.column), [43]);
  });

  it("ignores type-only imports, supported modules, and files outside the App Router", () => {
    const root = createFixture({
      "src/app/types.ts": "import type { NextRouter } from 'next/router';",
      "src/app/more.ts": "import { type NextRouter } from 'next/router';",
      "src/app/nav.ts": "import { useRouter } from 'next/navigation';",
      "src/app/shared.ts": "import { useRouter } from 'next/compat/router';",
      "src/pages/index.tsx": "import Router from 'next/router';",
      "src/app-old/nav.ts": "import Router from 'next/router';",
    });
    assert.deepEqual(scanProject({ rootDir: root, onlyRules: [ruleId] }).findings, []);
  });
});

describe("route-use-server-file-directive", () => {
  const ruleId = "route-use-server-file-directive";

  it("flags the directive in pages, layouts, and route handlers", () => {
    const root = createFixture({
      "src/app/(shop)/layout.tsx": "// Layout\n'use server';\nexport default function Layout() { return null; }",
      "src/app/(shop)/page.tsx": "\"use server\";\nexport default function Page() { return null; }",
      "src/app/api/route.ts": "  'use server';\nexport async function GET() { return new Response(); }",
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    const locations = findings.map(({ file, line, column }) => ({ file, line, column }));
    assert.deepEqual(locations.sort((a, b) => a.file.localeCompare(b.file)), [
      { file: "src/app/(shop)/layout.tsx", line: 2, column: 1 },
      { file: "src/app/(shop)/page.tsx", line: 1, column: 1 },
      { file: "src/app/api/route.ts", line: 1, column: 3 },
    ]);
    assert.ok(findings.every((f) => f.ruleId === ruleId && f.severity === "error" && f.category === "boundary"));
  });

  it("allows inline actions, dedicated action modules, and other app files", () => {
    const root = createFixture({
      "app/page.tsx": [
        "export default function Page() {",
        "  async function save() {",
        "    'use server';",
        "  }",
        "  return null;",
        "}",
      ].join("\n"),
      "app/layout.tsx": "'use client';\nexport default function Layout() { return null; }",
      "app/api/route.ts": "export async function GET() { return new Response(); }",
      "app/actions.ts": "'use server';\nexport async function save() {}",
      "lib/actions.ts": "'use server';\nexport async function save() {}",
      "app/example.tsx": "const guide = \"'use server'\";",
    });
    assert.deepEqual(scanProject({ rootDir: root, onlyRules: [ruleId] }).findings, []);
  });
});

describe("client-metadata-export", () => {
  it("flags viewport, generateViewport, and listed metadata exports in client components", () => {
    const root = createFixture({
      "app/viewport/page.tsx": "'use client';\nexport const viewport = { width: 'device-width' };\nexport default function Page() { return null; }\n",
      "app/generate-viewport/page.tsx": "'use client';\nexport function generateViewport() { return { width: 'device-width' }; }\nexport default function Page() { return null; }\n",
      "app/listed/page.tsx": "'use client';\nconst metadata = { title: 'Listed' };\nexport { metadata };\nexport default function Page() { return null; }\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["client-metadata-export"] });
    assert.deepEqual(
      result.findings.map((finding) => finding.file).sort(),
      ["app/generate-viewport/page.tsx", "app/listed/page.tsx", "app/viewport/page.tsx"],
    );
    assert.ok(result.findings.every((finding) => finding.severity === "error"));
    assert.ok(result.findings.every((finding) => finding.category === "boundary"));
  });

  it("ignores type-only exports and server components", () => {
    const root = createFixture({
      "app/typed/page.tsx": "'use client';\nexport type metadata = { title: string };\nexport interface viewport { width: string }\ntype generateMetadata = () => { title: string };\nexport type { generateMetadata };\nexport default function Page() { return null; }\n",
      "app/server/page.tsx": "export const metadata = { title: 'Server' };\nexport const viewport = { width: 'device-width' };\nexport function generateViewport() { return {}; }\nexport default function Page() { return null; }\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["client-metadata-export"] });
    assert.deepEqual(result.findings, []);
  });
});

describe("route-meta-tags", () => {
  it("flags manual charset and viewport meta tags and ignores comments and strings", () => {
    const root = createFixture({
      "app/layout.tsx": "export default function RootLayout({ children }: { children: React.ReactNode }) { return (<html><head><meta charSet='utf-8' /><meta name='viewport' content='width=device-width' /></head><body>{children}</body></html>); }\n",
      "app/ignored/page.tsx": "// <meta charSet='utf-8' />\nconst label = \"<meta name='viewport' />\";\nexport default function Page() { return null; }\nvoid label;\n",
    });
    const charset = scanProject({ rootDir: root, onlyRules: ["route-meta-charset-tag"] });
    assert.deepEqual(charset.findings.map((finding) => [finding.file, finding.severity, finding.category]), [["app/layout.tsx", "info", "config"]]);
    const viewport = scanProject({ rootDir: root, onlyRules: ["route-meta-viewport-tag"] });
    assert.deepEqual(viewport.findings.map((finding) => [finding.file, finding.severity, finding.category]), [["app/layout.tsx", "warn", "config"]]);
  });
});

describe("route-missing-default-export", () => {
  const ruleId = "route-missing-default-export";

  it("reports page and layout files missing a runtime default export", () => {
    const root = createFixture({
      "app/layout.tsx": "export function Layout({ children }: { children: unknown }) { return children; }\n",
      "app/page.tsx": "export function Page() { return null; }\n",
      "app/type-only/page.tsx": "type Page = () => null;\nexport type { Page as default };\n",
      "app/api/route.ts": "export async function GET() { return new Response('ok'); }\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.deepEqual(
      findings.map((f) => f.file).sort(),
      ["app/layout.tsx", "app/page.tsx", "app/type-only/page.tsx"],
    );
    assert.equal(findings[0]?.severity, "error");
    assert.equal(findings[0]?.category, "routing");
  });

  it("accepts default function/class/expression exports and runtime re-exports as default", () => {
    const root = createFixture({
      "app/layout.tsx": "export default function RootLayout({ children }: { children: unknown }) { return children; }\n",
      "app/fn/page.tsx": "export default function FnPage() { return null; }\n",
      "app/cls/page.tsx": "export default class ClsPage {}\n",
      "app/expr/page.tsx": "const Expr = () => null;\nexport default Expr;\n",
      "app/aliased/page.tsx": "const Aliased = () => null;\nexport { Aliased as default };\n",
    });

    const result = scanProject({ rootDir: root });
    const findings = result.findings.filter((f) => f.ruleId === ruleId);
    assert.deepEqual(findings, []);
  });

  it("reports loading, error, and not-found files missing a runtime default export", () => {
    const root = createFixture({
      "app/loading.tsx": "export function Loading() { return null; }\n",
      "app/error.tsx": "'use client';\n// export default function Hidden() {}\nexport function ErrorPage() { return null; }\n",
      "app/not-found.tsx": "type NotFound = () => null;\nexport type { NotFound as default };\n",
    });

    const result = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(
      result.findings.map((f) => f.message).sort(),
      [
        "App Router error file 'app/error.tsx' is missing a runtime default export.",
        "App Router loading file 'app/loading.tsx' is missing a runtime default export.",
        "App Router not-found file 'app/not-found.tsx' is missing a runtime default export.",
      ],
    );
  });

  it("accepts every default export form in loading, error, and not-found files", () => {
    const root = createFixture({
      "app/loading.tsx": "export default function Loading() { return null; }\n",
      "app/error.tsx": "'use client';\nexport default function () { return null; }\n",
      "app/not-found.tsx": "const NotFound = () => null;\nexport default NotFound;\n",
      "app/shop/loading.tsx": "export { default } from '../loading';\n",
      "app/shop/error.tsx": "'use client';\nclass ShopError {}\nexport { ShopError as default };\n",
      "app/shop/not-found.tsx": "export { NotFound as default } from '../../components/not-found';\n",
      "components/loading.tsx": "export function Loading() { return null; }\n",
    });

    const result = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(result.findings, []);
  });
});

describe("client-hooks-missing-use-client", () => {
  const ruleId = "client-hooks-missing-use-client";
  const scan = (files: Record<string, string>) =>
    scanProject({ rootDir: createFixture(files), onlyRules: [ruleId] }).findings;

  it("flags client-only hooks in server entry files and the modules they import", () => {
    const findings = scan({
      "app/page.tsx":
        "import React, {\n  Suspense,\n  useState as useLocalState,\n  useEffect,\n} from 'react';\nimport { Nav } from '../components/nav';\nexport default function Page() { return Nav(useLocalState(0)); }\n",
      "components/nav.tsx":
        "// Navigation\nimport { redirect, usePathname } from \"next/navigation\";\nimport { useFormStatus } from 'react-dom';\nexport function Nav() { return usePathname(); }\n",
    });
    assert.deepEqual(
      findings.map((f) => [f.file, f.line, f.message.match(/`\w+`/g)]),
      [
        ["app/page.tsx", 1, ["`useState`", "`useEffect`"]],
        ["components/nav.tsx", 2, ["`usePathname`"]],
        ["components/nav.tsx", 3, ["`useFormStatus`"]],
      ],
    );
    assert.equal(findings[0]?.severity, "error");
    assert.equal(findings[0]?.category, "boundary");
  });

  it("allows files with a directive, and hook files that only client modules import", () => {
    const findings = scan({
      "app/page.tsx": "import { Counter } from './counter';\nimport { save } from './actions';\nexport default function Page() { return Counter(save); }\n",
      "app/counter.tsx": "'use client';\nimport { useRef } from 'react';\nimport { useCount } from '../hooks/use-count';\nexport const Counter = () => useCount(useRef(0));\n",
      "app/actions.ts": "'use server';\nimport { useState } from 'react';\nexport async function save() {}\n",
      "hooks/use-count.ts": "import { useState } from 'react';\nexport const useCount = () => useState(0);\n",
      "pages/legacy.tsx": "import { useState } from 'react';\nexport default function Legacy() { return useState(0); }\n",
    });
    assert.deepEqual(findings, []);
  });

  it("ignores types, server-safe names, other packages, comments, and strings", () => {
    const findings = scan({
      "app/page.tsx": [
        "import type { useState } from 'react';",
        "import { type useEffect, cache, useId, useMemo } from 'react';",
        "import { notFound } from 'next/navigation';",
        "import { useRouter } from '../lib/router';",
        "import { useSearchParams } from 'some-router';",
        "// import { useRef } from 'react';",
        "/*",
        "import { useRef } from 'react';",
        "*/",
        "const snippet = `",
        "import { useRef } from 'react';",
        "`;",
        "export default function Page() { return snippet; }",
        "",
      ].join("\n"),
      "lib/router.ts": "export function useRouter() { return null; }\n",
    });
    assert.deepEqual(findings, []);
  });
});

describe("route-default-export-in-route-handler", () => {
  const ruleId = "route-default-export-in-route-handler";

  it("flags runtime default exports even when a named method is present", () => {
    const root = createFixture({
      "app/api/alias/route.ts": "const handler = () => new Response();\nexport { handler as default };",
      "app/api/anonymous/route.js": "export default function () { return new Response(); }",
      "app/api/named/route.ts": [
        "export function GET() { return new Response(); }",
        "  export default function handler() { return new Response(); }",
      ].join("\n"),
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(findings.map((finding) => [finding.file, finding.line, finding.column]), [
      ["app/api/alias/route.ts", 2, 1],
      ["app/api/anonymous/route.js", 1, 1],
      ["app/api/named/route.ts", 2, 3],
    ]);
    assert.ok(findings.every((finding) =>
      finding.ruleId === ruleId && finding.severity === "warn" && finding.category === "routing",
    ));
    assert.match(findings[0]!.hint, /\bGET\b/);
  });

  it("ignores type-only exports, quoted examples, comments, and non-route files", () => {
    const root = createFixture({
      "app/api/interface/route.ts": "export default interface Example {}",
      "app/api/type/route.ts": "export  default  type Example = string;",
      "app/api/type-alias/route.ts": "type Example = string;\nexport type { Example as default };",
      "app/api/valid/route.ts": [
        "const example = `",
        "export default () => null;",
        "`;",
        "// export default function hidden() {}",
        "export const GET = () => new Response(example);",
      ].join("\n"),
      "app/page.tsx": "export default function Page() { return null; }",
      "app/layout.tsx": "export default function Layout() { return null; }",
      "app/api/valid/helper.ts": "export default function helper() {}",
    });
    const { findings } = scanProject({ rootDir: root, onlyRules: [ruleId] });
    assert.deepEqual(findings, []);
  });
});

describe("env-public-secret-name edge cases", () => {
  it("flags secret-like NEXT_PUBLIC names and ignores safe public names, comments, and strings", () => {
    const root = createFixture({
      "src/lib/env.ts": "export const a = process.env.NEXT_PUBLIC_API_SECRET;\nexport const b = process.env.NEXT_PUBLIC_PRIVATE_KEY;\nexport const c = process.env.NEXT_PUBLIC_DATABASE_URL;\nexport const d = process.env.NEXT_PUBLIC_ACCESS_TOKEN;\nexport const e = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;\nexport const f = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;\nexport const g = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;\nexport const h = process.env.NEXT_PUBLIC_APP_URL;\nexport const i = process.env.API_SECRET;\n// process.env.NEXT_PUBLIC_COMMENT_SECRET\nexport const s = 'process.env.NEXT_PUBLIC_STRING_SECRET';\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["env-public-secret-name"] });
    assert.equal(result.findings.length, 4);
    assert.ok(result.findings.every((f) => f.severity === "error"));
  });
});

describe("barrel-wildcard-reexport edge cases", () => {
  it("flags export * in index files and ignores type, named, namespace, and non-barrel re-exports", () => {
    const root = createFixture({
      "src/components/index.ts": "export * from './button';\nexport * from './card';\nexport * from './input';\nexport type * from './types';\nexport { Button } from './button';\nexport * as icons from './icons';\n",
      "src/components/button.tsx": "export * from './button-base';\nexport function Button() { return null; }\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["barrel-wildcard-reexport"] });
    assert.equal(result.findings.length, 1);
    assert.ok(result.findings.every((f) => f.file === "src/components/index.ts"));
  });
});

describe("client-server-only-import edge cases", () => {
  it("flags server-only imports in client components and ignores type-only and server components", () => {
    const root = createFixture({
      "src/components/client.tsx": "'use client';\nimport fs from 'node:fs';\nimport 'server-only';\nexport function Client() { return null; }\n",
      "src/components/typed.tsx": "'use client';\nimport type { Stats } from 'node:fs';\nexport function Typed(props: { stats?: Stats }) { return null; }\n",
      "src/components/server.tsx": "import fs from 'node:fs';\nexport function Server() { return null; }\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["client-server-only-import"] });
    assert.equal(result.findings.length, 2);
    assert.ok(result.findings.every((f) => f.file === "src/components/client.tsx"));
});
});
describe("route-script-tag-in-app", () => {
  it("flags raw script src and skips JSON-LD, comments, strings, and next/script", () => {
    const root = createFixture({
      "src/app/layout.tsx": "export default function L(){ return <script src='https://example.com/a.js' />; }\n",
      "src/app/page.tsx": "import Script from 'next/script';\n// <script src='https://example.com/b.js' />\nconst s = \"<script src='https://example.com/c.js' />\";\nexport default function P(){ return <><Script src='https://example.com/d.js' /><script type='application/ld+json' src='/ld.json' /></>; }\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["route-script-tag-in-app"] });
    assert.equal(result.findings.length, 1);
    assert.equal(result.findings[0]?.severity, "info");
  });
});

describe("route-internal-anchor-tag", () => {
  it("flags internal anchors and skips external, hash, mailto, blank, and download", () => {
    const root = createFixture({
      "src/app/page.tsx": "import Link from 'next/link';\n// <a href='/comment'>x</a>\nexport default function P(){ return <nav><a href='/about'>A</a><a href={'/team'}>T</a><a href='https://example.com'>E</a><a href='//example.com'>P</a><a href='#top'>H</a><a href='mailto:a@example.com'>M</a><a href='/new' target='_blank'>N</a><a href='/file.pdf' download>D</a><Link href='/ok'>OK</Link></nav>; }\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["route-internal-anchor-tag"] });
    assert.equal(result.findings.length, 2);
  });
});

describe("route-next-head-import", () => {
  it("flags runtime next/head in app and ignores type-only and pages", () => {
    const root = createFixture({
      "src/app/page.tsx": "import Head from 'next/head';\nexport default function P(){ return <Head><title>x</title></Head>; }\n",
      "src/app/layout.tsx": "import type Head from 'next/head';\nexport default function L(){ return null; }\n",
      "src/pages/index.tsx": "import Head from 'next/head';\nexport default function P(){ return <Head />; }\n",
    });
    const result = scanProject({ rootDir: root, onlyRules: ["route-next-head-import"] });
    assert.equal(result.findings.length, 1);
    assert.equal(result.findings[0]?.severity, "warn");
    assert.equal(result.findings[0]?.file, "src/app/page.tsx");
  });
});

describe("route-duplicate-dynamic-param", () => {
  it("reports a parameter reused at different depths in one route", () => {
    const file = "app/[id]/sub/[id]/page.tsx";
    const rootDir = createFixture({ [file]: "" });
    const { findings } = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.file, file);
    assert.match(findings[0]?.message ?? "", /\bid\b/);
  });

  it("reports a repeated name only once across pages below the same segment", () => {
    const rootDir = createFixture({
      "app/[id]/(public)/sub/[id]/page.tsx": "",
      "app/[id]/(public)/sub/[id]/edit/page.tsx": "",
    });
    const { findings } = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
    assert.equal(findings.length, 1);
  });

  it("checks catch-all names against parent parameters", () => {
    const rootDir = createFixture({ "src/app/[id]/files/[...id]/route.ts": "" });
    const { findings } = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.file, "src/app/[id]/files/[...id]/route.ts");
  });

  it("allows distinct parameter names within a route", () => {
    const rootDir = createFixture({ "app/[teamId]/users/[userId]/page.tsx": "" });
    const { findings } = scanProject({ rootDir, onlyRules: ["route-duplicate-dynamic-param"] });
    assert.deepEqual(findings, []);
  });
});

describe("route-missing-loading-boundary", () => {
  const page = "export default async function Page() { return <p>Reports</p>; }\n";
  const loading = "export default function Loading() { return <p>Loading</p>; }\n";
  const onlyRules = ["route-missing-loading-boundary"];

  it("flags an async page even when a different segment has a loading boundary", () => {
    const rootDir = createFixture({
      "app/reports/page.tsx": page,
      "app/settings/loading.tsx": loading,
    });
    const result = scanProject({ rootDir, onlyRules });
    assert.deepEqual(result.findings.map((finding) => finding.file), ["app/reports/page.tsx"]);
    assert.equal(result.findings[0]?.severity, "info");
  });

  it("accepts a loading boundary next to the async page", () => {
    const rootDir = createFixture({
      "app/reports/page.tsx": page,
      "app/reports/loading.tsx": loading,
    });
    assert.deepEqual(scanProject({ rootDir, onlyRules }).findings, []);
  });
});

describe("lexer cross-statement import regressions", () => {
  it("reports and respects static imports after side-effect CSS imports", () => {
    const root = createFixture({
      "app/a/client.tsx": [
        "'use client';",
        "import './styles.css';",
        "import fs from 'node:fs';",
        "export default function A() { return <div onClick={() => {}} />; }",
      ].join("\n"),
      "app/b/db.ts": "import 'server-only';\nexport const q = () => 1;\n",
      "app/b/client.tsx": [
        "'use client';",
        "import './styles.css';",
        "import { q } from './db';",
        "export default function B() { return <div onClick={q} />; }",
      ].join("\n"),
      "app/d/client.tsx": [
        "'use client';",
        "import './styles.css';",
        "import moment from 'moment';",
        "export default function D() { return <div onClick={() => moment()} />; }",
      ].join("\n"),
      "app/e/client.tsx": [
        "'use client';",
        "import './styles.css';",
        "import { motion } from 'framer-motion';",
        "export default function E() { return <motion.div />; }",
      ].join("\n"),
      "app/f/page.tsx": "import './styles.css';\nimport { useRouter } from 'next/router';\nexport default function F() { return null; }\n",
      "app/g/page.tsx": "import './styles.css';\nimport { Html } from 'next/document';\nexport default function G() { return null; }\n",
    });

    const result = scanProject({
      rootDir: root,
      onlyRules: [
        "client-server-only-import",
        "client-heavy-package-import",
        "client-unnecessary-directive",
        "route-next-router-import",
        "route-next-document-import",
      ],
    });

    assert.deepEqual(
      result.findings
        .map((f) => [f.ruleId, f.file, f.line])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1])) || String(a[0]).localeCompare(String(b[0]))),
      [
        ["client-server-only-import", "app/a/client.tsx", 3],
        ["client-server-only-import", "app/b/client.tsx", 1],
        ["client-heavy-package-import", "app/d/client.tsx", 3],
        ["route-next-router-import", "app/f/page.tsx", 2],
        ["route-next-document-import", "app/g/page.tsx", 2],
      ],
    );
  });

  it("preserves type-only classification and ignore-next-line suppression after semicolon-less side-effect imports", () => {
    const root = createFixture({
      "app/c/client.tsx": [
        "'use client'",
        "import './styles.css'",
        "import type { Pool } from 'pg'",
        "export default function C({ p }: { p?: Pool }) { return <div onClick={() => console.log(p)} />; }",
      ].join("\n"),
      "app/h/page.tsx": [
        "import './styles.css'",
        "// app-router-audit-ignore-next-line route-next-router-import",
        "import { useRouter } from 'next/router'",
        "export default function H() { return null; }",
      ].join("\n"),
    });

    const result = scanProject({
      rootDir: root,
      onlyRules: ["client-server-only-import", "route-next-router-import"],
    });

    assert.deepEqual(result.findings, []);
  });

  it("detects barrel wildcard re-exports following a local export list", () => {
    const root = createFixture({
      "app/lib/index.ts": [
        "export const local = 1;",
        "export { local };",
        'export * from "./a";',
        'export * from "./b";',
        'export * from "./c";',
        'export { d } from "./d";',
      ].join("\n"),
    });

    const result = scanProject({
      rootDir: root,
      onlyRules: ["barrel-wildcard-reexport"],
    });

    assert.deepEqual(
      result.findings.map((f) => [f.ruleId, f.file, f.line]),
      [["barrel-wildcard-reexport", "app/lib/index.ts", 3]],
    );
  });
});

describe("route-missing-not-found", () => {
  it("flags an app/ project with a page and no not-found.tsx", () => {
    const root = createFixture({
      "app/page.tsx": "export default function Page() { return null; }\n",
    });

    const result = scanProject({
      rootDir: root,
      onlyRules: ["route-missing-not-found"],
    });

    assert.deepEqual(
      result.findings.map((f) => [f.ruleId, f.file]),
      [["route-missing-not-found", "app/page.tsx"]],
    );
  });

  it("stays quiet when app/not-found.tsx or src/app/not-found.tsx exists", () => {
    const appRoot = createFixture({
      "app/page.tsx": "export default function Page() { return null; }\n",
      "app/not-found.tsx": "export default function NotFound() { return null; }\n",
    });
    const srcAppRoot = createFixture({
      "src/app/page.tsx": "export default function Page() { return null; }\n",
      "src/app/not-found.tsx": "export default function NotFound() { return null; }\n",
    });

    const appResult = scanProject({
      rootDir: appRoot,
      onlyRules: ["route-missing-not-found"],
    });
    const srcAppResult = scanProject({
      rootDir: srcAppRoot,
      onlyRules: ["route-missing-not-found"],
    });

    assert.deepEqual(appResult.findings, []);
    assert.deepEqual(srcAppResult.findings, []);
  });
});
