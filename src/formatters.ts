import { ALL_RULES } from "./rules/index.js";
import type { Finding, RuleDefinition, ScanResult, Severity } from "./types.js";
import { readPackageVersion } from "./version.js";

const COLORS = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
};

function severityBadge(severity: Severity, useColor: boolean): string {
  const label = severity.toUpperCase().padEnd(5);
  if (!useColor) return label;
  if (severity === "error") return `${COLORS.red}${COLORS.bold}${label}${COLORS.reset}`;
  if (severity === "warn") return `${COLORS.yellow}${COLORS.bold}${label}${COLORS.reset}`;
  return `${COLORS.cyan}${label}${COLORS.reset}`;
}

export function formatPretty(result: ScanResult, useColor: boolean): string {
  const lines: string[] = [];
  const paint = (code: string, text: string) => (useColor ? `${code}${text}${COLORS.reset}` : text);

  const grouped = new Map<string, Finding[]>();
  for (const f of result.findings) {
    let list = grouped.get(f.file);
    if (!list) {
      list = [];
      grouped.set(f.file, list);
    }
    list.push(f);
  }

  if (result.findings.length === 0) {
    lines.push(paint(COLORS.green + COLORS.bold, "✓ No issues found."));
  } else {
    for (const [file, items] of grouped) {
      lines.push("");
      lines.push(paint(COLORS.bold, file));
      for (const item of items) {
        const loc = `${item.line}:${item.column}`.padEnd(7);
        lines.push(
          `  ${paint(COLORS.dim, loc)} ${severityBadge(item.severity, useColor)} ${item.message} ${paint(COLORS.dim, `[${item.ruleId}]`)}`,
        );
        lines.push(`          ${paint(COLORS.dim, `↳ ${item.hint}`)}`);
      }
    }
  }

  const { filesScanned, routesFound, appDir, errors, warnings, infos, durationMs } = result.summary;
  lines.push("");
  lines.push(
    paint(
      COLORS.dim,
      `Scanned ${filesScanned} file(s), ${routesFound} route segment(s)` +
        (appDir ? ` in ${appDir}` : " (no App Router directory detected)") +
        ` in ${durationMs}ms.`,
    ),
  );
  lines.push(
    `Summary: ${paint(errors > 0 ? COLORS.red + COLORS.bold : COLORS.green, `${errors} error(s)`)}, ` +
      `${paint(warnings > 0 ? COLORS.yellow : COLORS.dim, `${warnings} warning(s)`)}, ` +
      `${paint(COLORS.cyan, `${infos} info(s)`)}.`,
  );

  return lines.join("\n");
}

export function formatJson(result: ScanResult): string {
  return JSON.stringify(result, null, 2);
}

const SARIF_LEVELS = { error: "error", warn: "warning", info: "note" } as const;

export function formatSarif(result: ScanResult): string {
  const rules = ALL_RULES.map((rule) => ({
    id: rule.id,
    shortDescription: { text: rule.description },
    defaultConfiguration: { level: SARIF_LEVELS[rule.defaultSeverity] },
  }));
  const results = result.findings.map((finding) => ({
    ruleId: finding.ruleId,
    level: SARIF_LEVELS[finding.severity],
    message: { text: finding.message },
    locations: [{
      physicalLocation: {
        artifactLocation: { uri: finding.file.split("/").map(encodeURIComponent).join("/") },
        region: { startLine: finding.line, startColumn: finding.column },
      },
    }],
  }));

  return JSON.stringify({
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: {
        driver: {
          name: "app-router-audit",
          version: readPackageVersion(),
          informationUri: "https://github.com/MikeiasYuri/app-router-audit",
          rules,
        },
      },
      results,
    }],
  }, null, 2);
}

export function formatCompact(result: ScanResult): string {
  return result.findings.map((f) =>
    `${f.file}:${f.line}:${f.column} ${f.severity} [${f.ruleId}] ${f.message}`.replace(/[\r\n]+/g, " "),
  ).join("\n");
}

function escapeGitHubAnnotation(value: string): string {
  return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

export function formatGitHub(result: ScanResult): string {
  const lines: string[] = [];
  for (const f of result.findings) {
    const level = f.severity === "error" ? "error" : f.severity === "warn" ? "warning" : "notice";
    const msg = escapeGitHubAnnotation(`${f.message} (${f.hint})`);
    lines.push(
      `::${level} file=${f.file},line=${f.line},col=${f.column},title=${f.ruleId}::${msg}`,
    );
  }
  return lines.join("\n");
}

export function formatRulesList(rules: RuleDefinition[]): string {
  const maxId = Math.max(...rules.map((r) => r.id.length));
  const lines: string[] = ["Available rules:", ""];
  for (const r of rules) {
    const id = r.id.padEnd(maxId + 2);
    const sev = r.defaultSeverity.padEnd(5);
    const cat = r.category.padEnd(11);
    lines.push(`  ${id} ${sev}  ${cat}  ${r.description}`);
  }
  return lines.join("\n");
}
