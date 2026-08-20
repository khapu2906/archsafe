/**
 * Dependency graph — "what does the code connect to?"
 *
 * Nodes are source symbols (or external packages). Edges are typed
 * relationships between them. This is deliberately symbol-level, not
 * file-level: two classes in the same file are two separate nodes.
 */

export type RelationType =
  | "imports"
  | "dependsOn"
  | "calls"
  | "creates"
  | "extends"
  | "implements"
  | "references"
  | "returns"
  | "accepts"
  | "injects"
  | "exports";

export interface GraphNode {
  id: string; // matches SourceSymbol.id, or "pkg:<name>" for external packages
  isExternal: boolean;
}

export interface GraphEdge {
  from: string; // node id
  to: string; // node id
  type: RelationType;
  /** originating file, useful for reporting even though nodes are symbols */
  file?: string;
}

export class DependencyGraph {
  private nodes = new Map<string, GraphNode>();
  private edges: GraphEdge[] = [];
  private outgoing = new Map<string, GraphEdge[]>();

  addNode(id: string, isExternal = false): void {
    if (!this.nodes.has(id)) {
      this.nodes.set(id, { id, isExternal });
    }
  }

  addEdge(edge: GraphEdge): void {
    this.addNode(edge.from);
    this.addNode(edge.to, edge.to.startsWith("pkg:"));
    this.edges.push(edge);
    const list = this.outgoing.get(edge.from) ?? [];
    list.push(edge);
    this.outgoing.set(edge.from, list);
  }

  getNodes(): GraphNode[] {
    return [...this.nodes.values()];
  }

  getEdges(): GraphEdge[] {
    return this.edges;
  }

  edgesFrom(id: string): GraphEdge[] {
    return this.outgoing.get(id) ?? [];
  }

  /**
   * Detect cycles among a set of "grouped" ids (e.g. module qualified names).
   * `groupOf` maps a node id to its group; edges within the same group are
   * ignored. Returns each cycle as an ordered list of group names.
   */
  findCycles(groupOf: (nodeId: string) => string | undefined): string[][] {
    // Build a group-level graph
    const groupEdges = new Map<string, Set<string>>();
    for (const edge of this.edges) {
      const fromGroup = groupOf(edge.from);
      const toGroup = groupOf(edge.to);
      if (!fromGroup || !toGroup || fromGroup === toGroup) continue;
      if (!groupEdges.has(fromGroup)) groupEdges.set(fromGroup, new Set());
      groupEdges.get(fromGroup)!.add(toGroup);
    }

    const cycles: string[][] = [];
    const visited = new Set<string>();
    const stack: string[] = [];
    const onStack = new Set<string>();

    const dfs = (node: string) => {
      visited.add(node);
      stack.push(node);
      onStack.add(node);
      for (const next of groupEdges.get(node) ?? []) {
        if (!visited.has(next)) {
          dfs(next);
        } else if (onStack.has(next)) {
          const cycleStart = stack.indexOf(next);
          cycles.push([...stack.slice(cycleStart), next]);
        }
      }
      stack.pop();
      onStack.delete(node);
    };

    for (const group of groupEdges.keys()) {
      if (!visited.has(group)) dfs(group);
    }
    return cycles;
  }
}
