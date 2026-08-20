# ArchSafe docs

- **[concepts.md](concepts.md)** — layers, modules (nesting, public API
  boundaries, barrel re-exports), presets, and how classification
  (which element does a file belong to?) actually works.
- **[rules.md](rules.md)** — every rule type (`allow`/`forbid`,
  `forbidPackages`, `moduleBoundary`, `mustResideIn`, `mustNotImport`,
  `noCycles`, `presetRules`), each with a minimal example and the exact
  violation message it produces.
- **[ci-cd.md](ci-cd.md)** — GitHub Actions (plain fail-the-build,
  SARIF → code scanning, JUnit → Tests tab, PR diff) and GitLab CI, plus
  adopting ArchSafe into an existing codebase via `baseline`.
- **[ai-agents.md](ai-agents.md)** — `archsafe agent-rules` turns your
  config into plain-English constraints an AI coding agent can read
  before it writes code, and `--write CLAUDE.md`/`AGENTS.md` keeps them
  in sync automatically.

For installation and a first working example, see the root
[README](../README.md#quick-start). For the full list of CLI flags and
config shape, see the root README's "What's implemented" section, or
[`@archsafe/cli`'s own README](../packages/cli/README.md).
