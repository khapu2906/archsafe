# Changelog

All notable changes across the `archsafe` packages. Grouped by package; format loosely follows [Keep a Changelog](https://keepachangelog.com/). Nothing has been published to npm yet — everything below is pre-`0.1.0` release history.

## 0.1.1 — 2026-11-07 (`@archsafe/core`, `@archsafe/typescript`, `@archsafe/cli`)

**Fixed**
- `@archsafe/typescript`: value usages of internal symbols (`new Db()`, `connect()`, `pool.size`, ...) now produce `creates` / `calls` / `references` edges. Previously only type-position references did, so `forbid` / `allow` silently missed real runtime dependencies.
- `@archsafe/typescript`: top-level `const` / `let` / `var` declarations are now symbols (`kind: "variable"`), so code in e.g. `export const start = () => connect()` is analyzed.
- `@archsafe/core` + `@archsafe/typescript`: `files().in(...).mustNotImport(...)` now catches internal imports. The analyzer records every resolved internal import per file (`SourceFile.imports` — relative, path-aliased, `import type`, side-effect and re-exports), and the validator checks it. Previously the rule only looked at `imports` graph edges, which the analyzer only emitted for external packages, so it never fired on real code.

## 2026-08-20

### `@archsafe/core` 0.1.0

**Added**
- Architecture model: `architecture(name).layer(name, glob)` and nested `.module(name, basePath, m => m.layer(...).module(...))`, `.public(...paths)` to declare a module's enforced boundary.
- Presets: `.preset("clean")` (domain/application/infrastructure/presentation, globs overridable) + `presetRules("clean")` for the matching allow/forbid/noCycles set — works at the root or nested inside a `.module(...)`.
- Rule engine: `allow`/`forbid` (allow-list once any rule governs a scope), `forbidPackages`, `moduleBoundary` (auto-enforced for any module declaring `.public(...)`), `classes()`/`interfaces()`/`functions()`/`symbolsOfKind()` selectors with `.matching()`/`.in()`/`.decorated()` → `.mustResideIn(...)`, `files().in(...).mustNotImport(...)`, `noCycles("symbol" | "file" | "module" | "layer")`.
- `.decorated(namePattern)` selector — matches against a decorator's name only (`"Controller"` matches both `@Controller` and `@Controller("users")`), so call-argument syntax doesn't need to be accounted for in the pattern.
- Dependency graph (`DependencyGraph`): typed edges (`extends`, `implements`, `injects`, `dependsOn`, `imports`, ...), external packages as `pkg:<name>` nodes, `findCycles()` over an arbitrary grouping.
- `computeMetrics()`: per-element afferent/efferent coupling, instability, abstractness, and distance from Robert Martin's main sequence, plus an overall architecture health score. Modules with no files of their own roll up metrics from descendant layers automatically.
- `classify()`: maps every file (and by inheritance every symbol) to its most-specific-matching architecture element.

### `@archsafe/typescript` 0.1.0

**Added**
- `analyze(options)`: reads real `tsconfig.json` (`ts.parseJsonConfigFileContent`) instead of hardcoded compiler options, so `baseUrl`/`paths` aliases resolve exactly like the real build.
- Multi-project support: `projects: [tsconfig...]` (independent projects, no build relationship) and `solution: tsconfigPath` (real TS project-references — every referenced project compiled as one merged `ts.Program`, with a synthesized `paths` alias so cross-package imports resolve to real source instead of a sibling's built `.d.ts`).
- Symbol-level graph via the real `TypeChecker`: heritage clauses (`extends`/`implements`), constructor injection, general type references — not string matching.
- Package edges (`imports`) attributed per identifier usage and per real module resolution (`ts.resolveModuleName`), so a path-aliased internal import is never mistaken for an external package.
- Barrel-file re-export tracking (`SourceFile.reExports`), so a module's public API (`.public("index.ts")`) resolves transitively through barrels instead of only a symbol's physical declaration site.
- 1-indexed `line`/`column` captured per symbol (`getLineAndCharacterOfPosition`), for SARIF/editor annotations.

### `@archsafe/cli` 0.1.0

**Added**
- `archsafe --config archsafe.config.ts` (or `.mts`) — check, exits `1` on violations, `2` on config error.
- Report formats: `--format json`, `--format sarif` (SARIF 2.1.0, GitHub code scanning / inline PR annotations, anchored to the violating symbol's real line/column), `--format html` (self-contained, no external assets), `--format junit` (one `<testsuite>` per rule kind).
- `--format metrics` / `--format metrics-json` — the `computeMetrics()` table/JSON; always exits `0` (diagnostic, not a gate).
- `archsafe baseline` / `--baseline` — snapshot current violations to `.archsafe-baseline.json`, then fail only on violations not already in it (adopting ArchSafe into a legacy codebase without a big-bang fix).
- `archsafe diff --base <git-ref>` — materializes the base ref read-only via `git worktree add --detach` into a temp dir, analyzes both sides with the same architecture/rules, and reports only violations the current PR introduces or resolves.
- `archsafe agent-rules --config <path> [--write <file>]` — renders the architecture + rules as plain-English markdown for an AI coding agent to read before writing code; `--write` upserts the block between `<!-- archsafe:start -->`/`<!-- archsafe:end -->` markers, idempotent on repeated runs, leaving hand-written content in the target file untouched.
- Published as prebuilt `dist/` (`tsup`, ESM + `.d.ts`). `package.json`'s `"bin"` points at the compiled `dist/bin.js` — no `tsx`/TypeScript needed at runtime to run the CLI itself. `tsx` remains a real dependency solely to transpile a user's own `.ts`/`.mts`/`.cts` config file on demand (`loadConfig()` registers it only when the config's extension needs it).

**Fixed** (regressions caught during development, each with a regression test)
- Package edges being attributed to every symbol in a file instead of the one that actually references the import.
- `workspaceRoot` silently defaulting to the wrong directory when a `tsconfig.json` was auto-discovered further up the tree, which made every architecture glob stop matching and every rule silently report "pass".
- Cross-package imports (`solution` mode) resolving to a sibling package's built output instead of its source, turning an internal architecture edge into an opaque external-package edge.
- A symbol re-exported through a module's public barrel file being false-flagged as a boundary violation because the checker resolves it back to its physical declaration site, not the barrel.
- `archsafe diff` silently re-analyzing the current working tree *twice* instead of diffing against the base ref, on macOS: `git rev-parse --show-toplevel` resolves `/tmp` to `/private/tmp`, and the unresolved `configDir` produced a `../..`-laden relative path that walked straight back to itself. Fixed by resolving symlinks on both sides before diffing paths.
- The published CLI (`dist/bin.js`, no `tsx` registered globally) couldn't load a real user's `.ts` config at all (`Cannot use import statement outside a module`) — only surfaced by testing an actual `npm pack`-installed tarball in a scratch project, not by running inside this monorepo. Fixed by having `loadConfig()` register `tsx` itself when the config file needs transpiling.
- Default `baselinePath` corrupted to `".archsafe-baselineon"` — an automated import-extension cleanup pass had stripped the substring `".js"` wherever it appeared, including inside the unrelated `".json"` (`"json"` = `"js"` + `"on"`). Fixed back to `".archsafe-baseline.json"`.

## Project-wide

- Renamed from `archguard` to `archsafe` (npm scope, CLI command, all docs/code) — `@archguard/cli` turned out to already be published by an unrelated, pre-existing "ArchGuard" project; `@archguard/core`/`@archguard/typescript` were free but sharing the scope risked confusion regardless.
- `docs/` — a Docsify site (`concepts.md`, `rules.md`, `ci-cd.md`, `ai-agents.md`), zero build step, deployable to Vercel as static files.
- `LICENSE` (MIT); `repository`/`homepage`/`bugs` added to every package, pointing at `github.com/khapu2906/archsafe`.
