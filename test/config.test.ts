import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { DEFAULT_CONFIG, loadConfig } from "../src/config.js";

const tempDirs: string[] = [];

function createTempDir(files: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-router-audit-config-"));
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
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("loadConfig", () => {
  it("returns default config copies when no config file exists", () => {
    const dir = createTempDir();
    const config = loadConfig(dir);

    assert.deepEqual(config, DEFAULT_CONFIG);
    assert.notEqual(config.ignore, DEFAULT_CONFIG.ignore);
    assert.notEqual(config.rules, DEFAULT_CONFIG.rules);
  });

  it("discovers app-router-audit.config.json and .app-router-auditrc.json", () => {
    const dirA = createTempDir({
      "app-router-audit.config.json": JSON.stringify({
        rules: { "route-img-element": "error" },
      }),
    });
    assert.equal(loadConfig(dirA).rules["route-img-element"], "error");

    const dirB = createTempDir({
      ".app-router-auditrc.json": JSON.stringify({
        rules: { "route-missing-metadata": "off" },
      }),
    });
    assert.equal(loadConfig(dirB).rules["route-missing-metadata"], "off");
  });

  it("throws clear errors for missing, invalid JSON, or non-object explicit config files", () => {
    const dir = createTempDir({
      "bad.json": "{not valid json",
      "array.json": "[]",
      "null.json": "null",
    });

    assert.throws(() => loadConfig(dir, "missing.json"), /Config file not found/);
    assert.throws(() => loadConfig(dir, "bad.json"), /Invalid JSON in config file/);
    assert.throws(() => loadConfig(dir, "array.json"), /must contain a JSON object/);
    assert.throws(() => loadConfig(dir, "null.json"), /must contain a JSON object/);
  });

  it("deduplicates merged arrays", () => {
    const dir = createTempDir({
      "app-router-audit.config.json": JSON.stringify({
        ignore: ["node_modules", "generated", "generated"],
        serverOnlyPackages: ["server-only", "@acme/db", "@acme/db"],
        clientPackages: ["recharts", "@acme/charts", "@acme/charts"],
        ignoreEnvNames: ["NODE_ENV", "CUSTOM_ENV", "CUSTOM_ENV"],
      }),
    });

    const config = loadConfig(dir);
    assert.equal(config.ignore.filter((x) => x === "node_modules").length, 1);
    assert.equal(config.ignore.filter((x) => x === "generated").length, 1);
    assert.equal(config.serverOnlyPackages.filter((x) => x === "server-only").length, 1);
    assert.equal(config.serverOnlyPackages.filter((x) => x === "@acme/db").length, 1);
    assert.equal(config.clientPackages.filter((x) => x === "recharts").length, 1);
    assert.equal(config.clientPackages.filter((x) => x === "@acme/charts").length, 1);
    assert.equal(config.ignoreEnvNames.filter((x) => x === "NODE_ENV").length, 1);
    assert.equal(config.ignoreEnvNames.filter((x) => x === "CUSTOM_ENV").length, 1);
  });

  it("ignores invalid severity values in rules while keeping valid ones", () => {
    const dir = createTempDir({
      "app-router-audit.config.json": JSON.stringify({
        rules: {
          "a": "error",
          "b": "warn",
          "c": "info",
          "d": "off",
          "e": "critical",
          "f": 123,
        },
      }),
    });

    const config = loadConfig(dir);
    assert.deepEqual(config.rules, {
      a: "error",
      b: "warn",
      c: "info",
      d: "off",
    });
  });

  it("rejects non-object rules and non-array ignore", () => {
    for (const content of ["{ \"rules\": [] }", "{ \"rules\": \"off\" }", "{ \"ignore\": \"dist\" }"]) {
      const dir = createTempDir({ "app-router-audit.config.json": content });
      assert.throws(() => loadConfig(dir), /Invalid app-router-audit config/);
    }
  });

  it("rejects non-string items in string-array options", () => {
    for (const key of ["ignore", "serverOnlyPackages", "clientPackages", "ignoreEnvNames"]) {
      const dir = createTempDir({ "app-router-audit.config.json": JSON.stringify({ [key]: ["ok", 42] }) });
      assert.throws(() => loadConfig(dir), /Invalid app-router-audit config/);
    }
  });

  it("overrides envExampleFiles only when a non-empty array of strings is provided", () => {
    const dirEmpty = createTempDir({
      "app-router-audit.config.json": JSON.stringify({ envExampleFiles: [] }),
    });
    assert.deepEqual(loadConfig(dirEmpty).envExampleFiles, DEFAULT_CONFIG.envExampleFiles);

    const dirNonStrings = createTempDir({
      "app-router-audit.config.json": JSON.stringify({ envExampleFiles: [123, null] }),
    });
    assert.deepEqual(loadConfig(dirNonStrings).envExampleFiles, DEFAULT_CONFIG.envExampleFiles);

    const dirValid = createTempDir({
      "app-router-audit.config.json": JSON.stringify({ envExampleFiles: [".env.local.example"] }),
    });
    assert.deepEqual(loadConfig(dirValid).envExampleFiles, [".env.local.example"]);
  });
});
