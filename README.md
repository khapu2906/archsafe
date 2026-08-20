# ArchSafe (prototype)

Define your architecture as code, enforce it against real TypeScript
with the Compiler API, and fail CI when a layer/module boundary is
violated — with rich reports (SARIF, JUnit, HTML) and a git-aware PR
diff so pre-existing debt never blocks a build.

See [CHANGELOG.md](CHANGELOG.md) for what's shipped so far, grouped by package.

## Quick start

```bash
npm install -D @archsafe/cli @archsafe/core
```

Create `archsafe.config.mts` at the root of **your own project** — the
`.mts` extension (not `.ts`) matters if your project's `package.json`
doesn't already have `"type": "module"`: Node always treats `.mts` as
ESM regardless, so you don't have to convert your whole project to get
a `.ts`-based config working. (Already `"type": "module"`? `.ts` works
identically — `archsafe.config.ts` is what every example in this repo
uses.)

```ts
import { architecture, presetRules } from "@archsafe/core";

export default {
  // .preset("clean") adds domain/application/infrastructure/presentation
  // layers with the standard glob per layer — override any of them, e.g.
  // .preset("clean", { domain: "src/domain/**" })
  architecture: architecture("My App").preset("clean").build(),
  rules: presetRules("clean"),
  rootDir: "./src",
};
```

Run it:

```bash
npx archsafe --config archsafe.config.mts
```

```
ArchSafe

Architecture: My App

Source
──────────────────────────────────────────────────
Files:   42
Symbols: 118
Edges:   203

Violations
──────────────────────────────────────────────────
✓ none

Architecture check passed.
```

Wire it into CI: exit code is `1` on any violation (`0` on pass, `2` on
a config error), so `archsafe --config archsafe.config.mts` alone is
enough to fail a build. For richer output, `--format sarif` (GitHub
code scanning / inline PR annotations), `--format junit` (a "Tests" tab
in most CI systems), or `archsafe diff --base origin/main` (fail only
on violations the current PR actually introduces) — see the **CLI**
section under "What's implemented" below for the full list of formats,
or [`docs/ci-cd.md`](docs/ci-cd.md) for full, working GitHub
Actions/GitLab CI YAML.

Don't have layers named domain/application/infrastructure/presentation?
Skip the preset and define your own architecture instead:

```ts
import { architecture, allow, forbid } from "@archsafe/core";

export default {
  architecture: architecture("My App")
    .layer("api", "src/api/**")
    .layer("services", "src/services/**")
    .layer("db", "src/db/**")
    .build(),
  rules: [
    allow("api", "services"),
    allow("services", "db"),
    forbid("api", "db"), // routes must go through services, not straight to the DB layer
  ],
  rootDir: "./src",
};
```

See [`docs/rules.md`](docs/rules.md) for every rule type
(`forbidPackages`, `moduleBoundary`, `mustResideIn`, `mustNotImport`,
`noCycles`) with a working example and the exact violation message
each produces, and [`docs/concepts.md`](docs/concepts.md) for the full
layer/module/public-API/preset model.

## Layout

```
docs/           concepts, every rule type with examples, CI/CD recipes
                (see docs/home.md)

packages/
  core/         framework-agnostic model, graph, rules, rule engine
                (no dependency on TypeScript itself)
  typescript/   ts.Program-based analyzer: source files -> SourceModel + graph
  cli/          `archsafe` binary: loads archsafe.config.ts, runs
                analyze + validate, prints a report, supports baselines

example/
  src/          a tiny Clean-Architecture-shaped sample app, with one
                deliberate violation (domain -> infrastructure), using a
                tsconfig.json path alias (@domain/*) to prove alias
                resolution works
  tsconfig.json real compiler options (baseUrl + paths) — analyzer reads
                this instead of using hardcoded defaults
  archsafe.config.ts
                CLI config, rootDir mode (auto-discovers tsconfig.json)
  archsafe.config.projects.ts
                CLI config, explicit tsconfig-projects mode
  demo.ts       wires architecture + analyzer + validator programmatically
  test-module-boundary.ts
                synthetic test proving module public-API boundaries and
                nested modules are enforced
  monorepo/     two INDEPENDENT packages (own tsconfig.json each, no
                "references" between them) used by monorepo-demo.ts —
                proves one architecture + one rule can span separately
                compiled projects, correctly attributing a violation to
                only the package that actually has it
  solution/     a REAL TypeScript project-references setup: pkg-a's
                tsconfig has "references": [{ path: "../pkg-b" }] and
                each package has its own package.json. pkg-a imports
                pkg-b by package name (`@acme/pkg-b`), the way a real
                monorepo build graph resolves it. Includes both a
                correct usage (through pkg-b's public index.ts) and a
                deliberate violation (a deep import straight into
                pkg-b's infrastructure layer) — run via
                `archsafe --config solution/archsafe.config.ts`
```

