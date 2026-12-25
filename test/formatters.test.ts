import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { formatCompact, formatGitHub, formatJson, formatPretty, formatRulesList, formatSarif } from "../src/formatters.js";
import { ALL_RULES } from "../src/rules/index.js";
import type { Finding, RuleDefinition, ScanResult } from "../src/types.js";

const page = "app/page.tsx";
const layout = "app/layout.tsx";
const error: Finding = {
  file: page, line: 2, column: 3, severity: "error", ruleId: "first-rule",
  category: "boundary", message: "First finding", hint: "First hint",
};
const warning: Finding = {
  ...error, file: layout, severity: "warn", ruleId: "second-rule", message: "Second finding",
};
const info: Finding = { ...error, severity: "info", ruleId: "third-rule", message: "Third finding" };

function result(...findings: Finding[]): ScanResult {
  return {
    rootDir: "/project", findings, passed: !findings.some((f) => f.severity === "error"),
    summary: {
      filesScanned: 2, routesFound: 1, appDir: "app", durationMs: 8,
      errors: findings.filter((f) => f.severity === "error").length,
      warnings: findings.filter((f) => f.severity === "warn").length,
      infos: findings.filter((f) => f.severity === "info").length,
    },
  };
}

describe("formatPretty", () => {
  it("reports a clean scan", () => {
    assert.match(formatPretty(result(), false), /No issues found\./);
  });

  it("groups interleaved findings by file, with optional color", () => {
    const scan = result(error, warning, info);
    const plain = formatPretty(scan, false);
    assert.deepEqual(plain.match(/app\/(?:page|layout)\.tsx|(?:First|Second|Third) finding/g), [
      page, "First finding", "Third finding", layout, "Second finding",
    ]);
    const colored = formatPretty(scan, true);
    assert.match(colored, /\x1b\[\d+(?:;\d+)*m/);
    assert.equal(stripVTControlCharacters(colored), plain);
    assert.equal(stripVTControlCharacters(plain), plain);
  });

  it("handles a finding with an empty hint and no chain", () => {
    const bare: Finding = { ...error, hint: "" };
    const plain = formatPretty(result(bare), false);
    assert.match(plain, /2:3\s+ERROR First finding \[first-rule\]/);
    assert.match(plain, /\n {10}↳ \n/);
    assert.doesNotMatch(plain, /\bundefined\b/);
    assert.match(plain, /Summary: 1 error\(s\), 0 warning\(s\), 0 info\(s\)\./);
  });

  it("formats a finding carrying a transitive chain without altering output", () => {
    const withChain: Finding = {
      ...error,
      chain: ["app/page.tsx", "components/ClientShell.tsx", "lib/db.ts"],
    };
    const plain = formatPretty(result(withChain), false);
    const withoutChain = formatPretty(result(error), false);
    assert.equal(plain, withoutChain);
    assert.equal(stripVTControlCharacters(formatPretty(result(withChain), true)), plain);
  });

  it("reports when no App Router directory was detected", () => {
    const scan = result();
    scan.summary.appDir = null;
    assert.match(formatPretty(scan, false), /\(no App Router directory detected\)/);
  });
});

describe("formatJson", () => {
  it("round-trips the complete scan result", () => {
    const scan = result({ ...error, chain: [layout, page] }, warning);
    assert.deepEqual(JSON.parse(formatJson(scan)), scan);
  });
});

describe("formatSarif", () => {
  it("includes every registered rule even when there are no findings", () => {
    const [run] = JSON.parse(formatSarif(result())).runs;
    assert.equal(run.tool.driver.informationUri, "https://github.com/MikeiasYuri/app-router-audit");
    assert.deepEqual(run.results, []);
    assert.deepEqual(
      run.tool.driver.rules.map((rule: { id: string }) => rule.id).sort(),
      ALL_RULES.map((rule) => rule.id).sort(),
    );
  });

  it("maps finding severities to SARIF levels", () => {
    for (const [finding, level] of [[error, "error"], [warning, "warning"], [info, "note"]] as const) {
      const [run] = JSON.parse(formatSarif(result(finding))).runs;
      assert.equal(run.results[0].level, level);
    }
  });

  it("encodes special characters in artifact URIs while preserving path separators", () => {
    const [run] = JSON.parse(formatSarif(result({ ...error, file: "app/café #1/page.tsx" }))).runs;
    const [location] = run.results[0].locations;
    assert.equal(location.physicalLocation.artifactLocation.uri, "app/caf%C3%A9%20%231/page.tsx");
  });
});

describe("formatCompact", () => {
  it("returns an empty string for a clean scan", () => {
    assert.equal(formatCompact(result()), "");
  });

  it("keeps one line per finding even when messages contain CR, LF and CRLF", () => {
    const scan = result({ ...error, message: "a\rb\nc\r\nd" }, warning);
    assert.deepEqual(formatCompact(scan).split("\n"), [
      "app/page.tsx:2:3 error [first-rule] a b c d",
      "app/layout.tsx:2:3 warn [second-rule] Second finding",
    ]);
  });
});

describe("formatGitHub", () => {
  it("maps severity to annotation level and escapes message and hint data", () => {
    const scan = result({ ...error, message: "100%\r50%\r", hint: "a\nb\nc" }, warning, info);
    assert.deepEqual(formatGitHub(scan).split("\n"), [
      "::error file=app/page.tsx,line=2,col=3,title=first-rule::100%25%0D50%25%0D (a%0Ab%0Ac)",
      "::warning file=app/layout.tsx,line=2,col=3,title=second-rule::Second finding (First hint)",
      "::notice file=app/page.tsx,line=2,col=3,title=third-rule::Third finding (First hint)",
    ]);
  });
});

describe("formatRulesList", () => {
  it("prints a header and keeps severity, category and description in columns", () => {
    const rules: RuleDefinition[] = [
      { id: "r", defaultSeverity: "info", category: "performance", description: "Short ID", check: () => [] },
      { id: "longer-rule", defaultSeverity: "error", category: "config", description: "Long ID", check: () => [] },
    ];
    const rows = formatRulesList(rules).split("\n").filter(Boolean);
    assert.equal(rows.length, 3);
    const [header, first, second] = rows;
    assert.ok(first && second);
    assert.equal(header, "Available rules:");
    assert.match(first, /^\s*r\s+info\s+performance\s+Short ID$/);
    assert.match(second, /^\s*longer-rule\s+error\s+config\s+Long ID$/);
    for (const [a, b] of [["info", "error"], ["performance", "config"], ["Short ID", "Long ID"]] as const) {
      assert.equal(first.indexOf(a), second.indexOf(b));
    }
  });

  it("handles an empty rules list cleanly", () => {
    assert.equal(formatRulesList([]), "Available rules:\n");
  });

  it("preserves long descriptions without truncation while keeping column alignment", () => {
    const longDescription =
      "Flags client components that transitively import server-only modules across barrel files, dynamic imports, or re-exports without crossing a Server Action boundary.";
    const rules: RuleDefinition[] = [
      { id: "short", defaultSeverity: "warn", category: "boundary", description: longDescription, check: () => [] },
      { id: "much-longer-rule-id", defaultSeverity: "error", category: "security", description: "Brief.", check: () => [] },
    ];
    const rows = formatRulesList(rules).split("\n").filter(Boolean);
    assert.equal(rows.length, 3);
    const [, first, second] = rows;
    assert.ok(first && second);
    assert.ok(first.endsWith(longDescription));
    assert.equal(first.indexOf("warn"), second.indexOf("error"));
    assert.equal(first.indexOf("boundary"), second.indexOf("security"));
    assert.equal(first.indexOf(longDescription), second.indexOf("Brief."));
  });
});
