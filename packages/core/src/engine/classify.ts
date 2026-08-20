import type { Architecture, ArchElement, Module } from "../model/element";
import { elementBasePath, walkElements } from "../model/element";
import type { SourceModel, SourceFile, SourceSymbol } from "../model/source";
import { matchesGlob } from "../graph/glob";

export interface Classification {
  /** file path -> most specific matching layer/module (deepest wins) */
  fileToElement: Map<string, ArchElement>;
  /** symbol id -> element (inherits from its containing file) */
  symbolToElement: Map<string, ArchElement>;
  /** module qualifiedName -> set of file paths considered "public" */
  modulePublicFiles: Map<string, Set<string>>;
}

/**
 * Classify every file (and by inheritance every symbol) in the source
 * model against the architecture tree. When multiple elements match,
 * the most specific (deepest / longest base path) one wins — this is
 * what lets a nested module's own layer glob win over a broader parent
 * layer glob.
 */
export function classify(
  architecture: Architecture,
  source: SourceModel
): Classification {
  const elements = [...walkElements(architecture)].map((el) => ({
    el,
    fullGlob: elementBasePath(el),
  }));

  const fileToElement = new Map<string, ArchElement>();
  for (const file of source.files) {
    let best: { el: ArchElement; specificity: number } | undefined;
    for (const { el, fullGlob } of elements) {
      if (matchesGlob(file.path, fullGlob)) {
        const specificity = fullGlob.replace(/\*/g, "").length;
        if (!best || specificity > best.specificity) {
          best = { el, specificity };
        }
      }
    }
    if (best) fileToElement.set(file.path, best.el);
  }

  const symbolToElement = new Map<string, ArchElement>();
  for (const file of source.files) {
    const el = fileToElement.get(file.path);
    if (!el) continue;
    for (const sym of file.symbols) {
      symbolToElement.set(sym.id, el);
    }
  }

  const reExportsByFile = new Map(source.files.map((f) => [f.path, f.reExports ?? []]));

  const modulePublicFiles = new Map<string, Set<string>>();
  for (const { el } of elements) {
    if (el.kind !== "module" || !el.publicApi) continue;
    const base = elementBasePath(el);
    // base ends in the module's own basePath (no glob) since modules
    // aren't leaf globs; join public paths onto it directly.
    const parentBase = base.replace(/\/?\*\*$/, "");
    const set = new Set<string>();
    for (const p of el.publicApi) {
      // A declared public entry (e.g. a barrel index.ts) makes every file
      // it re-exports from part of the public surface too, transitively —
      // otherwise a symbol declared elsewhere and only *re-exported*
      // through the public entry would be misclassified as a boundary
      // violation even when consumers only ever go through the public path.
      const entry = joinPath(parentBase, p);
      const queue = [entry];
      while (queue.length) {
        const current = queue.pop()!;
        if (set.has(current)) continue;
        set.add(current);
        for (const next of reExportsByFile.get(current) ?? []) queue.push(next);
      }
    }
    modulePublicFiles.set(el.qualifiedName, set);
  }

  return { fileToElement, symbolToElement, modulePublicFiles };
}

function joinPath(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}`;
}

/** Walk up from an element to find the nearest enclosing Module, if any. */
export function enclosingModule(el: ArchElement): Module | undefined {
  let cur: ArchElement | null = el.kind === "module" ? el : (el.parent as ArchElement | null);
  while (cur) {
    if (cur.kind === "module") return cur;
    cur = cur.parent as ArchElement | null;
  }
  return undefined;
}