## What's implemented

- **Architecture model**: `architecture().layer()` and nested
  `.module(name, path, m => m.layer(...).module(...))`, matching both the
  flat-chaining and nested-callback shapes from the design doc.
  - **Presets**: `.preset("clean")` adds the standard
    domain/application/infrastructure/presentation layer set (globs are
    overridable, e.g. `.preset("clean", { domain: "core/**" })`), and
    `presetRules("clean")` returns the matching allow/forbid/noCycles
    rule set — works at the architecture root or nested inside a
    `.module(...)`.
- **Source model**: symbol-level, not file-level — `File → Symbol
  (Class/Interface/Function/Type/Enum)`.
- **Dependency graph**: typed edges (`extends`, `implements`, `injects`,
  `dependsOn`, `imports`), external packages represented as `pkg:<name>`
  nodes.
- **Rule engine**:
  - `allow(from, to)` / `forbid(from, to)` — with allow() acting as a
    strict allow-list once any rule governs a given scope, matching the
    layered-architecture example in the doc.
  - `forbidPackages(scope, ...pkgs)`
  - `moduleBoundary(name)` — also auto-enforced for any module that
    declares `.public(...)`, even without an explicit rule.
  - `classes().matching(...).decorated(...).mustResideIn(...)`,
    `files().in(...).mustNotImport(...)` — `.decorated("Controller")`
    matches against the decorator's name only, so it matches both
    `@Controller` and `@Controller("users")`
  - `noCycles("symbol" | "file" | "module" | "layer")` — cycle detection
    via DFS over a grouped graph, at any of the four granularities from
    doc §21. Each granularity is genuinely independent: a cross-file
    cycle can exist with no single symbol-to-symbol 2-cycle (e.g. `A1 ->
    B1` and `B2 -> A2` in the same two files), so `noCycles("file")` and
    `noCycles("symbol")` can disagree, and both are meaningful signals.
- **TypeScript analyzer**:
  - Reads the project's **real tsconfig.json** (`ts.parseJsonConfigFileContent`)
    instead of hardcoded compiler options, so `baseUrl`/`paths` aliases
    resolve exactly like the real build. `example/monorepo-demo.ts`
    shows the previous hardcoded-options approach silently dropping an
    edge when an aliased import couldn't be resolved — a false negative
    where ArchSafe would report "pass" despite a real violation.
  - **Multi-project / monorepo support**, two modes depending on how the
    monorepo is actually wired:
    - `projects: [tsconfig...]` — several **independent** tsconfig
      projects (no build-graph relationship), each compiled with its own
      compilerOptions and merged into one graph using paths relative to
      a shared `workspaceRoot`. Good for unrelated apps that just share
      one architecture/rule set.
    - `solution: tsconfigPath` — a real **TypeScript project-references**
      solution (`"references": [...]`, `"composite": true`). Every
      referenced project is followed recursively and compiled as ONE
      merged `ts.Program`, with a synthesized `paths` alias (from each
      referenced package's `package.json` "name" to its source entry
      file) so that cross-package imports resolve to real source instead
      of to a sibling package's *built* `.d.ts` output. Without this,
      such an edge doesn't just go missing — the analyzer misclassifies
      it as an **external package** (`pkg:@acme/pkg-b`), which is a false
      negative for architecture rules *and* a false positive risk for
      `forbidPackages`. See `example/solution/`.
    - `example/monorepo-demo.ts` also demonstrates the earlier
      hardcoded-compiler-options bug: an aliased import silently dropped
      from the graph, `noCycles`/`forbid`/etc. reporting "pass" despite a
      real violation.
  - Resolves heritage clauses, constructor injection, and general type
    references via the real TypeChecker (not string matching). Package
    edges (`imports`) are attributed per identifier-usage and per real
    module resolution (`ts.resolveModuleName`), so a path-aliased
    internal import is never mistaken for an external package.
  - **Barrel-file re-exports** (`export { X } from "./y"`) are tracked
    per file (`SourceFile.reExports`) so a module's public-API boundary
    (`.public("index.ts")`) is resolved *transitively*: a symbol
    physically declared elsewhere but re-exported through the public
    entry file is correctly treated as reachable, instead of being
    false-flagged just because the checker resolves it back to its
    declaration site.
