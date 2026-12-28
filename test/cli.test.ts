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
const ROOT_LAYOUT = "export default function Layout({ children }) { return <html><body>{children}</body></html>; }";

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
    assert.match(help.stdout, /--format[^\n]*\bcompact\b/);
    assert.match(help.stdout, /--option=value/);

    for (const flag of ["--version", "-v", "-V"]) {
      const version = runBin([flag]);
      assert.equal(version.status, 0);
      assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
    }

    const rules = runBin(["--list-rules"]);
    assert.equal(rules.status, 0);
    assert.match(rules.stdout, /client-server-only-import/);
  });

  it("outputs valid JSON and GitHub annotations and respects --fail-on", () => {
    const dir = createTempProject({
      "app/layout.tsx": ROOT_LAYOUT,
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

  it("outputs SARIF findings and rule metadata", () => {
    const dir = createTempProject({
      "app/my page #1/page.tsx": [
        "export default function Page() {",
        "  return <img src='/photo.png' alt='photo' />;",
        "}",
      ].join("\n"),
    });
    const report = runBin([dir, "--format", "sarif", "--rule", "route-img-element", "--fail-on", "warn"]);

    assert.equal(report.status, 1, report.stderr);
    const sarif = JSON.parse(report.stdout);
    assert.equal(sarif.version, "2.1.0");
    assert.equal(sarif.runs[0].tool.driver.name, "app-router-audit");
    const pkg = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
    assert.equal(sarif.runs[0].tool.driver.version, pkg.version);
    assert.equal(sarif.runs[0].tool.driver.informationUri, "https://github.com/MikeiasYuri/app-router-audit");
    const rule = sarif.runs[0].tool.driver.rules.find((item: { id: string }) => item.id === "route-img-element");
    assert.equal(rule.defaultConfiguration.level, "warning");
    assert.ok(rule.shortDescription.text);
    const [finding] = sarif.runs[0].results;
    assert.equal(sarif.runs[0].results.length, 1);
    assert.equal(finding.ruleId, "route-img-element");
    assert.equal(finding.level, "warning");
    assert.ok(finding.message.text);
    assert.deepEqual(finding.locations[0].physicalLocation, {
      artifactLocation: { uri: "app/my%20page%20%231/page.tsx" },
      region: { startLine: 2, startColumn: 10 },
    });
  });

  it("accepts inline and space-separated option values together", () => {
    const dir = createTempProject({
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
      "audit=config.json": "{}",
    });
    const config = path.join(dir, "audit=config.json");
    const positional = path.join(dir, "nested=project");
    fs.mkdirSync(positional);

    const warnings = runBin([dir, "--format=json", "--fail-on=warn", "--config", config, "--rule=route-img-element"]);
    assert.equal(warnings.status, 1, warnings.stderr);
    const selected = JSON.parse(warnings.stdout) as { findings: Array<{ ruleId: string }> };
    assert.deepEqual(selected.findings.map((finding) => finding.ruleId), ["route-img-element"]);

    const ignored = runBin([dir, "-f=json", `-c=${config}`, "--rule", "route-img-element", "--ignore-rule=route-img-element"]);
    assert.equal(ignored.status, 0, ignored.stderr);
    const filtered = JSON.parse(ignored.stdout) as { findings: unknown[] };
    assert.deepEqual(filtered.findings, []);

    const longConfig = runBin([positional, `--config=${config}`, "--format", "json"]);
    assert.equal(longConfig.status, 0, longConfig.stderr);
  });

  it("rejects empty inline values and inline values on boolean flags", () => {
    for (const [flag, message] of [
      ["--format=", /Invalid format/],
      ["-f=", /Invalid format/],
      ["--fail-on=", /Invalid --fail-on level/],
      ["--config=", /Missing path after --config/],
      ["-c=", /Missing path after --config/],
      ["--rule=", /Missing rule ID after --rule/],
      ["--ignore-rule=", /Missing rule ID after --ignore-rule/],
      ["--help=value", /Unknown option: --help=value/],
    ] as const) {
      const result = runBin([flag]);
      assert.equal(result.status, 2, flag);
      assert.match(result.stderr, message);
    }
  });

  it("returns exit code 2 for unknown rule IDs in --rule and --ignore-rule", () => {
    const dir = createTempProject({
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
    });

    const unknownRule = runBin([dir, "--rule", "rout-img-element"]);
    assert.equal(unknownRule.status, 2);
    assert.match(unknownRule.stderr, /Unknown rule ID\(s\) in --rule: rout-img-element/);

    const unknownIgnore = runBin([dir, "--ignore-rule", "rout-img-element"]);
    assert.equal(unknownIgnore.status, 2);
    assert.match(unknownIgnore.stderr, /Unknown rule ID\(s\) in --ignore-rule: rout-img-element/);

    const commaSeparated = runBin([dir, "--rule", "route-img-element,rout-img-element", "--ignore-rule=nope-rule"]);
    assert.equal(commaSeparated.status, 2);
    assert.match(commaSeparated.stderr, /Unknown rule ID\(s\) in --rule: rout-img-element/);
    assert.match(commaSeparated.stderr, /Unknown rule ID\(s\) in --ignore-rule: nope-rule/);

    const known = runBin([dir, "--rule", "route-img-element,route-missing-metadata", "--ignore-rule", "route-missing-metadata"]);
    assert.equal(known.status, 0, known.stderr);
  });

  it("returns exit code 2 for missing directory or invalid flag", () => {
    const missing = runBin(["./definitely-does-not-exist-xyz-123"]);
    assert.equal(missing.status, 2);

    const badFlag = runBin(["--nope"]);
    assert.equal(badFlag.status, 2);
  });

  it("returns exit code 2 when --rule or --ignore-rule is the last argument", () => {
    for (const flag of ["--rule", "--ignore-rule"]) {
      const result = runBin([flag]);
      assert.equal(result.status, 2, flag);
      assert.equal(result.stdout, "", flag);
      assert.match(result.stderr, new RegExp(`Missing rule ID after ${flag}\\.`));
    }
  });

  it("returns exit code 2 and names the file when --config is missing or not valid JSON", () => {
    const dir = createTempProject({
      "app/page.tsx": "export default function Page() { return null; }\n",
      "broken.json": "{ not json",
    });

    const missing = runBin([dir, "--config", "nope.json"]);
    assert.equal(missing.status, 2);
    assert.equal(missing.stdout, "");
    assert.ok(
      missing.stderr.includes(`Config file not found: ${path.join(dir, "nope.json")}`),
      missing.stderr,
    );

    const broken = runBin([dir, "--config", "broken.json"]);
    assert.equal(broken.status, 2);
    assert.equal(broken.stdout, "");
    assert.ok(
      broken.stderr.includes(`Invalid JSON in config file ${path.join(dir, "broken.json")}: `),
      broken.stderr,
    );
  });

  it("disables colors in pretty output when NO_COLOR is set", () => {
    const dir = createTempProject({
      "app/layout.tsx": ROOT_LAYOUT,
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
    });
    // Piped output never has colors, so make the child process believe it writes to a terminal.
    const runInTerminal = (noColor: string | undefined) => {
      const env = { ...process.env };
      delete env.NO_COLOR;
      if (noColor !== undefined) env.NO_COLOR = noColor;
      return spawnSync(
        process.execPath,
        ["--import", "data:text/javascript,process.stdout.isTTY=true", BIN_PATH, dir],
        { encoding: "utf8", env },
      );
    };
    const ansi = /\u001b\[/;

    const colored = runInTerminal(undefined);
    assert.equal(colored.status, 0, colored.stderr);
    assert.match(colored.stdout, ansi);

    const plain = runInTerminal("1");
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout, /route-img-element/);
    assert.doesNotMatch(plain.stdout, ansi);
  });

  it("writes one compact line per finding with no summary", () => {
    const dir = createTempProject({
      "app/layout.tsx": ROOT_LAYOUT,
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
    });
    const json = runBin([dir, "--format", "json"]);
    assert.equal(json.status, 0, json.stderr);
    const { findings } = JSON.parse(json.stdout) as {
      findings: Array<{
        file: string; line: number; column: number; severity: string; ruleId: string; message: string;
      }>;
    };
    assert.ok(findings.length > 1);
    const lines = findings.map((f) =>
      `${f.file}:${f.line}:${f.column} ${f.severity} [${f.ruleId}] ${f.message}\n`,
    );

    const compact = runBin([dir, "-f", "compact"]);
    assert.equal(compact.status, 0, compact.stderr);
    assert.equal(compact.stdout, lines.join(""));
  });

  it("writes nothing in compact mode when there are no findings", () => {
    const dir = createTempProject({});
    const compact = runBin([dir, "--format", "compact"]);
    assert.equal(compact.status, 0, compact.stderr);
    assert.equal(compact.stdout, "");
  });

  it("filters compact output with --quiet without changing the failure threshold", () => {
    const dir = createTempProject({
      "app/layout.tsx": ROOT_LAYOUT,
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
      "app/bad.tsx": "'use client';\nexport const metadata = { title: 'Oops' };\n",
    });

    const errorsOnly = runBin([dir, "--quiet", "--format", "compact"]);
    assert.equal(errorsOnly.status, 1, errorsOnly.stderr);
    assert.match(errorsOnly.stdout, /^app\/bad\.tsx:2:\d+ error \[client-metadata-export\] [^\r\n]+\n$/);

    const hiddenWarning = runBin([
      dir, "--rule", "route-img-element", "--quiet", "--fail-on", "warn", "--format", "compact",
    ]);
    assert.equal(hiddenWarning.status, 1, hiddenWarning.stderr);
    assert.equal(hiddenWarning.stdout, "");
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
      envExampleFiles: [],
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
      "app/layout.tsx": ROOT_LAYOUT,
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
      "app/layout.tsx": ROOT_LAYOUT,
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
    });
    const warnQuietFail = runBin([warnOnly, "--quiet", "--fail-on", "warn", "--format", "github"]);
    assert.equal(warnQuietFail.status, 1);
    assert.equal(warnQuietFail.stdout.trim(), "");
  });

  it("writes every format to the --output file and keeps the exit code", () => {
    const dir = createTempProject({
      "app/layout.tsx": ROOT_LAYOUT,
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='é' />; }\n",
    });
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [BIN_PATH, ".", ...args], { cwd: dir, encoding: "utf8" });
    const read = (relPath: string) => fs.readFileSync(path.join(dir, relPath), "utf8");

    for (const [index, flag] of [["-o", "out/a/r"], ["--output", "out/b/r"], ["-o=out/c/r"], ["--output=out/d/r"], ["-o", "out/e/r"]].entries()) {
      const format = ["json", "github", "compact", "pretty", "sarif"][index]!;
      const outputPath = flag.at(-1)!.replace(/^.*=/, "");
      const result = run("--format", format, "--fail-on", "warn", ...flag);
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.stdout, "");

      const written = read(outputPath);
      const printed = run("--format", format, "--fail-on", "none");
      assert.equal(printed.status, 0);
      const withoutDuration = (text: string) => text.replace(/[\d.]+(?=\s?ms)|("durationMs": )[\d.]+/g, "$1");
      assert.equal(withoutDuration(written).replace(/"passed": \w+/, ""), withoutDuration(printed.stdout).replace(/"passed": \w+/, ""));
    }
  });

  it("replaces an earlier report and leaves an empty file when there is nothing to list", () => {
    const dir = createTempProject({
      "app/layout.tsx": ROOT_LAYOUT,
      "app/page.tsx": "export default function Page() { return <img src='/x.png' alt='x' />; }\n",
      "report.txt": "old report\n",
    });
    const report = path.join(dir, "report.txt");
    const result = runBin([dir, "--format", "compact", "--quiet", "--output", report]);
    assert.equal(result.status, 0);
    assert.equal(fs.readFileSync(report, "utf8"), "");
  });

  it("exits with 2 when the --output path is missing or cannot be written", () => {
    const dir = createTempProject({
      "app/layout.tsx": ROOT_LAYOUT,
      "app/page.tsx": "export default function Page() { return null; }\n",
    });
    for (const args of [["--output"], ["-o"], ["--output="], ["-o="]]) {
      const missing = runBin([dir, ...args]);
      assert.equal(missing.status, 2);
      assert.match(missing.stderr, /Missing path after --output/);
    }

    const blocked = path.join(dir, "app/page.tsx/report.json");
    for (const target of [dir, blocked]) {
      const failed = runBin([dir, "--format", "json", "--output", target]);
      assert.equal(failed.status, 2);
      assert.match(failed.stderr, /^Error: Failed to write output file/);
      assert.equal(failed.stdout, "");
    }
  });
});
