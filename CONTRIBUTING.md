# Contributing to app-router-audit

Thank you for helping improve `app-router-audit`! Because rules are isolated modules with zero runtime dependencies, adding a rule or fixing an edge case takes just a few minutes.

## Local Development

Requirements: Node.js `>=20`.

```bash
npm install
npm run typecheck
npm test
```

To run the CLI against another local Next.js project:

```bash
npm run build
node bin/app-router-audit.js /path/to/nextjs-project
```

## Adding a New Rule

1. Create `src/rules/<rule-id>.ts` exporting a `RuleDefinition` object with:
   - `id` (kebab-case, prefixed by area such as `client-`, `server-`, `route-`, `env-`, `barrel-`)
   - `defaultSeverity` (`error` | `warn` | `info`)
   - `category` (`boundary` | `security` | `config` | `routing` | `resilience` | `performance`)
   - `description` (one clear sentence)
   - `check(ctx, config)` returning `Finding[]`
2. Register the rule in `src/rules/index.ts`.
3. Add positive **and** negative (no false positive) test cases in `test/scanner.test.ts`.
4. Document the rule in `README.md`.

## Where Tests Go

Put a test in the file that matches the code it covers:

- `test/scanner.test.ts` for rules, inline suppressions, and `src/scanner.ts`
- `test/cli.test.ts` for flags, exit codes, and what the command prints
- `test/config.test.ts` for config files (`src/config.ts`)
- `test/formatters.test.ts` for the output formats (`src/formatters.ts`)
- `test/lexer.test.ts` for source parsing (`src/lexer.ts`)
- `test/resolver.test.ts` for alias and import resolution (`src/resolver.ts`)

## Guidelines for Good Rules

- **Prefer low false positives over broad guesses.** If a rule relies on heuristics, default to `warn` or `info` and explain clearly in `hint` when to suppress it.
- **Keep zero runtime dependencies.** Rely on Node built-ins and `src/lexer.ts` / `src/resolver.ts`.
- **Keep PRs focused.** One rule or fix per pull request makes review fast.
- Always run `npm run typecheck && npm test` before opening a PR.
