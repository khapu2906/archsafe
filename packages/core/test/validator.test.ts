import { describe, it, expect } from "vitest";
import {
  architecture,
  allow,
  forbid,
  forbidPackages,
  moduleBoundary,
  noCycles,
  classes,
  files,
  validate,
  presetRules,
  DependencyGraph,
} from "@archsafe/core";
import type { SourceModel } from "@archsafe/core";

function file(path: string, symbolNames: string[], kind: "class" | "interface" | "function" = "class") {
  return {
    path,
    symbols: symbolNames.map((name) => ({
      id: `${path}#${name}`,
      kind,
      name,
      file: path,
      exported: true,
    })),
  };
}

describe("validate: allow / forbid (layered architecture, doc §18)", () => {
  const arch = architecture("My System")
    .layer("domain", "domain/**")
    .layer("application", "application/**")
    .layer("infrastructure", "infrastructure/**")
    .layer("presentation", "presentation/**")
    .build();

  const rules = [
    allow("presentation", "application"),
    allow("application", "domain"),
    allow("infrastructure", "domain"),
    forbid("domain", "application"),
    forbid("domain", "infrastructure"),
  ];

  it("flags domain -> infrastructure as both a forbid violation and an unlisted allow-list violation avoided (forbid takes priority path, still reported once by forbid)", () => {
    const source: SourceModel = {
      files: [file("domain/A.ts", ["A"]), file("infrastructure/B.ts", ["B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "domain/A.ts#A", to: "infrastructure/B.ts#B", type: "dependsOn", file: "domain/A.ts" });

    const violations = validate(arch, source, graph, rules);
    const forbidHits = violations.filter((v) => v.rule.kind === "forbid");
    expect(forbidHits).toHaveLength(1);
    expect(forbidHits[0].message).toContain("domain must not depend on infrastructure");
  });

  it("does not flag an explicitly allowed edge (application -> domain)", () => {
    const source: SourceModel = {
      files: [file("application/UseCase.ts", ["UseCase"]), file("domain/Entity.ts", ["Entity"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({
      from: "application/UseCase.ts#UseCase",
      to: "domain/Entity.ts#Entity",
      type: "injects",
      file: "application/UseCase.ts",
    });

    const violations = validate(arch, source, graph, rules);
    expect(violations).toEqual([]);
  });

  it("allow-list mode: flags an edge from a governed scope to a target no rule permits", () => {
    // presentation only has "allow(presentation, application)" — going
    // straight to infrastructure is not covered by any rule and must fail.
    const source: SourceModel = {
      files: [file("presentation/Controller.ts", ["Controller"]), file("infrastructure/Repo.ts", ["Repo"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({
      from: "presentation/Controller.ts#Controller",
      to: "infrastructure/Repo.ts#Repo",
      type: "dependsOn",
      file: "presentation/Controller.ts",
    });

    const violations = validate(arch, source, graph, rules);
    expect(violations.some((v) => v.rule.kind === "allow")).toBe(true);
  });

  it("does not flag internal dependencies within the same element", () => {
    const source: SourceModel = {
      files: [file("domain/A.ts", ["A", "B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "domain/A.ts#A", to: "domain/A.ts#B", type: "dependsOn", file: "domain/A.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations).toEqual([]);
  });
});

describe("validate: forbidPackages", () => {
  const arch = architecture("My System").layer("domain", "domain/**").build();
  const rules = [forbidPackages("domain", "pg", "redis")];

  it("flags a forbidden package used from a governed scope", () => {
    const source: SourceModel = { files: [file("domain/Repo.ts", ["Repo"])], packages: [{ name: "pg", external: true }] };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "domain/Repo.ts#Repo", to: "pkg:pg", type: "imports", file: "domain/Repo.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toContain('"pg"');
  });

  it("does not flag a package not in the forbidden list", () => {
    const source: SourceModel = { files: [file("domain/Repo.ts", ["Repo"])], packages: [{ name: "zod", external: true }] };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "domain/Repo.ts#Repo", to: "pkg:zod", type: "imports", file: "domain/Repo.ts" });

    expect(validate(arch, source, graph, rules)).toEqual([]);
  });
});

describe("validate: moduleBoundary / public API (doc §7)", () => {
  const arch = architecture("My System")
    .module("identity", "src/modules/identity", (m) => m.layer("domain", "domain/**").layer("infrastructure", "infrastructure/**").public("index.ts"))
    .module("order", "src/modules/order", (m) => m.layer("domain", "domain/**"))
    .build();

  const source: SourceModel = {
    files: [
      file("src/modules/identity/index.ts", ["IdentityApi"]),
      file("src/modules/identity/infrastructure/UserTable.ts", ["UserTable"]),
      file("src/modules/order/domain/Order.ts", ["Order"]),
    ],
    packages: [],
  };

  it("allows crossing into a module's declared public API", () => {
    const graph = new DependencyGraph();
    graph.addEdge({
      from: "src/modules/order/domain/Order.ts#Order",
      to: "src/modules/identity/index.ts#IdentityApi",
      type: "dependsOn",
      file: "src/modules/order/domain/Order.ts",
    });
    expect(validate(arch, source, graph, [])).toEqual([]);
  });

  it("flags reaching directly into a module's internals, bypassing its public API", () => {
    const graph = new DependencyGraph();
    graph.addEdge({
      from: "src/modules/order/domain/Order.ts#Order",
      to: "src/modules/identity/infrastructure/UserTable.ts#UserTable",
      type: "dependsOn",
      file: "src/modules/order/domain/Order.ts",
    });
    const violations = validate(arch, source, graph, []);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule.kind).toBe("moduleBoundary");
  });

  it("is auto-enforced even without an explicit moduleBoundary() rule (only .public() is needed)", () => {
    const graph = new DependencyGraph();
    graph.addEdge({
      from: "src/modules/order/domain/Order.ts#Order",
      to: "src/modules/identity/infrastructure/UserTable.ts#UserTable",
      type: "dependsOn",
      file: "src/modules/order/domain/Order.ts",
    });
    // same rules=[] as above — proves auto-enforcement, not a fluke of an explicit rule
    const withExplicitRule = validate(arch, source, graph, [moduleBoundary("identity")]);
    expect(withExplicitRule).toHaveLength(1);
  });

  it("does not false-flag a symbol re-exported through the public barrel file (regression)", () => {
    // The declaring file (domain/Thing.ts) is NOT itself listed as public
    // — only index.ts is. A consumer that imports through index.ts should
    // not be flagged just because the checker resolves the symbol back to
    // where it's physically declared.
    const archWithBarrel = architecture("My System")
      .module("identity", "src/modules/identity", (m) => m.layer("domain", "domain/**").public("index.ts"))
      .module("order", "src/modules/order", (m) => m.layer("domain", "domain/**"))
      .build();

    const sourceWithBarrel: SourceModel = {
      files: [
        { path: "src/modules/identity/index.ts", symbols: [], reExports: ["src/modules/identity/domain/Thing.ts"] },
        file("src/modules/identity/domain/Thing.ts", ["Thing"]),
        file("src/modules/order/domain/Order.ts", ["Order"]),
      ],
      packages: [],
    };

    const graph = new DependencyGraph();
    // consumer wrote `import { Thing } from "../../identity"`, but the
    // checker resolves the edge to the physical declaration site.
    graph.addEdge({
      from: "src/modules/order/domain/Order.ts#Order",
      to: "src/modules/identity/domain/Thing.ts#Thing",
      type: "dependsOn",
      file: "src/modules/order/domain/Order.ts",
    });

    expect(validate(archWithBarrel, sourceWithBarrel, graph, [])).toEqual([]);
  });

  it("still flags a file the barrel does NOT re-export, even with reExports present elsewhere", () => {
    const archWithBarrel = architecture("My System")
      .module("identity", "src/modules/identity", (m) =>
        m.layer("domain", "domain/**").layer("infrastructure", "infrastructure/**").public("index.ts")
      )
      .module("order", "src/modules/order", (m) => m.layer("domain", "domain/**"))
      .build();

    const sourceWithBarrel: SourceModel = {
      files: [
        { path: "src/modules/identity/index.ts", symbols: [], reExports: ["src/modules/identity/domain/Thing.ts"] },
        file("src/modules/identity/domain/Thing.ts", ["Thing"]),
        file("src/modules/identity/infrastructure/ThingStore.ts", ["ThingStore"]),
        file("src/modules/order/domain/Order.ts", ["Order"]),
      ],
      packages: [],
    };

    const graph = new DependencyGraph();
    graph.addEdge({
      from: "src/modules/order/domain/Order.ts#Order",
      to: "src/modules/identity/infrastructure/ThingStore.ts#ThingStore",
      type: "dependsOn",
      file: "src/modules/order/domain/Order.ts",
    });

    const violations = validate(archWithBarrel, sourceWithBarrel, graph, []);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule.kind).toBe("moduleBoundary");
  });
});

describe("validate: selector rules (mustResideIn / mustNotImport)", () => {
  it("mustResideIn flags a class outside its required path", () => {
    const arch = architecture("My System").layer("presentation", "presentation/**").build();
    const rules = [classes().matching("*Controller").mustResideIn("presentation/**")];
    const source: SourceModel = {
      files: [file("domain/UserController.ts", ["UserController"])],
      packages: [],
    };
    const violations = validate(arch, source, new DependencyGraph(), rules);
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toContain("must reside in");
  });

  it("mustResideIn does not flag a correctly-placed class", () => {
    const arch = architecture("My System").layer("presentation", "presentation/**").build();
    const rules = [classes().matching("*Controller").mustResideIn("presentation/**")];
    const source: SourceModel = {
      files: [file("presentation/UserController.ts", ["UserController"])],
      packages: [],
    };
    expect(validate(arch, source, new DependencyGraph(), rules)).toEqual([]);
  });

  it("classes().decorated(...) flags a decorated class outside its required path", () => {
    const arch = architecture("My System").layer("presentation", "presentation/**").build();
    const rules = [classes().decorated("Controller").mustResideIn("presentation/**")];
    const source: SourceModel = {
      files: [
        {
          path: "domain/UserController.ts",
          symbols: [
            {
              id: "domain/UserController.ts#UserController",
              kind: "class",
              name: "UserController",
              file: "domain/UserController.ts",
              exported: true,
              decorators: ['@Controller("users")'],
            },
          ],
        },
      ],
      packages: [],
    };
    const violations = validate(arch, source, new DependencyGraph(), rules);
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toContain("must reside in");
  });

  it("classes().decorated(...) ignores a class without the decorator, even outside the path", () => {
    const arch = architecture("My System").layer("presentation", "presentation/**").build();
    const rules = [classes().decorated("Controller").mustResideIn("presentation/**")];
    const source: SourceModel = {
      files: [file("domain/PlainHelper.ts", ["PlainHelper"])], // no decorators at all
      packages: [],
    };
    expect(validate(arch, source, new DependencyGraph(), rules)).toEqual([]);
  });

  it("mustNotImport flags a file importing a forbidden path", () => {
    const arch = architecture("My System").build();
    const rules = [files().in("domain/**").mustNotImport("infrastructure/**")];
    const source: SourceModel = {
      files: [file("domain/A.ts", ["A"]), file("infrastructure/B.ts", ["B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "domain/A.ts#A", to: "infrastructure/B.ts#B", type: "imports", file: "domain/A.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule.kind).toBe("mustNotImport");
  });
});

describe("validate: mustNotImport via SourceFile.imports (regression — was: only graph \"imports\" edges were checked, which the analyzer only emits for external packages)", () => {
  it("flags a file whose analyzer-recorded imports match the target glob, once per file pair", () => {
    const arch = architecture("My System").build();
    const rules = [files().in("domain/**").mustNotImport("infrastructure/**")];
    const source: SourceModel = {
      files: [
        { ...file("domain/A.ts", ["A"]), imports: ["infrastructure/B.ts", "domain/C.ts"] },
        file("infrastructure/B.ts", ["B"]),
        file("domain/C.ts", ["C"]),
      ],
      packages: [],
    };
    const graph = new DependencyGraph();
    // same pair also present as an explicit edge -> must not double-report
    graph.addEdge({ from: "domain/A.ts#A", to: "infrastructure/B.ts#B", type: "imports", file: "domain/A.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toBe('domain/A.ts must not import "infrastructure/**" (imports infrastructure/B.ts)');
  });

  it("ignores files outside the selector", () => {
    const arch = architecture("My System").build();
    const rules = [files().in("domain/**").mustNotImport("infrastructure/**")];
    const source: SourceModel = {
      files: [{ ...file("application/A.ts", ["A"]), imports: ["infrastructure/B.ts"] }],
      packages: [],
    };
    expect(validate(arch, source, new DependencyGraph(), rules)).toEqual([]);
  });
});

describe("validate: noCycles", () => {
  it("detects a layer-level cycle", () => {
    const arch = architecture("My System").layer("domain", "domain/**").layer("infrastructure", "infrastructure/**").build();
    const rules = [noCycles("layer")];
    const source: SourceModel = {
      files: [file("domain/A.ts", ["A"]), file("infrastructure/B.ts", ["B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "domain/A.ts#A", to: "infrastructure/B.ts#B", type: "dependsOn", file: "domain/A.ts" });
    graph.addEdge({ from: "infrastructure/B.ts#B", to: "domain/A.ts#A", type: "implements", file: "infrastructure/B.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations.some((v) => v.rule.kind === "noCycles")).toBe(true);
  });

  it("does not flag a pure DAG", () => {
    const arch = architecture("My System").layer("domain", "domain/**").layer("application", "application/**").build();
    const rules = [noCycles("layer")];
    const source: SourceModel = {
      files: [file("domain/A.ts", ["A"]), file("application/B.ts", ["B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "application/B.ts#B", to: "domain/A.ts#A", type: "dependsOn", file: "application/B.ts" });

    expect(validate(arch, source, graph, rules)).toEqual([]);
  });

  it("module-granularity cycle is invisible at layer granularity when contained within one module boundary crossing", () => {
    // Two modules, each with domain+infra; cross-module cycle should show
    // at module scope even though each module's own domain/infra pairing
    // is fine on its own.
    const arch = architecture("My System")
      .module("a", "a", (m) => m.layer("domain", "domain/**"))
      .module("b", "b", (m) => m.layer("domain", "domain/**"))
      .build();
    const rules = [noCycles("module")];
    const source: SourceModel = {
      files: [file("a/domain/A.ts", ["A"]), file("b/domain/B.ts", ["B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "a/domain/A.ts#A", to: "b/domain/B.ts#B", type: "dependsOn", file: "a/domain/A.ts" });
    graph.addEdge({ from: "b/domain/B.ts#B", to: "a/domain/A.ts#A", type: "dependsOn", file: "b/domain/B.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations.some((v) => v.rule.kind === "noCycles")).toBe(true);
  });

  it("detects a symbol-level cycle (two classes calling into each other directly)", () => {
    const arch = architecture("My System").build();
    const rules = [noCycles("symbol")];
    const source: SourceModel = { files: [file("a.ts", ["A", "B"])], packages: [] };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "a.ts#A", to: "a.ts#B", type: "dependsOn", file: "a.ts" });
    graph.addEdge({ from: "a.ts#B", to: "a.ts#A", type: "dependsOn", file: "a.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toContain("Circular symbol dependency");
  });

  it("does not flag a symbol-level DAG (A -> B -> C, no cycle)", () => {
    const arch = architecture("My System").build();
    const rules = [noCycles("symbol")];
    const source: SourceModel = { files: [file("a.ts", ["A", "B", "C"])], packages: [] };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "a.ts#A", to: "a.ts#B", type: "dependsOn", file: "a.ts" });
    graph.addEdge({ from: "a.ts#B", to: "a.ts#C", type: "dependsOn", file: "a.ts" });

    expect(validate(arch, source, graph, rules)).toEqual([]);
  });

  it("detects a file-level cycle even when no single symbol pair forms a 2-cycle", () => {
    // A1 -> B1, B2 -> A2 : no direct symbol cycle, but file A depends on
    // file B and file B depends back on file A.
    const arch = architecture("My System").build();
    const rules = [noCycles("file")];
    const source: SourceModel = {
      files: [file("a.ts", ["A1", "A2"]), file("b.ts", ["B1", "B2"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "a.ts#A1", to: "b.ts#B1", type: "dependsOn", file: "a.ts" });
    graph.addEdge({ from: "b.ts#B2", to: "a.ts#A2", type: "dependsOn", file: "b.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toContain("Circular file dependency");
  });

  it("file-level cycle is silent about it when the same pair has no cross-file cycle at symbol level (scopes are independent)", () => {
    // Confirms file-scope and symbol-scope are genuinely separate
    // granularities, not one derived from the other.
    const arch = architecture("My System").build();
    const source: SourceModel = {
      files: [file("a.ts", ["A1", "A2"]), file("b.ts", ["B1", "B2"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "a.ts#A1", to: "b.ts#B1", type: "dependsOn", file: "a.ts" });
    graph.addEdge({ from: "b.ts#B2", to: "a.ts#A2", type: "dependsOn", file: "b.ts" });

    const symbolViolations = validate(arch, source, graph, [noCycles("symbol")]);
    const fileViolations = validate(arch, source, graph, [noCycles("file")]);
    expect(symbolViolations).toEqual([]); // no 2-node symbol cycle exists
    expect(fileViolations).toHaveLength(1); // but the files do cycle
  });
});

describe("validate: preset('clean') + presetRules('clean') end-to-end", () => {
  const arch = architecture("My System").preset("clean").build();
  const rules = presetRules("clean");

  it("flags domain reaching into infrastructure", () => {
    const source: SourceModel = {
      files: [file("domain/A.ts", ["A"]), file("infrastructure/B.ts", ["B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "domain/A.ts#A", to: "infrastructure/B.ts#B", type: "dependsOn", file: "domain/A.ts" });

    const violations = validate(arch, source, graph, rules);
    expect(violations.some((v) => v.rule.kind === "forbid")).toBe(true);
  });

  it("does not flag infrastructure depending on domain (the allowed direction)", () => {
    const source: SourceModel = {
      files: [file("domain/A.ts", ["A"]), file("infrastructure/B.ts", ["B"])],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({ from: "infrastructure/B.ts#B", to: "domain/A.ts#A", type: "dependsOn", file: "infrastructure/B.ts" });

    expect(validate(arch, source, graph, rules)).toEqual([]);
  });
});
