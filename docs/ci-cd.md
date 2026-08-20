# CI/CD integration

`archsafe`'s exit code alone (`0` pass, `1` violation(s), `2` config
error) is enough to fail a build step — nothing below is required just
to make CI red on a violation. Everything here is for **richer
reporting**: inline PR annotations, a "Tests" tab, and diffing against
a base branch so pre-existing debt doesn't block every PR.

## GitHub Actions

### Minimal — just fail the build

```yaml
name: Architecture
on: [pull_request, push]
jobs:
  archsafe:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: npm ci
      - run: npx archsafe --config archsafe.config.mts
```

### With SARIF → GitHub code scanning (inline PR annotations)

```yaml
      - run: npx archsafe --config archsafe.config.mts --format sarif > results.sarif
        continue-on-error: true # keep going so the SARIF still gets uploaded on a failing run
      - uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: results.sarif
      - run: npx archsafe --config archsafe.config.mts # the actual pass/fail gate
```

The three steps matter in this order: the first captures the report
even when `archsafe` itself exits non-zero (`continue-on-error`), the
second uploads it so violations show up as inline annotations on the
PR diff (Security tab → Code scanning alerts), and the third is what
actually fails the job — SARIF upload alone doesn't fail a build.

### With JUnit → a "Tests" tab

```yaml
      - run: npx archsafe --config archsafe.config.mts --format junit > archsafe.xml
        continue-on-error: true
      - uses: dorny/test-reporter@v1
        if: always()
        with:
          name: ArchSafe
          path: archsafe.xml
          reporter: java-junit
      - run: npx archsafe --config archsafe.config.mts
```

### PR diff — only fail on violations *this PR* introduces

```yaml
name: Architecture diff
on: pull_request
jobs:
  archsafe-diff:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # archsafe diff needs the base ref to actually exist locally
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: npm ci
      - run: npx archsafe diff --config archsafe.config.mts --base origin/${{ github.base_ref }} --format json
```

`fetch-depth: 0` is required — `actions/checkout`'s default shallow
clone won't have `origin/<base-branch>` available, and `archsafe diff`
needs a real, locally-resolvable git ref (see
[`README.md`'s CLI section](../README.md) for how it materializes the
base ref via `git worktree add --detach` into a throwaway temp dir).
Exit code is `1` only when `newViolations` is non-empty — a PR that
merely inherits pre-existing violations from `main` doesn't fail.

## GitLab CI

```yaml
architecture:
  image: node:20
  script:
    - npm ci
    - npx archsafe --config archsafe.config.mts --format junit > archsafe.xml || true
    - npx archsafe --config archsafe.config.mts
  artifacts:
    when: always
    reports:
      junit: archsafe.xml
```

`|| true` on the JUnit-producing step keeps the pipeline from failing
before the artifact is captured; the final plain `archsafe` invocation
is what actually gates the pipeline (GitLab's `reports: junit:` picks
up `archsafe.xml` and renders it in the merge request's Tests tab
regardless of which step "failed").

## Baseline — adopting ArchSafe into an existing codebase

If a first `archsafe --config archsafe.config.mts` run reports a wall
of pre-existing violations you don't want to fix in one PR, snapshot
them once and only gate on *new* ones from then on:

```bash
npx archsafe baseline --config archsafe.config.mts   # writes .archsafe-baseline.json — commit this
```

```yaml
      - run: npx archsafe --config archsafe.config.mts --baseline
```

`--baseline` fails only on violations *not* already in
`.archsafe-baseline.json`. This is a persistent, checked-in suppression
list (same violation set forever, until someone re-runs `archsafe
baseline`); `archsafe diff --base <ref>` above is the git-aware
alternative — it computes "new since this specific ref" live, with no
file to keep in sync.
