# app-router-audit

[![CI](https://github.com/MikeiasYuri/app-router-audit/actions/workflows/ci.yml/badge.svg)](https://github.com/MikeiasYuri/app-router-audit/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/app-router-audit.svg)](https://www.npmjs.com/package/app-router-audit)
[![npm downloads](https://img.shields.io/npm/dm/app-router-audit.svg)](https://www.npmjs.com/package/app-router-audit)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![good first issues](https://img.shields.io/github/issues/MikeiasYuri/app-router-audit/good%20first%20issue?color=7057ff&label=good%20first%20issues)](https://github.com/MikeiasYuri/app-router-audit/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)

Fast, zero-dependency static auditor for **Next.js App Router** projects.

Scans your source files directly (no `next build` required) to catch client/server boundary leaks, misplaced directives, invalid Server Action exports, risky `NEXT_PUBLIC_` variables, missing route boundaries, and performance pitfalls in milliseconds.

```bash
npx app-router-audit
```

```text
app-router-audit — 42 files, 8 routes (37ms)

src/components/checkout.tsx
  2:1  error  [client-server-only-import]  'use client' module transitively imports server-only package 'pg'
              chain: src/components/checkout.tsx -> src/lib/orders.ts -> src/lib/db.ts
              hint: Move server-only logic to a Server Component, Route Handler, or 'use server' action.

src/lib/env.ts
  3:24 error  [env-public-secret-name]     Environment variable 'NEXT_PUBLIC_API_SECRET' uses the NEXT_PUBLIC_ prefix.
              hint: Remove NEXT_PUBLIC_ and read this secret on the server only.

Summary: 2 errors, 0 warnings, 0 info
```

## Features

- **Zero runtime dependencies** — tiny install, fast `npx` startup, Node.js `>=20`.
- **Transitive client-boundary tracing** — follows local relative imports and `tsconfig.json` `paths` aliases (e.g. `@/*`) from `'use client'` entries, stops cleanly at `'use server'` RPC boundaries, and ignores `import type`.
- **CI-ready outputs** — `pretty` terminal output, structured `json`, `compact` `file:line:column` lines, `github` Actions workflow annotations, and `sarif` reports.
- **Inline suppressions & JSON config** — customize severities, disable rules, or extend server-only/client-only package lists.
- **Programmatic TypeScript API** — import `scanProject` directly in custom tooling or tests.

## Quick Start

```bash
# Run in the current Next.js project
npx app-router-audit

# Scan a specific folder and fail CI on warnings too
npx app-router-audit ./apps/web --fail-on warn

# JSON output
npx app-router-audit --format json

# One line per finding, errors only
npx app-router-audit --format compact --quiet

# GitHub Actions inline annotations
npx app-router-audit --format github --fail-on error

# Generate a SARIF report from the repository root
npx app-router-audit --format sarif --fail-on none > audit.sarif

# Generate a starter config file
npx app-router-audit --init

# List all rules
npx app-router-audit --list-rules
```

## Output Examples

### JSON

`--format json` prints the full scan result (`findings` plus a `summary`) as structured JSON, handy for scripts and dashboards:

```bash
npx app-router-audit --format json --fail-on none > audit.json
```

```json
{
  "findings": [
    {
      "ruleId": "route-img-element",
      "severity": "warn",
      "category": "performance",
      "file": "src/app/page.tsx",
      "line": 12,
      "column": 7,
      "message": "Raw <img> element in the App Router.",
      "hint": "Use <Image> from 'next/image' for automatic optimization."
    }
  ],
  "summary": {
    "filesScanned": 42,
    "routesFound": 8,
    "appDir": "src/app",
    "errors": 0,
    "warnings": 1,
    "infos": 0,
    "durationMs": 37
  }
}
```

### Compact

`--format compact` prints one `file:line:column severity [rule-id] message` line per finding, easy to grep or pipe into other tools:

```bash
npx app-router-audit --format compact
```

```text
src/app/page.tsx:12:7 warn [route-img-element] Raw <img> element in the App Router.
src/lib/env.ts:3:24 error [env-public-secret-name] Environment variable 'NEXT_PUBLIC_API_SECRET' uses the NEXT_PUBLIC_ prefix, which exposes its value to client bundles.
```

## Rules

| Rule ID | Default | Category | Description |
|---------|---------|----------|-------------|
| `client-directive-misplaced` | `error` | `boundary` | `'use client'` or `'use server'` appears after imports/statements instead of line 1 (inline `'use server'` inside a function body is allowed). |
| `client-server-only-import` | `error` | `boundary` | `'use client'` module directly or transitively imports a server-only package (`server-only`, `next/headers`, `next/cache`, `node:fs`, `pg`, etc.) and prints the import chain. |
| `client-metadata-export` | `error` | `boundary` | `'use client'` module exports `metadata`, `generateMetadata`, `viewport`, or `generateViewport`. |
| `route-error-boundary-missing-use-client` | `error` | `boundary` | App Router `error.*` file, or `global-error.*` at the app root, has no top-level `'use client'`. Error boundaries must be Client Components. |
| `use-server-non-async-export` | `error` | `boundary` | `'use server'` module exports non-async runtime values (constants, sync functions, classes). `export async function`, `export const fn = async () =>`, `type`, and `interface` are allowed. |
| `env-public-secret-name` | `error` | `security` | `NEXT_PUBLIC_*` variable name matches secret patterns (`SECRET`, `PASSWORD`, `PRIVATE_KEY`, `SERVICE_ROLE`, `DATABASE_URL`, `ACCESS_TOKEN`, etc.). Safe names like `PUBLISHABLE_KEY`, `ANON_KEY`, and `SITE_KEY` are ignored. |
| `route-and-page-conflict` | `error` | `routing` | A route segment directory contains both `page.*` and `route.*`. |
| `route-missing-root-layout` | `error` | `routing` | An App Router `page.*` has no layout in its segment or an ancestor segment. |
| `route-next-document-import` | `error` | `routing` | Runtime import of `next/document` under `app/` or `src/app/`. Define `<html>` and `<body>` in the root `layout.tsx`. Type-only imports are ignored. |
| `route-next-router-import` | `error` | `routing` | Runtime import of `next/router` under `app/` or `src/app/`. Use `useRouter`, `usePathname`, or `useSearchParams` from `next/navigation` in a Client Component. Type-only imports are ignored. |
| `route-use-server-file-directive` | `error` | `boundary` | App Router `page.*`, `layout.*`, or `route.*` file has a file-level `'use server'` directive. Use a dedicated Server Functions module or an inline directive. |
| `route-duplicate-dynamic-param` | `error` | `routing` | A route repeats a parameter name, e.g. `/[id]/sub/[id]`, or routes name the same dynamic segment differently, e.g. `/users/[id]` and `/users/[userId]/edit`. Across routes, groups are ignored and each segment kind is checked separately. |
| `client-root-entry` | `warn` | `performance` | `app/**/layout.*` or `app/**/page.*` declares `'use client'`, opting its subtree into client bundling. |
| `env-missing-from-example` | `warn` | `config` | `process.env.*` variable referenced in code is missing from the first readable configured example env file (such as `.env.sample`). |
| `route-meta-charset-tag` | `info` | `config` | Manual `<meta charSet>` tag; the Metadata API sets charset automatically. |
| `route-meta-viewport-tag` | `warn` | `config` | Manual viewport `<meta>` tag; use the `viewport` export or `generateViewport`. |
| `route-img-element` | `warn` | `performance` | Raw HTML `<img>` element detected instead of `next/image`. |
| `route-font-google-link` | `info` | `performance` | A JSX `<link>` under `app/` or `src/app/` points to `fonts.googleapis.com`. Consider `next/font/google`. |
| `route-script-tag-in-app` | `info` | `performance` | Raw `<script src>` under `app/` or `src/app/`; use `<Script>` from `next/script`. JSON-LD is ignored. |
| `route-internal-anchor-tag` | `info` | `performance` | Internal `<a href="/...">` under `app/` or `src/app/`; use `<Link>` from `next/link`. External, hash, `mailto:`, `target="_blank"`, and `download` links are ignored. |
| `route-next-head-import` | `warn` | `routing` | Runtime import of `next/head` under `app/` or `src/app/`; use `metadata` or `generateMetadata`. Type-only imports are ignored. |
| `client-unnecessary-directive` | `info` | `performance` | `'use client'` file has no detected hooks, browser globals, event handlers, class components, or known client-only imports. |
| `route-missing-error-boundary` | `info` | `resilience` | Route segment with `page.*` has no `error.tsx` in itself or any ancestor up to `app/`. |
| `route-missing-loading-boundary` | `info` | `resilience` | `async` default-export `page.*` has no `loading.tsx` in itself or any ancestor up to `app/`. |
| `route-global-error-missing-html-body` | `warn` | `resilience` | Root `global-error.*` is missing an `<html>` or `<body>` element. |
| `route-missing-not-found` | `info` | `resilience` | App Router project has `page.*` routes but no `not-found.tsx` at the app root (`app/` or `src/app/`). |
| `barrel-wildcard-reexport` | `info` | `performance` | Index barrel in any supported source extension (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`) contains 3+ `export * from` statements. |
| `route-missing-metadata` | `info` | `config` | Server Component `page.*` where neither the page nor any ancestor `layout.*` exports `metadata` or `generateMetadata`. |
| `route-metadata-conflict` | `error` | `routing` | App Router `page.*` or `layout.*` exports both `metadata` and `generateMetadata`, or both `viewport` and `generateViewport`. |
| `client-heavy-package-import` | `warn` | `performance` | `'use client'` module, or a file reachable from one, imports the root `lodash` or `moment` package. |
| `client-async-component` | `error` | `boundary` | `'use client'` module exports an `async` component (capitalized or `default` export). |
| `client-hooks-missing-use-client` | `error` | `boundary` | Server Component file, or a module it imports, imports a client-only hook from `react`, `react-dom`, or `next/navigation` (`useState`, `useEffect`, `useRouter`, etc.) without `'use client'`. Hook files that only `'use client'` modules import are allowed. |
| `route-api-missing-http-export` | `error` | `routing` | App Router `route.*` file exports no HTTP method handler (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`). |
| `route-lowercase-http-method` | `warn` | `routing` | App Router `route.*` file exports an HTTP method with the wrong casing, such as `get` or `Post`. |
| `route-metadata-in-route-handler` | `warn` | `routing` | App Router `route.*` file exports `metadata`, `generateMetadata`, or `viewport`, which have no effect in Route Handlers. |
| `client-route-segment-config` | `error` | `boundary` | `'use client'` App Router `page.*`, `layout.*`, or `route.*` file exports Next.js route segment config constants (`dynamic`, `revalidate`, `fetchCache`, `runtime`, `preferredRegion`, `maxDuration`, `dynamicParams`). |
| `route-missing-default-export` | `error` | `routing` | App Router `page.*`, `layout.*`, `loading.*`, `error.*`, or `not-found.*` file is missing a runtime default export. |
| `route-default-export-in-route-handler` | `warn` | `routing` | App Router `route.*` file has a runtime default export, which does not handle HTTP requests. |
| `env-server-in-client-module` | `warn` | `security` | `'use client'` module, or a file reachable from one, reads a `process.env.*` variable without the `NEXT_PUBLIC_` prefix, which is `undefined` in the browser. Names in `ignoreEnvNames` are skipped. |

## CLI Options

```text
Usage: app-router-audit [directory] [options]

Options:
  -f, --format <type>     Output format: pretty (default), json, github, compact, sarif
      --fail-on <level>   Exit code 1 threshold: error (default), warn, info, none
  -c, --config <path>     Path to JSON config file
  -o, --output <path>     Write results to a file instead of stdout
      --rule <id>         Run only the specified rule (repeatable or comma-separated)
      --ignore-rule <id>  Skip the specified rule (repeatable or comma-separated)
      --init              Create a starter app-router-audit.config.json and exit
      --list-rules        Print all available rules and exit
  -q, --quiet             Show only errors in pretty, github, and compact output
      --no-color          Disable ANSI colors in pretty output
  -v, -V, --version       Print version and exit
  -h, --help              Show this help message
```

Options that take a value also accept `--option=value` (for example, `--format=json`).

`--format compact` prints one `file:line:col severity [ruleId] message` line per
finding for quickfix lists and CI logs. It produces no output when there are no
findings to display. Use `--quiet` to print only errors; the exit code still
follows `--fail-on`.

`--output <path>` writes the results to a UTF-8 file instead of stdout, in any
format and without colors. Missing parent directories are created, an existing
file is replaced, and the file is empty when `compact` or `github` has nothing to
report. The path is relative to the current directory, not to the scanned one.

`--format sarif` writes a SARIF 2.1.0 report with file paths relative to the
directory being scanned. Scan from the repository root when uploading the
report to [GitHub code scanning](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support).

### Exit Codes

- `0` — Scan completed and stayed below the `--fail-on` threshold.
- `1` — One or more findings met or exceeded the `--fail-on` threshold.
- `2` — Invalid CLI flags, unknown rule IDs in `--rule` or `--ignore-rule`, unreadable config, missing target directory, or an `--output` file that cannot be written.

## Inline Suppressions

Suppress a finding on the next line:

```tsx
// app-router-audit-ignore-next-line route-img-element
<img src="data:image/svg+xml;base64,..." alt="" />
```

Suppress specific rules throughout a file by listing their IDs, separated by commas:

```ts
// app-router-audit-ignore-file route-img-element, client-unnecessary-directive
```

Use `*` to suppress all findings on the next line only:

```tsx
// app-router-audit-ignore-next-line *
<img src="/legacy-banner.png" alt="Legacy banner" />
```

Use the file directive with `*` to suppress all findings in the file:

```ts
// app-router-audit-ignore-file *
```

## Configuration

Run `npx app-router-audit --init` to generate a starter config. The auditor uses the first file it finds in the project root in this order: `app-router-audit.config.json`, `.app-router-auditrc.json`, `.app-router-auditrc`. All three files use JSON.

Omit `envExampleFiles` or set it to `[]` to keep the default list `['.env.example', '.env.sample', '.env.template']`. Set a non-empty array to use your own list.

```json
{
  "ignore": ["generated"],
  "rules": {
    "route-img-element": "error",
    "route-missing-error-boundary": "off"
  },
  "serverOnlyPackages": ["@acme/server-db"],
  "clientPackages": ["@acme/ui-charts"],
  "envExampleFiles": [],
  "ignoreEnvNames": ["VERCEL_URL"]
}
```

## GitHub Actions

### Reusable Action (Recommended)

Use the built-in composite action to get inline PR annotations with a single step:

```yaml
name: App Router Audit

on:
  pull_request:
  push:
    branches: [main]

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: MikeiasYuri/app-router-audit@main
        with:
          fail-on: error
          # Optional: pin a specific npm version (e.g. '0.6.0')
```

To also upload a SARIF 2.1.0 report to **GitHub Code Scanning** (even when findings fail the check):

```yaml
name: App Router Audit SARIF

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  security-events: write

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: MikeiasYuri/app-router-audit@main
        with:
          fail-on: error
          upload-sarif: true
```

<details>
<summary>All action inputs & outputs</summary>

| Input | Default | Description |
|-------|---------|-------------|
| `path` | `.` | Directory to scan |
| `format` | `github` | Output format (`pretty`, `json`, `github`, `compact`, `sarif`) |
| `fail-on` | `error` | Exit code 1 threshold (`error`, `warn`, `info`, `none`) |
| `config` | `""` | Path to custom JSON config file |
| `rule` | `""` | Comma-separated rule IDs to run exclusively |
| `ignore-rule` | `""` | Comma-separated rule IDs to skip |
| `quiet` | `false` | Show only errors in `pretty`, `github`, and `compact` output |
| `upload-sarif` | `false` | Generate and upload a SARIF report to GitHub Code Scanning |
| `sarif-file` | `app-router-audit.sarif` | SARIF file path when `upload-sarif` is `true` |
| `version` | `latest` | npm version or dist-tag of `app-router-audit` to run |
| `node-version` | `22` | Node.js version configured via `actions/setup-node` |

Outputs: `exit-code` and `sarif-file`.

</details>

### Manual `npx` Setup

If you prefer calling the CLI directly without the composite action:

```yaml
name: App Router Audit

on:
  pull_request:
  push:
    branches: [main]

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx app-router-audit --format github --fail-on error
```

To upload findings to GitHub code scanning as SARIF manually:

```yaml
name: App Router Audit SARIF

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  security-events: write

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx app-router-audit --format sarif --fail-on none > audit.sarif
      - uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: audit.sarif
```

## Programmatic API

```ts
import { scanProject } from "app-router-audit";

const result = scanProject({
  rootDir: process.cwd(),
  failOn: "error",
});

console.log(result.summary);
console.log(result.findings);
```

Use `onlyRules` to run only specific rules, or `ignoreRules` to run everything except specific rules. `formatSarif(result)` converts a scan result to SARIF:

```ts
import { formatSarif, scanProject } from "app-router-audit";

const filtered = scanProject({
  rootDir: process.cwd(),
  onlyRules: ["route-missing-loading-boundary", "route-missing-error-boundary"],
});

// Or run every rule except one:
const withoutImgRule = scanProject({
  rootDir: process.cwd(),
  ignoreRules: ["route-img-element"],
});

console.log(withoutImgRule.summary);
console.log(formatSarif(filtered));
```

## Design Trade-offs & Limitations

To stay **zero-dependency** and scan large repositories in milliseconds, `app-router-audit` uses a comment- and string-aware lexical scanner rather than a full TypeScript compiler AST. This covers the common App Router patterns accurately, including JSX apostrophes, template interpolations, `type`-only imports, and inline `'use server'` actions, while keeping maintenance simple. If you encounter a false positive or false negative, please open an issue with a minimal reproduction snippet!

## Troubleshooting

### Windows PowerShell / npx and CI logs

If the output contains ANSI color codes in PowerShell or CI logs, pass `--no-color`, or set `NO_COLOR=1` in the environment:

```powershell
$env:NO_COLOR = "1"
npx app-router-audit --fail-on warn
```

Or disable color for a single run on any platform:

```bash
npx app-router-audit --no-color --fail-on warn
```

`--fail-on warn` makes the command exit with code `1` when warnings are found, instead of only failing on errors (the default).

## Contributing

Contributions are welcome — especially new rules, edge-case fixtures, and false-positive fixes. Check the open [good first issues](https://github.com/MikeiasYuri/app-router-audit/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22) and see [CONTRIBUTING.md](./CONTRIBUTING.md) for the rule authoring guide.

## Contributors

Thanks to everyone who has contributed!

<a href="https://github.com/MikeiasYuri/app-router-audit/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=MikeiasYuri/app-router-audit" alt="Contributors" />
</a>

## License

[MIT](./LICENSE)
