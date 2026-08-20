# Concepts

ArchSafe has three separate models that compose together: the
**architecture** (what does code belong to?), the **source model** (what
does the code actually look like?), and **rules** (what's allowed to
depend on what?). This page covers the first one in depth — layers,
modules, and presets.

## Layer

A layer is a leaf unit matched by a glob, relative to its parent's base
path:

```ts
import { architecture } from "@archsafe/core";

const arch = architecture("My App")
  .layer("domain", "domain/**")
  .layer("application", "application/**")
  .build();
```

`"domain/**"` matches every file under `domain/` (any depth) relative
to the architecture root. Glob rules:

- `**` matches any depth (including zero directories)
- `*` matches exactly one path segment
- everything else must match literally (no partial/prefix match — a
  glob has to match the whole path)

## Module

A module is a composite unit — it can contain nested layers *and*
nested modules, and it can declare an enforced public API:

```ts
const arch = architecture("My App")
  .module("identity", "src/modules/identity", (m) =>
    m
      .layer("domain", "domain/**")
      .layer("application", "application/**")
      .public("index.ts") // only files re-exported through index.ts are reachable from outside
  )
  .module("order", "src/modules/order", (m) => m.layer("domain", "domain/**"))
  .build();
```

- `basePath` (`"src/modules/identity"`) is where the module's own
  children's globs are resolved *relative to* — a nested `.layer("domain",
  "domain/**")` inside it actually matches
  `src/modules/identity/domain/**`.
- `.public(...paths)` declares which files (relative to the module's
  `basePath`) other modules are allowed to depend on. Once declared,
  the boundary is **enforced automatically** — no explicit rule needed
  (see [`moduleBoundary`](rules.md#moduleboundary)).
- Modules nest arbitrarily: a module's `configure` callback can call
  `.module(...)` again for sub-modules. `qualifiedName` reflects the
  chain (`"identity.authentication"`), and rules can target any level
  by name.

### Public API resolution is transitive through barrels

If `index.ts` re-exports a symbol that's physically declared elsewhere
in the module (`export { UserService } from "./domain/UserService"`),
that symbol counts as reachable through the public API — the analyzer
tracks re-exports per file specifically so a consumer going through the
barrel isn't false-flagged just because the type-checker resolves the
symbol back to its physical declaration site.

## Presets

`.preset("clean")` is sugar for the four-layer Clean Architecture shape
most projects start with:

```ts
architecture("My App").preset("clean").build();
// equivalent to:
architecture("My App")
  .layer("domain", "domain/**")
  .layer("application", "application/**")
  .layer("infrastructure", "infrastructure/**")
  .layer("presentation", "presentation/**")
  .build();
```

Override any glob:

```ts
architecture("My App").preset("clean", { domain: "src/core/**" }).build();
```

And `presetRules("clean")` gives you the matching rule set (domain
depends on nothing, application/infrastructure depend inward only, no
cycles across the four layers) — see
[`docs/rules.md`](rules.md#presetrules) for exactly what it expands to.

Presets work inside a `.module(...)` too, for a module that's
internally Clean-Architecture-shaped:

```ts
architecture("My App")
  .module("identity", "src/modules/identity", (m) => m.preset("clean"))
  .build();
```

## Classification: which element does a file belong to?

Every file in your source tree is matched against every element's
glob; when more than one matches (a nested layer inside a module, for
instance), **the most specific match wins** — specificity is the glob's
length after stripping wildcard characters, so a nested module's own
`"domain/**"` always beats a broader parent-level `"**"`-style catch-all.
A symbol inherits its containing file's classification.

## What's *not* here

The architecture model doesn't read any source code — `classify()`
just matches file *paths* against glob patterns. Turning real
TypeScript into symbols/edges is [`@archsafe/typescript`](../packages/typescript/README.md)'s
job; validating the result against rules is
[`validate()`](rules.md), covered next.
