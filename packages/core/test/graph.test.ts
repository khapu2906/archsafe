import { describe, it, expect } from "vitest";
import { DependencyGraph } from "@archsafe/core";

describe("DependencyGraph", () => {
  it("adds nodes implicitly via addEdge", () => {
    const g = new DependencyGraph();
    g.addEdge({ from: "a", to: "b", type: "dependsOn" });
    expect(g.getNodes().map((n) => n.id).sort()).toEqual(["a", "b"]);
  });

  it("marks pkg: nodes as external", () => {
    const g = new DependencyGraph();
    g.addEdge({ from: "a#A", to: "pkg:pg", type: "imports" });
    const pkgNode = g.getNodes().find((n) => n.id === "pkg:pg");
    expect(pkgNode?.isExternal).toBe(true);
  });

  it("finds a simple 2-node cycle by group", () => {
    const g = new DependencyGraph();
    g.addEdge({ from: "domain/A.ts#A", to: "infra/B.ts#B", type: "dependsOn" });
    g.addEdge({ from: "infra/B.ts#B", to: "domain/A.ts#A", type: "dependsOn" });

    const groupOf = (id: string) => (id.startsWith("domain/") ? "domain" : id.startsWith("infra/") ? "infra" : undefined);
    const cycles = g.findCycles(groupOf);
    expect(cycles.length).toBeGreaterThan(0);
  });

  it("ignores edges within the same group (not a cross-group cycle)", () => {
    const g = new DependencyGraph();
    g.addEdge({ from: "domain/A.ts#A", to: "domain/B.ts#B", type: "dependsOn" });
    g.addEdge({ from: "domain/B.ts#B", to: "domain/A.ts#A", type: "dependsOn" });

    const groupOf = (id: string) => (id.startsWith("domain/") ? "domain" : undefined);
    const cycles = g.findCycles(groupOf);
    expect(cycles).toEqual([]);
  });

  it("reports no cycles for a pure DAG", () => {
    const g = new DependencyGraph();
    g.addEdge({ from: "presentation/A.ts#A", to: "application/B.ts#B", type: "dependsOn" });
    g.addEdge({ from: "application/B.ts#B", to: "domain/C.ts#C", type: "dependsOn" });

    const groupOf = (id: string) => id.split("/")[0];
    expect(g.findCycles(groupOf)).toEqual([]);
  });
});
