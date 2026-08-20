/**
 * Architectural elements — "what does code belong to?"
 *
 * These are generic primitives. Core has no notion of "Clean Architecture"
 * or "DDD" — those are just particular shapes you can build out of
 * Layer / Module / Context.
 */

export type ArchElementKind = "layer" | "module" | "context";

/**
 * A Layer is a leaf architectural unit matched by a glob pattern,
 * relative to the base path of its parent (module/context/architecture root).
 */
export interface Layer {
  kind: "layer";
  name: string;
  /** glob pattern, e.g. "domain/**" */
  pathGlob: string;
  /** fully-qualified name, e.g. "identity.domain" */
  qualifiedName: string;
  parent: Module | Architecture | null;
}

/**
 * A Module is a composite architectural unit. It can contain nested
 * modules and/or layers, and can declare a "public API" boundary.
 */
export interface Module {
  kind: "module";
  name: string;
  /** base path this module's children are resolved relative to */
  basePath: string;
  qualifiedName: string;
  parent: Module | Architecture | null;
  children: ArchElement[];
  /**
   * Files (relative to basePath) that other modules are allowed to
   * depend on. If undefined, the module has no enforced boundary.
   */
  publicApi?: string[];
}

export type ArchElement = Layer | Module;

/**
 * Root of an architecture definition.
 */
export interface Architecture {
  kind: "architecture";
  name: string;
  children: ArchElement[];
}

/** Depth-first walk over every element in the architecture tree. */
export function* walkElements(node: Architecture | Module): Generator<ArchElement> {
  for (const child of node.children) {
    yield child;
    if (child.kind === "module") {
      yield* walkElements(child);
    }
  }
}

/** Find an element anywhere in the tree by its simple or qualified name. */
export function findElement(
  root: Architecture,
  name: string
): ArchElement | undefined {
  for (const el of walkElements(root)) {
    if (el.name === name || el.qualifiedName === name) return el;
  }
  return undefined;
}

/** Resolve the absolute glob-ish path prefix for an element (for classification). */
export function elementBasePath(el: ArchElement): string {
  const parentPath =
    el.parent && el.parent.kind !== "architecture"
      ? elementBasePath(el.parent as ArchElement)
      : "";
  if (el.kind === "module") {
    return joinPath(parentPath, el.basePath);
  }
  // layer: pathGlob is relative to parent base path
  return joinPath(parentPath, el.pathGlob);
}

function joinPath(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}`;
}
