# Rules

Every rule constructor returns a plain `Rule` object; `validate(architecture,
source, graph, rules)` runs all of them and returns a `Violation[]`. This
page shows each rule with a minimal example and the **exact** violation
message it produces, so you know what to expect in `--format json`'s
`violations[].message` or the plain CLI report.

All examples assume:

```ts
const arch = architecture("My App")
  .layer("domain", "domain/**")
  .layer("application", "application/**")
  .layer("infrastructure", "infrastructure/**")
  .build();
```

## `allow` / `forbid`

```ts
import { allow, forbid } from "@archsafe/core";

const rules = [
  allow("application", "domain"),
  forbid("domain", "infrastructure"),
];
```

- `forbid(from, to)` always flags an edge from `from` into `to`,
  regardless of any `allow` rules:
  ```
  domain must not depend on infrastructure (domain/User.ts#User -> infrastructure/Db.ts#Db)
  ```
- `allow(from, to)` is **allow-list, not "also permit"**: the moment
  *any* `allow` rule names a scope as `from`, every edge out of that
  scope must match *some* `allow` rule, or it's flagged — even if
  nothing explicitly forbids it:
  ```
  No rule allows application -> infrastructure (application/CreateUser.ts#CreateUser -> infrastructure/Db.ts#Db)
  ```
  (This is why the [Quick Start](../README.md#quick-start)'s
  hand-rolled example pairs every layer with an explicit `allow` for
  every direction it's meant to use — `domain` never appears as an
  `allow` `from`, so it stays "no rule governs this scope" — fine as
  long as nothing else forbids it.)

## `forbidPackages`

```ts
import { forbidPackages } from "@archsafe/core";

const rules = [forbidPackages("domain", "pg", "redis", "drizzle-orm")];
```

Flags any of the named **npm packages** imported from a governed scope
— domain code depending directly on a database driver, for instance:

```
domain must not use package "pg" (domain/UserRepo.ts#UserRepo)
```

Attribution is per-identifier-usage, not per-file: importing `Pool`
from `"pg"` alongside an unrelated class in the same file only flags
the class that actually references `Pool`.

## `moduleBoundary`

```ts
import { moduleBoundary } from "@archsafe/core";

const rules = [moduleBoundary("identity")];
```

Enforces that nothing outside the `identity` module reaches into it
except through its declared `.public(...)` files:

```
Module boundary violation: presentation/UserController.ts#UserController reaches into identity outside its public API (src/modules/identity/domain/User.ts)
```

You almost never need this explicitly — any module that calls
`.public(...)` gets this enforced automatically. Use the explicit rule
only if you want the boundary checked without declaring a public API
(unusual).

## `classes().matching(...).mustResideIn(...)`

```ts
import { classes } from "@archsafe/core";

const rules = [classes().matching("*Controller").mustResideIn("presentation/**")];
```

Flags any symbol matching the selector that's declared outside the
required path — e.g. a `UserController` class that ended up in
`domain/` instead of `presentation/`:

```
UserController must reside in "presentation/**" but is in domain/UserController.ts
```

`classes()` restricts to `kind: "class"`; swap in `interfaces()`,
`functions()`, or `symbolsOfKind("enum")` for other kinds.
`.matching(namePattern)`, `.in(pathGlob)`, and `.decorated(namePattern)`
narrow further and can be combined; only `.mustResideIn(...)` is
required to produce the rule.

### `.decorated(...)`

Restrict the selector to symbols carrying a matching decorator —
matched against the decorator's *name* only, so the pattern doesn't
need to account for call arguments:

```ts
import { classes } from "@archsafe/core";

// matches both `@Controller` and `@Controller("users")`
const rules = [classes().decorated("Controller").mustResideIn("presentation/**")];
```

A class with no decorators, or a different one, is never checked by
this rule regardless of where it lives — `.decorated(...)` narrows
*which* symbols the rule even looks at, same as `.matching(...)`.

## `files().in(...).mustNotImport(...)`

```ts
import { files } from "@archsafe/core";

const rules = [files().in("domain/**").mustNotImport("infrastructure/**")];
```

File-level (not symbol-level) import check — flags a file under the
selector's path importing anything matching the target glob:

```
domain/UserService.ts must not import "infrastructure/**" (imports infrastructure/Db.ts)
```

## `noCycles`

```ts
import { noCycles } from "@archsafe/core";

const rules = [noCycles("layer")]; // "symbol" | "file" | "module" | "layer", default "module"
```

Detects circular dependencies at the chosen granularity:

```
Circular layer dependency: domain -> infrastructure -> domain
```

The four granularities are genuinely independent — a cross-file cycle
can exist with no single symbol-to-symbol 2-cycle (e.g. `A1 -> B1` in
one file and `B2 -> A2` in the other), so `noCycles("file")` and
`noCycles("symbol")` can disagree, and both are meaningful signals.
Pick the granularity that matches what you actually care about: `"layer"`
or `"module"` for architecture-level cycles, `"file"`/`"symbol"` for
finer-grained cycle hunting.

## `presetRules`

```ts
import { presetRules } from "@archsafe/core";

presetRules("clean");
```

expands to exactly:

```ts
[
  allow("presentation", "application"),
  allow("application", "domain"),
  allow("infrastructure", "domain"),
  forbid("domain", "application"),
  forbid("domain", "infrastructure"),
  forbid("domain", "presentation"),
  noCycles("layer"),
]
```

— pair with [`.preset("clean")`](concepts.md#presets) on the
architecture builder.
