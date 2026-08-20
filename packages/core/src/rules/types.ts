import type { SymbolKind } from "../model/source";

export interface SymbolSelector {
  kind: SymbolKind | "any";
  namePattern?: string; // e.g. "*Controller"
  pathGlob?: string; // e.g. "presentation/**"
  /** matched against the decorator's name (no "@", no call args) — e.g. "Controller" matches both `@Controller` and `@Controller("users")` */
  decoratorPattern?: string;
}

export interface FileSelector {
  pathGlob?: string;
}

export type Rule =
  | { kind: "allow"; from: string; to: string }
  | { kind: "forbid"; from: string; to: string }
  | { kind: "forbidPackages"; scope: string; packages: string[] }
  | { kind: "mustResideIn"; selector: SymbolSelector; pathGlob: string }
  | { kind: "mustNotImport"; selector: FileSelector; targetGlob: string }
  | { kind: "moduleBoundary"; module: string }
  | { kind: "noCycles"; scope: "symbol" | "file" | "module" | "layer" };

export function allow(from: string, to: string): Rule {
  return { kind: "allow", from, to };
}

export function forbid(from: string, to: string): Rule {
  return { kind: "forbid", from, to };
}

export function forbidPackages(scope: string, ...packages: string[]): Rule {
  return { kind: "forbidPackages", scope, packages };
}

/** Explicitly enforce a module's declared public-API boundary (also
 *  applied automatically for any module that declares `.public(...)`). */
export function moduleBoundary(moduleName: string): Rule {
  return { kind: "moduleBoundary", module: moduleName };
}

/**
 * Detect dependency cycles.
 *   - "symbol": cycles between individual classes/interfaces/functions
 *   - "file":   cycles between files (a file participates if any symbol
 *               it contains has an edge crossing into another file that
 *               cycles back)
 *   - "module" / "layer": cycles between architectural elements (default)
 */
export function noCycles(scope: "symbol" | "file" | "module" | "layer" = "module"): Rule {
  return { kind: "noCycles", scope };
}
