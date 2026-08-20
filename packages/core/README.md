# @archsafe/core

Framework-agnostic architecture model, dependency graph, and rule engine
for ArchSafe. Has no dependency on TypeScript or any specific analyzer —
it operates purely on the `SourceModel`/`DependencyGraph` shapes, which
`@archsafe/typescript` (or any other analyzer that produces the same
shapes) feeds it.

## Features

- **Architecture model**: `architecture(name).layer(name, glob)` and
  nested `.module(name, basePath, m => m.layer(...).module(...))`, plus
  `.public(...paths)` to declare a module's enforced public API.
- **Presets**: `.preset("clean")` adds the standard
  domain/application/infrastructure/presentation layer set (globs
  overridable); `presetRules("clean")` returns the matching
  allow/forbid/noCycles rules.
- **Rule engine**: `allow`/`forbid`, `forbidPackages`, `moduleBoundary`,
  `classes().matching(...).mustResideIn(...)`,
  `files().in(...).mustNotImport(...)`, and
  `noCycles("symbol" | "file" | "module" | "layer")` cycle detection.
- **Dependency graph**: typed edges (`extends`, `implements`, `injects`,
  `dependsOn`, `imports`, ...), external packages represented as
  `pkg:<name>` nodes, `findCycles()` over an arbitrary grouping.
- **Metrics**: `computeMetrics()` — per-element afferent/efferent
  coupling, instability, abstractness, and distance from the main
  sequence (Robert Martin), plus an overall architecture score. Modules
  roll up metrics from their descendant layers automatically.

## Installation

```bash
npm install @archsafe/core
```

## Key exports

| Export | Purpose |
|---|---|
| `architecture`, `ArchitectureBuilder`, `ModuleBuilder` | Fluent architecture definition. |
| `presetLayers`, `presetRules` | Canned layer sets + matching rule sets (e.g. `"clean"`). |
| `allow`, `forbid`, `forbidPackages`, `moduleBoundary`, `noCycles`, `classes`, `files` | Rule constructors. |
| `validate(architecture, source, graph, rules)` | Runs all rules, returns `Violation[]`. |
| `computeMetrics(architecture, source, graph)` | Per-element coupling/instability/score. |
| `DependencyGraph` | Typed-edge graph with cycle detection. |
| `classify(architecture, source)` | Maps every file/symbol to its architecture element. |
| `walkElements`, `findElement`, `elementBasePath` | Architecture tree traversal helpers. |

This package only defines the model and rules — it doesn't read any
source code itself. See the root [README](../../README.md) for how it
fits together with `@archsafe/typescript` and `@archsafe/cli`.
