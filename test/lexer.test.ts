import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { maskSource, parseSourceFile } from "../src/lexer.js";

describe("lexer", () => {
  it("preserves URLs inside strings and ignores JSX apostrophes", () => {
    const source = [
      "const url = 'https://example.com/api';",
      "export function Banner() {",
      "  return <div>Don't break this line</div>;",
      "}",
      "// commented out <img src='x' />",
      "<img src='/real.png' alt='ok' />",
    ].join("\n");

    const parsed = parseSourceFile(source);
    assert.equal(parsed.imgLines.length, 1);
    assert.equal(parsed.imgLines[0]?.line, 6);
  });

  it("extracts env vars inside template interpolations and ignores comments", () => {
    const source = [
      "// process.env.COMMENTED_OUT",
      "const sample = 'process.env.IN_A_STRING';",
      "const endpoint = `${process.env.API_BASE_URL}/v1`;",
      "const token = process.env['SERVICE_TOKEN'];",
    ].join("\n");

    const { codeOnly } = maskSource(source);
    assert.match(codeOnly, /process\.env\.API_BASE_URL/);

    const parsed = parseSourceFile(source);
    assert.deepEqual(
      parsed.envUsages.map((u) => u.name),
      ["API_BASE_URL", "SERVICE_TOKEN"],
    );
  });

  it("distinguishes top-level, misplaced, and inline 'use server' directives", () => {
    const validTop = "// leading comment\n'use client';\nimport React from 'react';\n";
    assert.equal(parseSourceFile(validTop).topDirective, "use client");
    assert.equal(parseSourceFile(validTop).directives[0]?.isTopLevel, true);

    const misplaced = "import React from 'react';\n'use client';\n";
    const parsedMisplaced = parseSourceFile(misplaced);
    assert.equal(parsedMisplaced.topDirective, null);
    assert.equal(parsedMisplaced.directives.length, 1);
    assert.equal(parsedMisplaced.directives[0]?.isTopLevel, false);

    const inlineServerAction = [
      "export default function Page() {",
      "  async function submit() {",
      "    'use server';",
      "    return true;",
      "  }",
      "  return <form action={submit} />;",
      "}",
    ].join("\n");
    assert.equal(parseSourceFile(inlineServerAction).directives.length, 0);
  });

  it("classifies type-only vs runtime imports accurately", () => {
    const source = [
      "import type { Foo } from 'server-only';",
      "import { type Bar, type Baz } from './types';",
      "import { type Quux, helper } from './mixed';",
      "import 'reflect-metadata';",
      "export * from './a';",
    ].join("\n");

    const parsed = parseSourceFile(source);
    assert.equal(parsed.imports.find((i) => i.specifier === "server-only")?.isTypeOnly, true);
    assert.equal(parsed.imports.find((i) => i.specifier === "./types")?.isTypeOnly, true);
    assert.equal(parsed.imports.find((i) => i.specifier === "./mixed")?.isTypeOnly, false);
    assert.equal(parsed.imports.find((i) => i.specifier === "reflect-metadata")?.isTypeOnly, false);
    assert.equal(parsed.imports.find((i) => i.specifier === "./a")?.isWildcardReexport, true);
  });

  it("parses exports and async arrow server actions", () => {
    const source = [
      "'use server';",
      "export type Input = { id: string };",
      "export async function createItem() {}",
      "export const updateItem = async (id: string) => id;",
      "export const SYNC_VALUE = 42;",
      "export function syncHelper() {}",
    ].join("\n");

    const parsed = parseSourceFile(source);
    const byName = new Map(parsed.exports.map((e) => [e.name, e.kind]));
    assert.equal(byName.get("Input"), "type");
    assert.equal(byName.get("createItem"), "async-function");
    assert.equal(byName.get("updateItem"), "async-arrow");
    assert.equal(byName.get("SYNC_VALUE"), "const");
    assert.equal(byName.get("syncHelper"), "function");
  });

  it("marks all default export forms with isDefault: true while preserving name", () => {
    const namedFn = parseSourceFile("export default function Page() {}");
    assert.deepEqual(namedFn.exports, [
      { name: "Page", kind: "function", line: 1, column: 1, isDefault: true },
    ]);

    const namedAsyncFn = parseSourceFile("export default async function AsyncPage() {}");
    assert.deepEqual(namedAsyncFn.exports, [
      { name: "AsyncPage", kind: "async-function", line: 1, column: 1, isDefault: true },
    ]);

    const anonFn = parseSourceFile("export default function() {}");
    assert.deepEqual(anonFn.exports, [
      { name: "default", kind: "function", line: 1, column: 1, isDefault: true },
    ]);

    const anonAsyncFn = parseSourceFile("export default async function() {}");
    assert.deepEqual(anonAsyncFn.exports, [
      { name: "default", kind: "async-function", line: 1, column: 1, isDefault: true },
    ]);

    const namedClass = parseSourceFile("export default class Layout {}");
    assert.deepEqual(namedClass.exports, [
      { name: "Layout", kind: "class", line: 1, column: 1, isDefault: true },
    ]);

    const anonClass = parseSourceFile("export default class {}");
    assert.deepEqual(anonClass.exports, [
      { name: "default", kind: "class", line: 1, column: 1, isDefault: true },
    ]);

    const expr = parseSourceFile("export default () => null;");
    assert.deepEqual(expr.exports, [
      { name: "default", kind: "default", line: 1, column: 1, isDefault: true },
    ]);

    const exprObj = parseSourceFile("export default { ok: true };");
    assert.deepEqual(exprObj.exports, [
      { name: "default", kind: "default", line: 1, column: 1, isDefault: true },
    ]);

    const aliasedDefault = parseSourceFile("const Foo = () => null;\nexport { Foo as default };");
    assert.deepEqual(aliasedDefault.exports, [
      { name: "default", kind: "unknown", line: 2, column: 1, isDefault: true },
    ]);
  });

  it("does not mark named exports with isDefault", () => {
    const source = [
      "export function Foo() {}",
      "export const x = 1;",
      "export { Foo };",
    ].join("\n");

    const parsed = parseSourceFile(source);
    assert.equal(parsed.exports.length, 3);
    for (const exp of parsed.exports) {
      assert.equal(exp.isDefault, undefined);
    }
  });
});
