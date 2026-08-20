import type { Architecture, ArchElement } from "../model/element";
import { walkElements } from "../model/element";
import type { SourceModel } from "../model/source";
import { allSymbols } from "../model/source";
import type { DependencyGraph } from "../graph/graph";
import { classify } from "./classify";

export interface ElementMetrics {
  element: string; // qualifiedName
  kind: ArchElement["kind"];
  symbols: number;
  interfaces: number;
  /** A: ratio of interfaces to total symbols, 0 (fully concrete) .. 1 (fully abstract) */
  abstractness: number;
  /** Ca: distinct other elements whose symbols depend on this one */
  afferentCoupling: number;
  /** Ce: distinct other elements this one's symbols depend on */
  efferentCoupling: number;
  /** I = Ce / (Ce + Ca), 0 (stable) .. 1 (unstable); 0 when there's no coupling at all */
  instability: number;
  /** D = |A + I - 1|, distance from Robert Martin's "main sequence"; 0 is ideal */
  distance: number;
}

export interface ArchitectureMetrics {
  elements: ElementMetrics[];
  /** 1 - average(distance) over elements that contain any symbols, clamped to [0, 1]; 1 is healthiest */
  score: number;
}

/** True when `leafQualifiedName` is `elQualifiedName` itself or nested under it. */
function isWithin(elQualifiedName: string, leafQualifiedName: string): boolean {
  return leafQualifiedName === elQualifiedName || leafQualifiedName.startsWith(`${elQualifiedName}.`);
}

/**
 * Per-element coupling/instability/abstractness metrics (Robert Martin's
 * Ca/Ce/I/A/D), plus an overall architecture health score.
 *
 * A module has no files classified directly onto it (only its leaf
 * layers do, since only layers carry a glob) — so a module's numbers
 * are rolled up from all of its descendant layers.
 */
export function computeMetrics(
  architecture: Architecture,
  source: SourceModel,
  graph: DependencyGraph
): ArchitectureMetrics {
  const { symbolToElement } = classify(architecture, source);
  const elements = [...walkElements(architecture)];

  const symbolCounts = new Map<string, number>();
  const interfaceCounts = new Map<string, number>();
  for (const sym of allSymbols(source)) {
    const el = symbolToElement.get(sym.id);
    if (!el) continue;
    symbolCounts.set(el.qualifiedName, (symbolCounts.get(el.qualifiedName) ?? 0) + 1);
    if (sym.kind === "interface") {
      interfaceCounts.set(el.qualifiedName, (interfaceCounts.get(el.qualifiedName) ?? 0) + 1);
    }
  }

  // Only edges where both endpoints resolve to an architecture element are
  // relevant to coupling (external packages, and anything unclassified,
  // are excluded).
  const internalEdges = graph
    .getEdges()
    .map((e) => ({ from: symbolToElement.get(e.from), to: symbolToElement.get(e.to) }))
    .filter((e): e is { from: ArchElement; to: ArchElement } => !!e.from && !!e.to);

  const results: ElementMetrics[] = elements.map((el) => {
    let symbols = symbolCounts.get(el.qualifiedName) ?? 0;
    let interfaces = interfaceCounts.get(el.qualifiedName) ?? 0;
    if (el.kind === "module") {
      for (const [name, count] of symbolCounts) {
        if (name !== el.qualifiedName && isWithin(el.qualifiedName, name)) symbols += count;
      }
      for (const [name, count] of interfaceCounts) {
        if (name !== el.qualifiedName && isWithin(el.qualifiedName, name)) interfaces += count;
      }
    }

    const efferentTargets = new Set<string>();
    const afferentSources = new Set<string>();
    for (const edge of internalEdges) {
      const fromInside = isWithin(el.qualifiedName, edge.from.qualifiedName);
      const toInside = isWithin(el.qualifiedName, edge.to.qualifiedName);
      if (fromInside && !toInside) efferentTargets.add(edge.to.qualifiedName);
      if (toInside && !fromInside) afferentSources.add(edge.from.qualifiedName);
    }

    const efferentCoupling = efferentTargets.size;
    const afferentCoupling = afferentSources.size;
    const instability =
      efferentCoupling + afferentCoupling === 0 ? 0 : efferentCoupling / (efferentCoupling + afferentCoupling);
    const abstractness = symbols === 0 ? 0 : interfaces / symbols;
    const distance = Math.abs(abstractness + instability - 1);

    return {
      element: el.qualifiedName,
      kind: el.kind,
      symbols,
      interfaces,
      abstractness,
      afferentCoupling,
      efferentCoupling,
      instability,
      distance,
    };
  });

  const scored = results.filter((r) => r.symbols > 0);
  const score = scored.length === 0 ? 1 : 1 - scored.reduce((sum, r) => sum + r.distance, 0) / scored.length;

  return { elements: results, score };
}
