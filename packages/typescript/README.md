# @archsafe/typescript

TypeScript Compiler API analyzer for ArchSafe. Reads one or more real
`tsconfig.json` projects and produces a symbol-level `SourceModel` +
`DependencyGraph` (from `@archsafe/core`) that the rule engine can
validate.

## Features

- **Real tsconfig.json resolution** (`ts.parseJsonConfigFileContent`) —
  `baseUrl`/`paths` aliases resolve exactly like the real build, instead
  of relying on hardcoded compiler options.
- **Multi-project / monorepo support**, two modes:
  - `projects: [tsconfig...]` — independent tsconfig projects (no build
    relationship between them), merged into one graph.
  - `solution: tsconfigPath` — a real TypeScript project-references
    solution (`"references": [...]`). Every referenced project is
    followed recursively and compiled as one merged `ts.Program`, with a
    synthesized `paths` alias so cross-package imports resolve to real
    source instead of a sibling package's built `.d.ts` output.
- **Symbol-level graph**: classes/interfaces/functions/types/enums as
  individual nodes (not files), with heritage clauses, constructor
  injection, and general type references resolved via the real
  `TypeChecker` — not string matching.
- **Accurate package attribution**: external package edges (`imports`)
  are attributed per identifier usage and per real module resolution
  (`ts.resolveModuleName`), so a path-aliased internal import is never
  mistaken for an external package.
- **Barrel-file re-exports** tracked per file, so a module's declared
  public API (`.public("index.ts")`) resolves transitively through
  re-exports instead of only the symbol's physical declaration site.
- **Line/column capture** on every symbol (`getLineAndCharacterOfPosition`),
  used by `@archsafe/cli`'s SARIF reporter for inline PR annotations.

## Installation

```bash
npm install @archsafe/typescript
```

## Key exports

| Export | Purpose |
|---|---|
| `analyze(options)` | Runs the analyzer, returns `{ source, graph, projectsAnalyzed }`. |
| `AnalyzeOptions` | `{ rootDir? \| projects? \| solution?, files?, workspaceRoot? }`. |
| `AnalyzeResult` | `{ source: SourceModel, graph: DependencyGraph, projectsAnalyzed: string[] }`. |

See the root [README](../../README.md) for the full rootDir/projects/solution
comparison and the monorepo examples under `example/`.
