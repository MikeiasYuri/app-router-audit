# Changelog

All notable changes to this project will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.5.0] - 2026-12-24

### Added

- `--format sarif` CLI output format (`formatSarif`) emitting SARIF 2.1.0 reports with URI-encoded artifact paths and full rule metadata for GitHub Code Scanning. Contributed by [@ShahadatTest](https://github.com/ShahadatTest) in [#86](https://github.com/MikeiasYuri/app-router-audit/pull/86).
- New `route-use-server-file-directive` rule (`error`, `boundary`): flags file-level `'use server'` directives in App Router `page.*`, `layout.*`, and `route.*` entries. Contributed by [@ShahadatTest](https://github.com/ShahadatTest) in [#87](https://github.com/MikeiasYuri/app-router-audit/pull/87).
- New `route-global-error-missing-html-body` rule (`warn`, `resilience`): warns when root `global-error.*` omits `<html>` or `<body>` elements. Contributed by [@ShahadatTest](https://github.com/ShahadatTest) in [#84](https://github.com/MikeiasYuri/app-router-audit/pull/84).
- New `route-metadata-conflict` rule (`error`, `routing`): flags `page.*` or `layout.*` files exporting both static and dynamic `metadata`/`generateMetadata` or `viewport`/`generateViewport`. Contributed by [@ShahadatTest](https://github.com/ShahadatTest) in [#83](https://github.com/MikeiasYuri/app-router-audit/pull/83).
- New `route-lowercase-http-method` rule (`warn`, `routing`): warns on mis-cased HTTP method exports (e.g. `get`, `Post`) in App Router `route.*` files. Contributed by [@ShahadatTest](https://github.com/ShahadatTest) in [#81](https://github.com/MikeiasYuri/app-router-audit/pull/81).
- Extended `route-missing-default-export` to also check `loading.*`, `error.*`, and `not-found.*` App Router files. Contributed by [@MhDTam](https://github.com/MhDTam) in [#73](https://github.com/MikeiasYuri/app-router-audit/pull/73).
- Documentation for config file discovery and defaults in `README.md` ([@ShahadatTest](https://github.com/ShahadatTest), [#64](https://github.com/MikeiasYuri/app-router-audit/pull/64)) and exit code `2` for unknown rule IDs plus test file layout in `CONTRIBUTING.md` ([@MhDTam](https://github.com/MhDTam), [#80](https://github.com/MikeiasYuri/app-router-audit/pull/80)).
- Expanded automated test coverage: resolver unit tests (`test/resolver.test.ts`, [@Sabdikay](https://github.com/Sabdikay), [#70](https://github.com/MikeiasYuri/app-router-audit/pull/70)), `env-public-secret-name` patterns and deduplication ([@Sabdikay](https://github.com/Sabdikay), [#65](https://github.com/MikeiasYuri/app-router-audit/pull/65)), and CLI `NO_COLOR`, `--config` errors, and missing rule IDs ([@MhDTam](https://github.com/MhDTam), [#79](https://github.com/MikeiasYuri/app-router-audit/pull/79)).

### Fixed

- Fail with exit code `2` when `--rule` or `--ignore-rule` specifies an unknown rule ID. Contributed by [@haseemajaz](https://github.com/haseemajaz) in [#63](https://github.com/MikeiasYuri/app-router-audit/pull/63).
- Match exact `tsconfig.json`/`jsconfig.json` path aliases only on full specifier equality. Contributed by [@MarioZhang420](https://github.com/MarioZhang420) in [#62](https://github.com/MikeiasYuri/app-router-audit/pull/62).
- Report the actual example env file read (e.g. `.env.sample`) in `env-missing-from-example` findings. Contributed by [@GodBoii](https://github.com/GodBoii) in [#71](https://github.com/MikeiasYuri/app-router-audit/pull/71).
- Recognize `.cts` and `.cjs` index barrel files in `barrel-wildcard-reexport`. Contributed by [@GodBoii](https://github.com/GodBoii) in [#72](https://github.com/MikeiasYuri/app-router-audit/pull/72).
- Accept `*` wildcard in inline suppression comments (`app-router-audit-ignore-file *` and `app-router-audit-ignore-next-line *`) with multi-rule suppression tests. Contributed by [@MhDTam](https://github.com/MhDTam) in [#78](https://github.com/MikeiasYuri/app-router-audit/pull/78).

## [0.4.1] - 2026-12-23

### Added

- CLI value-taking options now accept equals-separated syntax (`--option=value`, e.g. `--format=json`, `-f=compact`, `-c=path`). Contributed by [@senarais](https://github.com/senarais) in [#44](https://github.com/MikeiasYuri/app-router-audit/pull/44).
- Include `envExampleFiles: []` in the `--init` starter config so all config keys are discoverable (empty arrays keep the defaults). Contributed by [@zawarudo-coder](https://github.com/zawarudo-coder) in [#58](https://github.com/MikeiasYuri/app-router-audit/pull/58).
- Document `compact` output and `--quiet` in `README.md`, and note `--option=value` syntax in CLI `--help`. Contributed by [@zawarudo-coder](https://github.com/zawarudo-coder) in [#57](https://github.com/MikeiasYuri/app-router-audit/pull/57).
- Unit tests covering `formatPretty`, `formatJson`, `formatCompact`, `formatGitHub`, and `formatRulesList` output contracts in `test/formatters.test.ts`. Contributed by [@Sabdikay](https://github.com/Sabdikay) in [#43](https://github.com/MikeiasYuri/app-router-audit/pull/43).

### Fixed

- Recognize `.mts`, `.cts`, `.mjs`, and `.cjs` route files in `buildRoutes()` using `path.posix.parse()`, while keeping dotted filenames such as `page.test.mjs` out of the route map. Contributed by [@Smit2192](https://github.com/Smit2192) in [#56](https://github.com/MikeiasYuri/app-router-audit/pull/56).
- Track `isDefault: true` on `ExportInfo` for all default export forms (including named default functions and classes) while preserving the exported name. Contributed by [@Nurik0016](https://github.com/Nurik0016) in [#37](https://github.com/MikeiasYuri/app-router-audit/pull/37).

## [0.4.0] - 2026-12-22

### Added

- New `route-missing-default-export` rule (`error`, `routing`): detects App Router `page.*` and `layout.*` files missing a runtime default export (handles named default exports and ignores comments). Contributed by [@olaf6630](https://github.com/olaf6630) in [#25](https://github.com/MikeiasYuri/app-router-audit/pull/25).
- New `client-route-segment-config` rule (`error`, `boundary`): flags `'use client'` App Router files (`page.*`, `layout.*`, `route.*`) exporting Next.js route segment config constants. Contributed by [@olaf6630](https://github.com/olaf6630) in [#26](https://github.com/MikeiasYuri/app-router-audit/pull/26).
- New `route-metadata-in-route-handler` rule (`warn`, `routing`): flags App Router `route.*` files exporting `metadata`, `generateMetadata`, or `viewport`. Contributed by [@olaf6630](https://github.com/olaf6630) in [#27](https://github.com/MikeiasYuri/app-router-audit/pull/27).
- `--quiet` (`-q`) CLI flag to print only `error` findings while preserving summaries and `--fail-on` exit codes. Contributed by [@olaf6630](https://github.com/olaf6630) in [#24](https://github.com/MikeiasYuri/app-router-audit/pull/24).
- `--format compact` (`-f compact`) CLI output format printing one single-line entry per finding (strips newlines, respects `--quiet`, emits nothing when empty). Contributed by [@Eljees](https://github.com/Eljees) in [#36](https://github.com/MikeiasYuri/app-router-audit/pull/36).
- Added 10 strictly Node-only `node:*` builtins (`node:os`, `node:http`, `node:https`, `node:zlib`, `node:async_hooks`, `node:v8`, `node:vm`, `node:module`, `node:perf_hooks`, `node:diagnostics_channel`) to `DEFAULT_SERVER_ONLY_PACKAGES`. Contributed by [@Song-d-s](https://github.com/Song-d-s) in [#35](https://github.com/MikeiasYuri/app-router-audit/pull/35).
- Unit test suite for `loadConfig` in `test/config.test.ts`. Contributed by [@olaf6630](https://github.com/olaf6630) in [#23](https://github.com/MikeiasYuri/app-router-audit/pull/23).

### Fixed

- Ignored `export type` and `export interface` HTTP method names in `route-api-missing-http-export`. Contributed by [@olaf6630](https://github.com/olaf6630) in [#22](https://github.com/MikeiasYuri/app-router-audit/pull/22).

## [0.3.0] - 2026-12-22

### Added

- `--init` CLI flag to generate a starter `app-router-audit.config.json` (uses `flag: "wx"` so existing files are never overwritten). Contributed by [@brevitywithorion](https://github.com/brevitywithorion) in [#9](https://github.com/MikeiasYuri/app-router-audit/pull/9).
- New `route-api-missing-http-export` rule (`error`, `routing`): detects App Router `route.*` files exporting no HTTP method handler. Contributed by [@brevitywithorion](https://github.com/brevitywithorion) in [#10](https://github.com/MikeiasYuri/app-router-audit/pull/10).
- New `client-async-component` rule (`error`, `boundary`): detects `async` components exported from `'use client'` modules. Contributed by [@brevitywithorion](https://github.com/brevitywithorion) in [#11](https://github.com/MikeiasYuri/app-router-audit/pull/11).
- New `client-heavy-package-import` rule (`warn`, `performance`): warns when a `'use client'` module (directly or transitively) imports the root `lodash` or `moment` entry. Contributed by [@brevitywithorion](https://github.com/brevitywithorion) in [#12](https://github.com/MikeiasYuri/app-router-audit/pull/12).
- New `route-missing-metadata` rule (`info`, `config`): reports Server Component `page.*` files where neither the page nor any ancestor `layout.*` exports `metadata` or `generateMetadata`. Contributed by [@brevitywithorion](https://github.com/brevitywithorion) in [#13](https://github.com/MikeiasYuri/app-router-audit/pull/13).
- New `route-duplicate-dynamic-param` rule (`error`, `routing`): detects conflicting dynamic segment parameter names at the same URL prefix (ignoring route groups, parallel slots, and private folders). Contributed by [@Eljees](https://github.com/Eljees) in [#14](https://github.com/MikeiasYuri/app-router-audit/pull/14).

### Fixed

- Restored `route-missing-metadata` unit tests in `test/scanner.test.ts` that were dropped during conflict resolution on [#13](https://github.com/MikeiasYuri/app-router-audit/pull/13).

## [0.2.0] - 2026-12-21

### Added

- New `route-missing-not-found` rule (`info`, `resilience`): reports App Router projects with `page.*` routes that lack a root `not-found.tsx`/`not-found.jsx` (skips API-only apps without page routes and projects with no App Router directory). Contributed by [@sapeya-dev](https://github.com/sapeya-dev) in [#4](https://github.com/MikeiasYuri/app-router-audit/pull/4).
- Track `notFoundFile` on `RouteEntry` in `src/types.ts` and `buildRoutes()` in `src/scanner.ts`.

## [0.1.1] - 2026-12-20

### Fixed

- Automatically skip simple directory/path entries listed in `.gitignore`, minified `*.min.(m|c)js` files, and custom Next.js build output directories (detected via `BUILD_ID`, `server/`, and `static/`).
- Ignore internal Next.js runtime environment prefixes (`NEXT_PRIVATE_`, `NEXT_OTEL_`, `__NEXT_`) in `env-missing-from-example`.
- Significantly faster scans on projects with custom build output directories.

## [0.1.0] - 2026-12-20

### Added

- Zero-dependency static scanner and programmatic TypeScript API (`scanProject`, `ALL_RULES`, `parseSourceFile`).
- Transitive `'use client'` boundary graph with `tsconfig.json` `paths` alias support, `type`-only import filtering, and `'use server'` RPC boundary termination.
- Initial 13 rules covering boundaries, security, config, routing, resilience, and performance.
- CLI with `pretty`, `json`, and `github` output formats, `--fail-on`, `--rule`, `--ignore-rule`, `--list-rules`, and `--config`.
- Inline suppression comments (`app-router-audit-ignore-next-line` and `app-router-audit-ignore-file`).
- Automated test suite using `node:test` and GitHub Actions CI workflow.
