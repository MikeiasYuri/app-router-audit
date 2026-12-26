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

  it("extracts static imports after side-effect imports at their own lines", () => {
    const pick = (source: string) =>
      parseSourceFile(source)
        .imports.map((i) => [i.specifier, i.line, i.column, i.isTypeOnly])
        .sort((a, b) => Number(a[1]) - Number(b[1]) || Number(a[2]) - Number(b[2]));

    assert.deepEqual(pick('import "./globals.css";\nimport fs from "node:fs";'), [
      ["./globals.css", 1, 1, false],
      ["node:fs", 2, 1, false],
    ]);
    assert.deepEqual(pick('import "./globals.css"\nimport fs from "node:fs"'), [
      ["./globals.css", 1, 1, false],
      ["node:fs", 2, 1, false],
    ]);
    assert.deepEqual(pick('import "./globals.css"\nimport type { Pool } from "pg"'), [
      ["./globals.css", 1, 1, false],
      ["pg", 2, 1, true],
    ]);
    assert.deepEqual(pick('import "./globals.css"\nimport { type Pool } from "pg"'), [
      ["./globals.css", 1, 1, false],
      ["pg", 2, 1, true],
    ]);
    assert.deepEqual(pick('import "./a.css"; import fs from "node:fs";'), [
      ["./a.css", 1, 1, false],
      ["node:fs", 1, 19, false],
    ]);
    assert.deepEqual(pick('import "./a.css";\nimport "./b.css";\nimport fs from "node:fs";'), [
      ["./a.css", 1, 1, false],
      ["./b.css", 2, 1, false],
      ["node:fs", 3, 1, false],
    ]);
    assert.deepEqual(pick('import /* css */ "./a.css";\nimport fs from "node:fs";'), [
      ["./a.css", 1, 1, false],
      ["node:fs", 2, 1, false],
    ]);
  });

  it("extracts static imports after dynamic import(), TS import =, and import .meta", () => {
    const pick = (source: string) =>
      parseSourceFile(source)
        .imports.map((i) => [i.specifier, i.line, i.column, i.isTypeOnly, i.isDynamic])
        .sort((a, b) => Number(a[1]) - Number(b[1]) || Number(a[2]) - Number(b[2]));

    assert.deepEqual(pick('import ("./poly")\nimport fs from "node:fs"'), [
      ["./poly", 1, 1, false, true],
      ["node:fs", 2, 1, false, false],
    ]);
    assert.deepEqual(pick('import ("./poly");\nimport fs from "node:fs";'), [
      ["./poly", 1, 1, false, true],
      ["node:fs", 2, 1, false, false],
    ]);
    assert.deepEqual(pick('import foo = require("bar")\nimport fs from "node:fs"'), [
      ["bar", 1, 14, false, false],
      ["node:fs", 2, 1, false, false],
    ]);
    assert.deepEqual(pick('import foo = require("bar");\nimport fs from "node:fs";'), [
      ["bar", 1, 14, false, false],
      ["node:fs", 2, 1, false, false],
    ]);
    assert.deepEqual(pick('import foo = Ns.Bar\nimport type { X } from "pg"'), [
      ["pg", 2, 1, true, false],
    ]);
    assert.deepEqual(pick('import foo = Ns.Bar;\nimport type { X } from "pg";'), [
      ["pg", 2, 1, true, false],
    ]);
    assert.deepEqual(pick('import .meta.url;\nimport fs from "node:fs";'), [
      ["node:fs", 2, 1, false, false],
    ]);
  });

  it("handles import clause grammar edge cases, compact spacing, and non-import identifiers", () => {
    const pick = (source: string) =>
      parseSourceFile(source)
        .imports.map((i) => [i.specifier, i.line, i.column, i.isTypeOnly])
        .sort((a, b) => Number(a[1]) - Number(b[1]) || Number(a[2]) - Number(b[2]));

    assert.deepEqual(
      pick(
        [
          'import type from "./mod";',
          'import type, { A } from "./mod2";',
          'import type from from "./mod3";',
        ].join("\n"),
      ),
      [
        ["./mod", 1, 1, false],
        ["./mod2", 2, 1, false],
        ["./mod3", 3, 1, true],
      ],
    );

    assert.deepEqual(
      pick(
        [
          'import React, * as R from "react";',
          'import React, { useState } from "react";',
          "import {",
          "  type A,",
          "  type B,",
          '} from "./types";',
        ].join("\n"),
      ),
      [
        ["react", 1, 1, false],
        ["react", 2, 1, false],
        ["./types", 3, 1, true],
      ],
    );

    assert.deepEqual(
      pick(
        [
          'import"./a.css";',
          'import{ readFile }from"node:fs";',
          'import* as path from"node:path";',
          'import type{T}from"./t";',
        ].join("\n"),
      ),
      [
        ["./a.css", 1, 1, false],
        ["node:fs", 2, 1, false],
        ["node:path", 3, 1, false],
        ["./t", 4, 1, true],
      ],
    );

    assert.deepEqual(
      pick('importFoo from "./x";\nimporttype Foo from "./y";\nexportFoo from "./z";'),
      [],
    );
  });

  it("extracts re-exports after local export lists without spanning across statements", () => {
    const pick = (source: string) =>
      parseSourceFile(source)
        .imports.map((i) => [i.specifier, i.line, i.column, i.isTypeOnly, i.isReexport, i.isWildcardReexport])
        .sort((a, b) => Number(a[1]) - Number(b[1]) || Number(a[2]) - Number(b[2]));

    assert.deepEqual(pick('export { localThing };\nexport { Foo } from "./foo";'), [
      ["./foo", 2, 1, false, true, false],
    ]);
    assert.deepEqual(pick('export { localThing }\nexport type { Foo } from "./foo"'), [
      ["./foo", 2, 1, true, true, false],
    ]);
    assert.deepEqual(
      pick(
        [
          "export { local };",
          'export * from "./a";',
          'export * from "./b";',
          'export * from "./c";',
          'export { d } from "./d";',
        ].join("\n"),
      ),
      [
        ["./a", 2, 1, false, true, true],
        ["./b", 3, 1, false, true, true],
        ["./c", 4, 1, false, true, true],
        ["./d", 5, 1, false, true, false],
      ],
    );
    assert.deepEqual(
      pick(
        [
          'export*from"./a";',
          'export{x}from"./b";',
          'export type{T}from"./c";',
          'export type * as NS from "./d";',
        ].join("\n"),
      ),
      [
        ["./a", 1, 1, false, true, true],
        ["./b", 2, 1, false, true, false],
        ["./c", 3, 1, true, true, false],
        ["./d", 4, 1, true, true, false],
      ],
    );
  });
});
