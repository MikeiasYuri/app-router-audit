import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { scanProject } from "../src/scanner.js";

const tempDirs: string[] = [];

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

  it("respects inline suppressions, ancestor boundaries, client packages, and barrel detection", () => {
    const root = createFixture({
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
