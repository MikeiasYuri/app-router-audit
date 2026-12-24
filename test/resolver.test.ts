import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, it } from "node:test";
import { loadTsPathAliases, matchesPackagePattern, resolveImportToFile } from "../src/resolver.js";

describe("loadTsPathAliases", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "app-router-audit-aliases-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("uses the project root and no aliases when neither config exists", () => {
    assert.deepEqual(loadTsPathAliases(root), { baseUrl: root, paths: [] });
  });

  it("reads aliases from tsconfig with comments and trailing commas", () => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{
      // Paths are relative to src.
      "compilerOptions": {
        "baseUrl": "./src",
        /* Match imports ending in /entry. */
        "paths": { "@/*/entry": ["features/*/index",], },
      },
    }`);

    assert.deepEqual(loadTsPathAliases(root), {
      baseUrl: path.join(root, "src"),
      paths: [{ prefix: "@/", suffix: "/entry", hasWildcard: true, targets: ["features/*/index"] }],
    });
  });

  it("falls back to the defaults for malformed tsconfig JSON", () => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), "{not JSON");
    assert.deepEqual(loadTsPathAliases(root), { baseUrl: root, paths: [] });
  });

  it("reads jsconfig when tsconfig is absent", () => {
    fs.writeFileSync(path.join(root, "jsconfig.json"), JSON.stringify({
      compilerOptions: { baseUrl: "./lib", paths: { config: ["app/config"] } },
    }));
    assert.deepEqual(loadTsPathAliases(root), {
      baseUrl: path.join(root, "lib"),
      paths: [{ prefix: "config", suffix: "", hasWildcard: false, targets: ["app/config"] }],
    });
  });
});

describe("resolveImportToFile", () => {
  const root = path.resolve("project");
  const from = path.join(root, "app", "page.tsx");
  const noAliases = { baseUrl: root, paths: [] };

  it("resolves relative files and directory indexes from the importing file", () => {
    const helper = path.join(root, "app", "helper.ts");
    const shared = path.join(root, "shared.ts");
    const widget = path.join(root, "app", "widget", "index.tsx");
    const files = new Set([helper, shared, widget]);

    assert.equal(resolveImportToFile("./helper", from, noAliases, files), helper);
    assert.equal(resolveImportToFile("../shared.ts", from, noAliases, files), shared);
    assert.equal(resolveImportToFile("./widget", from, noAliases, files), widget);
  });

  it("maps NodeNext .js imports to .ts and .tsx source files", () => {
    const util = path.join(root, "app", "util.ts");
    const view = path.join(root, "app", "view.tsx");
    const files = new Set([util, view]);

    assert.equal(resolveImportToFile("./util.js", from, noAliases, files), util);
    assert.equal(resolveImportToFile("./view.js", from, noAliases, files), view);
  });

  it("resolves exact and wildcard aliases against baseUrl", () => {
    const baseUrl = path.join(root, "src");
    const aliases = { baseUrl, paths: [
      { prefix: "config", suffix: "", hasWildcard: false, targets: ["settings"] },
      { prefix: "@/", suffix: "/entry", hasWildcard: true, targets: ["features/*/index"] },
    ] };
    const settings = path.join(baseUrl, "settings.ts");
    const profile = path.join(baseUrl, "features", "profile", "index.ts");
    const files = new Set([settings, profile]);

    assert.equal(resolveImportToFile("config", from, aliases, files), settings);
    assert.equal(resolveImportToFile("@/profile/entry", from, aliases, files), profile);
    assert.equal(resolveImportToFile("config-extra", from, aliases, files), null);
  });

  it("does not resolve a bare package as a local file", () => {
    const files = new Set([path.join(root, "app", "react.ts"), path.join(root, "react.ts")]);
    assert.equal(resolveImportToFile("react", from, noAliases, files), null);
  });
});

describe("matchesPackagePattern", () => {
  it("matches exact package names, subpaths and scoped prefixes", () => {
    assert.equal(matchesPackagePattern("server-only", "server-only"), true);
    assert.equal(matchesPackagePattern("next/headers", "next"), true);
    assert.equal(matchesPackagePattern("@radix-ui/react-dialog", "@radix-ui/"), true);
  });

  it("rejects similar names outside the package boundary", () => {
    assert.equal(matchesPackagePattern("server-only-extra", "server-only"), false);
    assert.equal(matchesPackagePattern("@radix-ui-extra/react-dialog", "@radix-ui/"), false);
  });
});
