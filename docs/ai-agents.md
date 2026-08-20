# AI coding agents

An AI coding agent (Claude Code, Cursor, Copilot, ...) writing code in
your repo doesn't know your architecture boundaries unless something
tells it — otherwise it finds out the same way a human would: `archsafe`
fails in CI, after the code is already written. `archsafe agent-rules`
closes that gap by turning your `archsafe.config.mts` into a plain-English
block the agent can read *before* it writes anything.

## Usage

```bash
npx archsafe agent-rules --config archsafe.config.mts
```

prints:

```
## Architecture constraints (enforced by ArchSafe — "My App")

Layers/modules:
- domain (domain/**)
- application (application/**)
- infrastructure (infrastructure/**)
- presentation (presentation/**)

Rules:
- presentation may depend on application.
- application may depend on domain.
- infrastructure may depend on domain.
- domain must not depend on application.
- domain must not depend on infrastructure.
- domain must not depend on presentation.
- No circular dependencies allowed at layer granularity.

Before writing code that crosses these boundaries, verify with `npx archsafe --config archsafe.config.mts`.
```

Every rule type gets a plain-English sentence — see
[`rules.md`](rules.md) for exactly how each one is worded.

## Keeping CLAUDE.md/AGENTS.md in sync: `--write`

```bash
npx archsafe agent-rules --config archsafe.config.mts --write CLAUDE.md
```

Inserts the block between `<!-- archsafe:start -->` /
`<!-- archsafe:end -->` markers. Re-running it (e.g. after editing
`archsafe.config.mts`) replaces **only that block** — everything else
you've hand-written in `CLAUDE.md` is left untouched, and running it
twice in a row with no config changes produces byte-identical output
(safe to run in CI as a "docs are in sync" check, or in a pre-commit
hook).

If the target file doesn't exist yet, `--write` creates it with just
the block. If it exists with no markers yet, the block is appended
after your existing content.

## Why not just point the agent at `archsafe.config.mts` directly?

You can — the config is just TypeScript, an agent can read it. But
`agent-rules` gives a version that:

- reads as plain English, no need to understand the `@archsafe/core`
  builder API to know what it means
- is one command an agent (or a `postinstall`/pre-commit hook) can run
  to stay current, instead of everyone's CLAUDE.md drifting from the
  actual config over time