- **CLI** (`archsafe`):
  - `archsafe --config archsafe.config.ts` — check, exits 1 on violations
  - `archsafe --format json` — machine-readable report
  - `archsafe --format sarif` — SARIF 2.1.0, for GitHub code scanning /
    PR annotations. Results are anchored to the violating symbol's real
    line/column (captured by the analyzer via
    `getLineAndCharacterOfPosition`), so a violation shows up as an
    inline annotation on the exact declaration, not just a file-level
    comment.
  - `archsafe baseline` — snapshot current violations
  - `archsafe --baseline` — only fail on violations *not* in the baseline
    (for adopting ArchSafe into a legacy codebase without a big-bang fix)
  - `archsafe diff --base <git-ref>` — CI/PR diff: analyzes the current
    working tree *and* the base ref (materialized read-only via `git
    worktree add --detach` into a temp dir, cleaned up afterward) with
    the same architecture/rules, and reports only violations the PR
    actually introduces (`newViolations`) or resolves
    (`fixedViolations`) — pre-existing violations unrelated to the PR
    are neither flagged nor hidden as a side effect. Exits 1 only when
    there are new violations. `--format json` for the machine-readable
    form (e.g. to post as a PR comment).
  - `archsafe --format html` — self-contained HTML report (inline CSS,
    no external assets) for sharing as a CI artifact
  - `archsafe --format junit` — JUnit XML (one `<testsuite>` per rule
    kind, one failing `<testcase>` per violation), for CI systems that
    render a tests tab from it (GitHub Actions test reporters, GitLab,
    Jenkins)
  - `archsafe --format metrics` — per-element coupling/instability/
    abstractness table (Robert Martin's Ca/Ce/I/A) plus an overall
    architecture health score; `--format metrics-json` for the
    machine-readable form. A module with no files of its own (the normal
    case — only leaf layers carry a glob) has its numbers rolled up from
    all descendant layers, and edges between two elements inside the
    same module don't count as coupling for that module. Always exits 0
    — it's a diagnostic, not a gate.
  - `archsafe agent-rules --config archsafe.config.mts` — renders the
    architecture + rules as plain-English markdown for an AI coding
    agent to read before it writes code (not after `archsafe` fails in
    CI); `--write CLAUDE.md` upserts it between marker comments so
    re-running never duplicates or clobbers hand-written content. See
    [`docs/ai-agents.md`](docs/ai-agents.md).
  - config supports either `rootDir` (simple mode, auto-discovers
    tsconfig.json), `projects: [tsconfig...]` (independent projects), or
    `solution: tsconfigPath` (TS project references) — plus optional
    `workspaceRoot`

## Known limitation

`solution` mode resolves a referenced package to its source entry point
(`src/index.ts` by convention) via a synthesized path alias. If a
package's real entry point isn't discoverable that way (unconventional
layout, no `package.json`), its files are still included in the merged
Program, but cross-package imports by package name may not resolve —
same as if `solution` weren't used for that particular package.

## Tests

```bash
npm test
```

87 tests across `packages/core/test` (rule engine, graph cycle detection,
architecture builder, presets, metrics, glob matching), `packages/typescript/test`
(analyzer, using real temp-dir TypeScript fixtures compiled through the
actual Compiler API — no mocking), and `packages/cli/test` (JSON/SARIF/
HTML/JUnit/metrics report shape; `diff` against a real temp git repo with
actual `git worktree` commands; `loadConfig` against real temp-dir
config files — no mocking anywhere in that package either). Includes
regression tests for every real bug found during manual testing along
the way:

- package edges being attributed to every symbol in a file instead of
  the one that actually references the import
- `workspaceRoot` silently defaulting to the wrong directory when a
  tsconfig.json was auto-discovered, which made every architecture glob
  stop matching and every rule silently report "pass"
- cross-package imports resolving to a sibling package's built output
  instead of its source, invisibly turning an internal architecture edge
  into an opaque external-package edge
- a symbol re-exported through a module's public barrel file being
  false-flagged as a boundary violation because the checker resolves it
  back to its physical declaration site, not the barrel
- `archsafe diff` silently re-analyzing the current working tree
  *twice* instead of actually diffing against the base ref, on macOS:
  `git rev-parse --show-toplevel` resolves `/tmp` to `/private/tmp`,
  so computing the base worktree's config path via
  `path.relative(repoRoot, configDir)` produced a `../..`-laden path
  that walked straight back to the original (unresolved) `configDir` —
  fixed by resolving symlinks on both sides before diffing paths
- the published CLI (`dist/bin.js`, no `tsx` registered globally like
  the dev-only `bin/archsafe.mjs` script) couldn't load a real user's
  `archsafe.config.ts` at all — `Cannot use import statement outside a
  module` — since nothing was transpiling it anymore. Only surfaced by
  testing against an actual `npm pack`-installed tarball in a scratch
  project, not by running inside this monorepo (where the workspace
  root's own `tsx`/`"type": "module"` masked the gap). Fixed by having
  `loadConfig()` register `tsx` itself (a real dependency of
  `@archsafe/cli` now) only when the config file is TS.

## Run it

```bash
npm install
npm test                                # test suite (run this first)

# programmatic pipeline against the sample app
npx tsx example/demo.ts
npx tsx example/test-module-boundary.ts
npx tsx example/monorepo-demo.ts        # independent multi-project proof

# CLI
cd example
npx archsafe --config archsafe.config.ts              # rootDir mode
npx archsafe --config archsafe.config.projects.ts      # explicit projects mode
npx archsafe --config archsafe.config.ts --format json
npx archsafe --config archsafe.config.ts --format sarif
npx archsafe --config archsafe.config.ts --format html
npx archsafe --config archsafe.config.ts --format junit
npx archsafe --config archsafe.config.ts --format metrics
npx archsafe baseline --config archsafe.config.ts
npx archsafe --config archsafe.config.ts --baseline
npx archsafe diff --config archsafe.config.ts --base origin/main   # requires a git repo

cd solution
npx archsafe --config archsafe.config.ts               # project-references (solution) mode
```

## Build & publish

Each package builds independently with `tsup` (ESM + `.d.ts`), in
dependency order (`core` → `typescript` → `cli`, since `cli`'s dts build
needs `@archsafe/core`/`@archsafe/typescript` to already be resolvable):

```bash
npm run build     # builds all three packages' dist/
npm run clean     # rm -rf packages/*/dist
```

- `@archsafe/core`, `@archsafe/typescript`: library packages, `dist/index.js` + `dist/index.d.ts`.
- `@archsafe/cli`: **two** build entries from one `tsup.config.ts` — `dist/cli.js`
  (the library entry, exports `run()`, used by the tests and importable
  programmatically) and `dist/bin.js` (the actual `archsafe` executable,
  with a `#!/usr/bin/env node` banner injected by tsup). `package.json`'s
  `"bin"` points at `dist/bin.js`, **not** `bin/archsafe.mjs` — that file
  still exists for fast local dev (runs `src/cli.ts` directly through
  `tsx`, no build needed) but is excluded from what's published (`"files":
  ["dist"]` only), so end users never need `tsx`/TypeScript installed to
  run the CLI.
- Internal dependencies use real semver ranges (`^0.1.0`), not a
  `workspace:*` protocol — npm (unlike pnpm/yarn) doesn't rewrite that at
  publish time, and during local dev `npm workspaces` links the local
  package regardless, since the local version satisfies the range.

Every package's `repository`/`homepage`/`bugs` point at
[github.com/khapu2906/archsafe](https://github.com/khapu2906/archsafe).
`@archsafe/core`, `@archsafe/typescript`, `@archsafe/cli` are all
unclaimed on npm, and `LICENSE` (MIT) is in place — the only remaining
step before an actual `npm publish` is turning this local directory
into a git repo tracking that remote (`git init`, `git remote add
origin ...`, push), which hasn't happened yet.
