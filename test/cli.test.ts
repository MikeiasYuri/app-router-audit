import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const BIN_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../bin/app-router-audit.js",
);

const tempDirs: string[] = [];

function createTempProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-router-audit-cli-"));
  tempDirs.push(dir);
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

function runBin(args: string[]) {
  return spawnSync(process.execPath, [BIN_PATH, ...args], {
    encoding: "utf8",
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("CLI", () => {
  it("supports --help, --version, and --list-rules", () => {
    const help = runBin(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage: app-router-audit/);
    assert.match(help.stdout, /--init/);

    const version = runBin(["--version"]);
    assert.equal(version.status, 0);
    assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);

    const rules = runBin(["--list-rules"]);
    assert.equal(rules.status, 0);
    assert.match(rules.stdout, /client-server-only-import/);
  });

  it("outputs valid JSON and GitHub annotations and respects --fail-on", () => {
    const dir = createTempProject({
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
    });

    const jsonPass = runBin([dir, "--format", "json"]);
    assert.equal(jsonPass.status, 0);
    const parsed = JSON.parse(jsonPass.stdout) as {
      passed: boolean;
      summary: { warnings: number };
      findings: Array<{ ruleId: string }>;
    };
    assert.equal(parsed.passed, true);
    assert.equal(parsed.summary.warnings, 1);
    assert.ok(parsed.findings.some((f) => f.ruleId === "route-img-element"));

    const warnFail = runBin([dir, "--fail-on", "warn", "--format", "github"]);
    assert.equal(warnFail.status, 1);
    assert.match(warnFail.stdout, /^::warning file=app\/page\.tsx,/m);

    const filtered = runBin([dir, "--rule", "route-and-page-conflict", "--fail-on", "info"]);
    assert.equal(filtered.status, 0);
  });

  it("returns exit code 2 for missing directory or invalid flag", () => {
    const missing = runBin(["./definitely-does-not-exist-xyz-123"]);
    assert.equal(missing.status, 2);

    const badFlag = runBin(["--nope"]);
    assert.equal(badFlag.status, 2);
  });

  it("creates a starter config with --init and refuses to overwrite an existing file", () => {
    const dir = createTempProject({});
    const configPath = path.join(dir, "app-router-audit.config.json");

    const created = runBin([dir, "--init"]);
    assert.equal(created.status, 0);
    assert.match(created.stdout, /Created .*app-router-audit\.config\.json/);
    assert.equal(fs.existsSync(configPath), true);

    const parsed = JSON.parse(fs.readFileSync(configPath, "utf8")) as Record<string, unknown>;
    assert.deepEqual(parsed, {
      ignore: [],
      rules: {},
      serverOnlyPackages: [],
      clientPackages: [],
      ignoreEnvNames: [],
    });

    const scanWithStarter = runBin([dir, "--format", "json"]);
    assert.equal(scanWithStarter.status, 0);

    const customContent = '{"rules":{"route-img-element":"off"}}\n';
    fs.writeFileSync(configPath, customContent, "utf8");

    const duplicate = runBin([dir, "--init"]);
    assert.equal(duplicate.status, 2);
    assert.match(duplicate.stderr, /already exists/);
    assert.equal(fs.readFileSync(configPath, "utf8"), customContent);
  });

  it("supports --quiet / -q to show only errors while preserving summary and --fail-on exit codes", () => {
    const dir = createTempProject({
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
      "app/bad.tsx": "'use client';\nexport const metadata = { title: 'Oops' };\nexport function Bad() { return null; }\n",
    });

    const prettyQuiet = runBin([dir, "--quiet", "--no-color"]);
    assert.equal(prettyQuiet.status, 1);
    assert.match(prettyQuiet.stdout, /client-metadata-export/);
    assert.doesNotMatch(prettyQuiet.stdout, /route-img-element/);
    assert.doesNotMatch(prettyQuiet.stdout, /route-missing-metadata/);
    assert.match(prettyQuiet.stdout, /1 warning/i);

    const ghQuiet = runBin([dir, "-q", "--format", "github"]);
    assert.equal(ghQuiet.status, 1);
    assert.match(ghQuiet.stdout, /^::error file=app\/bad\.tsx,/m);
    assert.doesNotMatch(ghQuiet.stdout, /^::warning /m);
    assert.doesNotMatch(ghQuiet.stdout, /^::notice /m);

    const warnOnly = createTempProject({
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
    });
    const warnQuietFail = runBin([warnOnly, "--quiet", "--fail-on", "warn", "--format", "github"]);
    assert.equal(warnQuietFail.status, 1);
    assert.equal(warnQuietFail.stdout.trim(), "");
  });
});
