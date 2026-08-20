# Security Policy

## Supported versions

ArchSafe is pre-1.0 (`0.1.x`) and not yet published to npm. Until a
`1.0` release, only the latest `0.1.x` version receives fixes — there's
no older line to backport to yet.

| Version | Supported |
|---|---|
| 0.1.x | ✅ |
| < 0.1.0 | ❌ |

## Reporting a vulnerability

**Please don't open a public GitHub issue for a security report.**

Use GitHub's private vulnerability reporting instead:
[github.com/khapu2906/archsafe/security/advisories/new](https://github.com/khapu2906/archsafe/security/advisories/new).
This opens a private advisory only the maintainer can see until it's
resolved and you agree to disclose it.

Include, if you can:
- the affected version and package (`@archsafe/core`, `@archsafe/typescript`, or `@archsafe/cli`)
- a minimal repro (a config + a couple of source files is usually enough)
- what you'd expect to happen vs. what actually happens

This is a solo-maintained, early-stage project — there's no formal SLA,
but security reports get priority over anything else in the backlog.
Expect an initial response within a few days.

## Scope

ArchSafe is a **static-analysis CLI**: it reads a config file and your
own TypeScript source/`tsconfig.json`, builds a dependency graph, and
validates it against rules you define. Things worth reporting:

- **Command injection** — `archsafe diff` shells out to `git` (via
  `execFileSync` with argument arrays, not string interpolation,
  specifically to avoid this). If you find an input that breaks that
  and reaches a real shell, that's a real bug.
- **Path traversal / arbitrary file access** beyond what a config's own
  `rootDir`/`projects`/`solution` fields legitimately point at.
- **Supply chain** — a compromised dependency, or `dist/` output that
  doesn't match its published source.

**Out of scope / expected by design, not a vulnerability report:**
- `archsafe.config.ts` executing arbitrary code — the config *is* code
  you (or your CI) already trust enough to run, no different from
  `webpack.config.js`, `vitest.config.ts`, or any other JS/TS config
  file convention. Treat it with the same trust boundary you'd give
  any other build-tool config in your repo.
- Running `archsafe` against a codebase you don't already trust the
  contents of — same caveat as running `tsc`, `eslint`, or any tool
  that parses your source.
