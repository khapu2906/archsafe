# @archsafe/cli

The `archsafe` command: loads an `archsafe.config.ts`, analyzes your
real TypeScript source with `@archsafe/typescript`, validates it
against your `@archsafe/core` rules, and reports the result — in CI or
locally.

## Installation

```bash
npm install -D @archsafe/cli
# or run without installing:
npx archsafe --config archsafe.config.ts
```

## Usage

```bash
archsafe --config archsafe.config.ts              # check, exits 1 on violations
archsafe --config archsafe.config.ts --format json
archsafe --config archsafe.config.ts --format sarif    # GitHub code scanning / inline PR annotations
archsafe --config archsafe.config.ts --format html
archsafe --config archsafe.config.ts --format junit
archsafe --config archsafe.config.ts --format metrics  # coupling/instability/score
archsafe baseline --config archsafe.config.ts          # snapshot current violations
archsafe --config archsafe.config.ts --baseline        # fail only on violations not in the baseline
archsafe diff --config archsafe.config.ts --base origin/main   # CI/PR diff (requires a git repo)
```

A config file exports `{ architecture, rules }` plus one of `rootDir`
(simple mode), `projects` (independent tsconfig projects), or `solution`
(TypeScript project references) — see the root
[README](../../README.md#whats-implemented) for the full config shape
and every `--format`'s exact output.

## Programmatic use

```ts
import { run } from "@archsafe/cli";

const exitCode = await run(["--config", "archsafe.config.ts", "--format", "json"]);
```

## Key exports

| Export | Purpose |
|---|---|
| `run(argv)` | Runs the CLI programmatically, returns the process exit code. |

The published package ships a prebuilt `dist/bin.js` as the `archsafe`
executable — no TypeScript or `tsx` runtime dependency needed to run it.
