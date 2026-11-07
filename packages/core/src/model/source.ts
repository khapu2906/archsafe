/**
 * Source model — "what does the code actually look like?"
 *
 * File is a physical boundary. Symbol is a semantic boundary.
 * A file is NOT treated as a single dependency unit: it is a container
 * of symbols, and dependencies are tracked between symbols.
 */

export type SymbolKind =
  | "class"
  | "interface"
  | "function"
  | "type"
  | "enum"
  | "variable"
  | "method";

/**
 * A uniquely addressable source symbol (class, interface, function, ...).
 */
export interface SourceSymbol {
  id: string; // stable id, e.g. "src/domain/User.ts#UserService"
  kind: SymbolKind;
  name: string;
  file: string; // path of the containing file
  exported: boolean;
  /** decorators found on this symbol, e.g. ["@Controller"] */
  decorators?: string[];
  /** 1-indexed line of the declaration's name, for editor/SARIF annotations */
  line?: number;
  /** 1-indexed column of the declaration's name */
  column?: number;
}

/**
 * A physical source file. Purely a container of symbols — never itself
 * treated as the unit of dependency analysis.
 */
export interface SourceFile {
  path: string;
  symbols: SourceSymbol[];
  /**
   * Relative paths (workspace-root-relative, same scheme as `path`) that
   * this file re-exports from, e.g. `export { Widget } from "./domain/Widget"`
   * or `export * from "./domain/Widget"`. Used to resolve a module's
   * public-API boundary transitively through barrel files: a symbol
   * physically declared elsewhere but re-exported through a public entry
   * file is still reachable through the public surface.
   */
  reExports?: string[];
  /**
   * Internal files (same path scheme as `path`) this file statically
   * imports or re-exports from — resolved through the real module
   * resolution, so relative paths and tsconfig path aliases both land on
   * the actual target file. Recorded regardless of how (or whether) the
   * imported bindings are used. Used by `mustNotImport`.
   */
  imports?: string[];
}

export interface SourcePackage {
  name: string; // npm package name, e.g. "pg", "zod"
  external: true;
}

export interface SourceModel {
  files: SourceFile[];
  packages: SourcePackage[];
}

export function allSymbols(model: SourceModel): SourceSymbol[] {
  return model.files.flatMap((f) => f.symbols);
}

export function findSymbol(
  model: SourceModel,
  id: string
): SourceSymbol | undefined {
  return allSymbols(model).find((s) => s.id === id);
}
