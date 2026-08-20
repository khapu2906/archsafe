import { describe, it, expect } from "vitest";
import { architecture, computeMetrics, DependencyGraph } from "@archsafe/core";
import type { SourceModel, SourceFile, SymbolKind } from "@archsafe/core";

function file(path: string, symbols: Array<[name: string, kind: SymbolKind]>): SourceFile {
  return {
    path,
    symbols: symbols.map(([name, kind]) => ({ id: `${path}#${name}`, kind, name, file: path, exported: true })),
  };
}

describe("computeMetrics", () => {
  it("computes Ca/Ce/instability/abstractness for two coupled layers", () => {
    const arch = architecture("My System").layer("domain", "domain/**").layer("infrastructure", "infrastructure/**").build();
    const source: SourceModel = {
      files: [
        file("domain/User.ts", [
          ["User", "class"],
          ["IUserRepo", "interface"],
        ]),
        file("infrastructure/PostgresUserRepo.ts", [["PostgresUserRepo", "class"]]),
      ],
      packages: [],
    };
    const graph = new DependencyGraph();
    graph.addEdge({
      from: "infrastructure/PostgresUserRepo.ts#PostgresUserRepo",
      to: "domain/User.ts#IUserRepo",
      type: "implements",
      file: "infrastructure/PostgresUserRepo.ts",
    });

    const { elements } = computeMetrics(arch, source, graph);
    const domain = elements.find((e) => e.element === "domain")!;
    const infra = elements.find((e) => e.element === "infrastructure")!;

    expect(domain.symbols).toBe(2);
    expect(domain.interfaces).toBe(1);
    expect(domain.abstractness).toBe(0.5);
    expect(domain.afferentCoupling).toBe(1); // infrastructure depends on it
    expect(domain.efferentCoupling).toBe(0);
    expect(domain.instability).toBe(0);

    expect(infra.symbols).toBe(1);
    expect(infra.abstractness).toBe(0);
    expect(infra.efferentCoupling).toBe(1); // depends on domain
    expect(infra.afferentCoupling).toBe(0);
    expect(infra.instability).toBe(1);
    expect(infra.distance).toBe(0); // A=0, I=1 -> |0+1-1| = 0, on the main sequence
  });

  it("rolls a module's metrics up from its descendant layers", () => {
    const arch = architecture("My System")
      .module("identity", "src/identity", (m) => m.layer("domain", "domain/**").layer("infrastructure", "infrastructure/**"))
      .layer("presentation", "presentation/**")
      .build();
    const source: SourceModel = {
      files: [
        file("src/identity/domain/User.ts", [["User", "class"]]),
        file("src/identity/infrastructure/UserRepo.ts", [["UserRepo", "class"]]),
        file("presentation/UserController.ts", [["UserController", "class"]]),
      ],
      packages: [],
    };
    const graph = new DependencyGraph();
    // internal to the module: shouldn't count as coupling for "identity"
    graph.addEdge({
      from: "src/identity/infrastructure/UserRepo.ts#UserRepo",
      to: "src/identity/domain/User.ts#User",
      type: "dependsOn",
      file: "src/identity/infrastructure/UserRepo.ts",
    });
    // crosses the module boundary: presentation -> identity.domain
    graph.addEdge({
      from: "presentation/UserController.ts#UserController",
      to: "src/identity/domain/User.ts#User",
      type: "dependsOn",
      file: "presentation/UserController.ts",
    });

    const { elements } = computeMetrics(arch, source, graph);
    const identity = elements.find((e) => e.element === "identity")!;
    const presentation = elements.find((e) => e.element === "presentation")!;

    expect(identity.symbols).toBe(2); // rolled up from domain + infrastructure
    expect(identity.afferentCoupling).toBe(1); // presentation reaches in
    expect(identity.efferentCoupling).toBe(0); // internal edge doesn't leak out
    expect(presentation.efferentCoupling).toBe(1);
  });

  it("scores an all-interface, zero-coupling layer as on the main sequence (abstract and stable balance out)", () => {
    const arch = architecture("My System").layer("domain", "domain/**").build();
    const source: SourceModel = {
      files: [file("domain/IUser.ts", [["IUser", "interface"]])],
      packages: [],
    };
    const { score } = computeMetrics(arch, source, new DependencyGraph());
    expect(score).toBeCloseTo(1, 5); // A=1 (fully abstract), I=0 (no coupling) -> D=0
  });

  it("scores a concrete, zero-coupling layer as maximally off the main sequence (zone of pain)", () => {
    const arch = architecture("My System").layer("domain", "domain/**").build();
    const source: SourceModel = {
      files: [file("domain/User.ts", [["User", "class"]])],
      packages: [],
    };
    const { score } = computeMetrics(arch, source, new DependencyGraph());
    expect(score).toBe(0); // A=0 (fully concrete), I=0 (fully stable) -> D=1
  });

  it("defaults score to 1 when no element has any symbols", () => {
    const arch = architecture("Empty").layer("domain", "domain/**").build();
    const source: SourceModel = { files: [], packages: [] };
    const { score, elements } = computeMetrics(arch, source, new DependencyGraph());
    expect(score).toBe(1);
    expect(elements.every((e) => e.symbols === 0)).toBe(true);
  });
});
