import * as ts from "typescript";
import * as path from "node:path";
import * as fs from "node:fs";
import type { SourceModel, SourceFile, SourceSymbol, SymbolKind } from "@archsafe/core";
import { DependencyGraph } from "@archsafe/core";

export interface AnalyzeOptions {
  /**
   * One or more tsconfig.json paths. Each is parsed for its real
   * compilerOptions (paths, baseUrl, target, module, ...) so path
   * aliases resolve exactly like they would in the actual build.
   * Pass more than one for a monorepo with independent packages.
   */
  projects?: string[];
  /**
   * Root tsconfig.json of a TypeScript project-references "solution"
   * (i.e. it has a top-level "references" array). Every referenced
   * project is followed recursively and compiled as ONE merged
   * ts.Program, with a synthesized `paths` alias (from each referenced
   * package's package.json "name" to its source entry file) so that
   * cross-package imports resolve to real source instead of to a
   * sibling package's *built* .d.ts output — which is what normally
   * happens in a real monorepo build graph and would otherwise make
   * cross-package dependency edges silently disappear.
   * Mutually exclusive with `projects` / `rootDir`.
   */
  solution?: string;
  /**
   * Simple mode: analyze every .ts file under rootDir. If a tsconfig.json
   * is found by walking up from rootDir, its compilerOptions are used;
   * otherwise reasonable defaults are used. Ignored when `projects` or
   * `solution` is set.
   */
  rootDir?: string;
  /** Restrict analysis to these files (rootDir mode only). */
  files?: string[];
  /**
   * Base directory every reported path is made relative to, so that
   * architecture globs (e.g. "packages/*\/src/domain/**") match
   * consistently across every project. Defaults to the common ancestor
   * of all resolved tsconfig / rootDir directories.
   */
  workspaceRoot?: string;
}

export interface AnalyzeResult {
  source: SourceModel;
  graph: DependencyGraph;
  /** tsconfig.json paths that were actually used, for diagnostics. */
  projectsAnalyzed: string[];
}

interface ResolvedProject {
  configPath?: string;
  compilerOptions: ts.CompilerOptions;
  fileNames: string[];
  baseDir: string;
}

const DEFAULT_COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  experimentalDecorators: true,
  strict: false,
  allowJs: false,
  esModuleInterop: true,
};

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTsFiles(full));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

function declKindOf(node: ts.Node): SymbolKind | undefined {
  if (ts.isClassDeclaration(node)) return "class";
  if (ts.isInterfaceDeclaration(node)) return "interface";
  if (ts.isFunctionDeclaration(node)) return "function";
  if (ts.isTypeAliasDeclaration(node)) return "type";
  if (ts.isEnumDeclaration(node)) return "enum";
  return undefined;
}

interface TopLevelDecl {
  /** node whose subtree is scanned for dependencies */
  node: ts.Node;
  /** node carrying modifiers / decorators (the VariableStatement for variables) */
  modifierNode: ts.Node;
  nameNode: ts.Identifier;
  kind: SymbolKind;
}

/**
 * Top-level declarations of a source file that become symbols:
 * class / interface / function / type / enum, plus `const` / `let` / `var`
 * variables (e.g. `export const start = () => connect()`), so code living
 * in variable initializers isn't invisible to the dependency graph.
 */
function topLevelDecls(sf: ts.SourceFile): TopLevelDecl[] {
  const out: TopLevelDecl[] = [];
  ts.forEachChild(sf, (node) => {
    const kind = declKindOf(node);
    if (kind) {
      const nameNode = (node as ts.NamedDeclaration).name;
      if (nameNode && ts.isIdentifier(nameNode)) out.push({ node, modifierNode: node, nameNode, kind });
      return;
    }
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          out.push({ node: decl, modifierNode: node, nameNode: decl.name, kind: "variable" });
        }
      }
    }
  });
  return out;
}

function isExported(node: ts.Node): boolean {
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return !!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

/** Root package name for a module specifier: "@scope/pkg/sub" -> "@scope/pkg", "lodash/fp" -> "lodash". */
function packageRootName(spec: string): string {
  const parts = spec.split("/");
  if (spec.startsWith("@")) return parts.slice(0, 2).join("/");
  return parts[0];
}

/** Longest common ancestor directory of a set of absolute directory paths. */
function commonAncestor(dirs: string[]): string {
  if (dirs.length === 0) return process.cwd();
  const segLists = dirs.map((d) => d.split(path.sep));
  let common = segLists[0];
  for (const segs of segLists.slice(1)) {
    let i = 0;
    while (i < common.length && i < segs.length && common[i] === segs[i]) i++;
    common = common.slice(0, i);
  }
  return common.join(path.sep) || path.sep;
}

/** Parse a real tsconfig.json into compiler options + resolved file list. */
function loadProject(tsconfigPath: string): ResolvedProject {
  const configPath = path.resolve(tsconfigPath);
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  if (configFile.error) {
    throw new Error(
      `Failed to read ${configPath}: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, "\n")}`
    );
  }
  const baseDir = path.dirname(configPath);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, baseDir);
  return {
    configPath,
    compilerOptions: parsed.options,
    fileNames: parsed.fileNames.filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts")),
    baseDir,
  };
}

interface RawReferencesConfig {
  references?: Array<{ path: string }>;
}

/** A tsconfig "references" entry can point at a directory or a .json file directly. */
function resolveReferenceConfigPath(fromDir: string, refPath: string): string {
  const resolved = path.resolve(fromDir, refPath);
  return resolved.endsWith(".json") ? resolved : path.join(resolved, "tsconfig.json");
}

/** Recursively follow a tsconfig's "references" field; returns absolute config paths, root first. */
function collectReferencedTsconfigs(rootTsconfigPath: string): string[] {
  const visited = new Set<string>();
  const result: string[] = [];
  const visit = (configPath: string) => {
    const resolved = path.resolve(configPath);
    if (visited.has(resolved)) return;
    visited.add(resolved);
    result.push(resolved);
    const configFile = ts.readConfigFile(resolved, ts.sys.readFile);
    if (configFile.error) return; // best effort: skip unreadable references
    const raw = configFile.config as RawReferencesConfig;
    const dir = path.dirname(resolved);
    for (const ref of raw.references ?? []) {
      visit(resolveReferenceConfigPath(dir, ref.path));
    }
  };
  visit(rootTsconfigPath);
  return result;
}

/** Find a package's source entry point (not its built output) for alias synthesis. */
function findPackageEntry(baseDir: string, fileNames: string[]): string | undefined {
  for (const candidate of ["src/index.ts", "index.ts"]) {
    const full = path.resolve(baseDir, candidate);
    if (fs.existsSync(full)) return full;
  }
  return fileNames.find((f) => path.basename(f) === "index.ts");
}

/** Read the npm package name from a project's package.json, if any. */
function readPackageName(baseDir: string): string | undefined {
  const pkgPath = path.join(baseDir, "package.json");
  if (!fs.existsSync(pkgPath)) return undefined;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return typeof pkg.name === "string" ? pkg.name : undefined;
  } catch {
    return undefined;
  }
}

function toPosixRelative(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join("/");
}

/**
 * Follow a root tsconfig's "references" recursively and compile every
 * involved project as ONE merged ts.Program instead of one Program per
 * project (see AnalyzeOptions.solution for why this matters).
 */
function resolveSolution(rootTsconfigPath: string): { project: ResolvedProject; configPaths: string[] } {
  const configPaths = collectReferencedTsconfigs(rootTsconfigPath);
  const projects = configPaths.map(loadProject);
  const root = projects[0];

  const absoluteBaseUrl = root.compilerOptions.baseUrl
    ? path.resolve(root.compilerOptions.baseUrl)
    : root.baseDir;

  const pathsAlias: Record<string, string[]> = {};
  const allFileNames = new Set<string>();

  for (const project of projects) {
    for (const f of project.fileNames) allFileNames.add(f);
    const pkgName = readPackageName(project.baseDir);
    const entry = findPackageEntry(project.baseDir, project.fileNames);
    if (!pkgName || !entry) continue; // no package.json / no discoverable entry -> skip alias, files are still analyzed
    pathsAlias[pkgName] = [toPosixRelative(absoluteBaseUrl, entry)];
    pathsAlias[`${pkgName}/*`] = [`${toPosixRelative(absoluteBaseUrl, path.dirname(entry))}/*`];
  }

  const mergedOptions: ts.CompilerOptions = {
    ...root.compilerOptions,
    baseUrl: absoluteBaseUrl,
    paths: { ...(root.compilerOptions.paths ?? {}), ...pathsAlias },
  };

  return {
    project: {
      configPath: rootTsconfigPath,
      compilerOptions: mergedOptions,
      fileNames: [...allFileNames],
      baseDir: root.baseDir,
    },
    configPaths,
  };
}

/** Fallback when no tsconfig is available: try to find one, else use defaults. */
function resolveRootDirProject(rootDir: string, files: string[] | undefined): ResolvedProject {
  const found = ts.findConfigFile(rootDir, ts.sys.fileExists, "tsconfig.json");
  const explicitFiles = files?.map((f) => path.resolve(f));

  if (found) {
    const project = loadProject(found);
    if (explicitFiles) {
      const allowed = new Set(explicitFiles);
      return { ...project, fileNames: project.fileNames.filter((f) => allowed.has(path.resolve(f))) };
    }
    // Restrict to files actually under rootDir, since the tsconfig's own
    // "include" may span a wider directory than the caller asked for.
    const absRoot = path.resolve(rootDir);
    return {
      ...project,
      fileNames: project.fileNames.filter((f) => path.resolve(f).startsWith(absRoot)),
    };
  }

  return {
    configPath: undefined,
    compilerOptions: DEFAULT_COMPILER_OPTIONS,
    fileNames: (explicitFiles ?? listTsFiles(path.resolve(rootDir))).map((f) => path.resolve(f)),
    baseDir: path.resolve(rootDir),
  };
}

/**
 * Analyze one ts.Program (one project) and merge its files/edges into the
 * shared graph and source-file list. Paths are made relative to
 * `workspaceRoot` so multiple projects share one consistent id space.
 */
function analyzeProject(
  project: ResolvedProject,
  workspaceRoot: string,
  graph: DependencyGraph,
  sourceFiles: SourceFile[],
  externalPackages: Set<string>
): void {
  const program = ts.createProgram(project.fileNames, project.compilerOptions);
  const checker = program.getTypeChecker();
  const declaredSymbols = new Map<ts.Symbol, string>();
  const projectFileSet = new Set(project.fileNames.map((f) => path.resolve(f)));

  const relPath = (absPath: string) =>
    path.relative(workspaceRoot, absPath).split(path.sep).join("/");

  const isExternalImport = (spec: string, containingFile: string): boolean => {
    const resolved = ts.resolveModuleName(spec, containingFile, project.compilerOptions, ts.sys);
    if (resolved.resolvedModule) {
      return !!resolved.resolvedModule.isExternalLibraryImport;
    }
    // Could not resolve at all (e.g. no @types) — best-effort guess.
    return !spec.startsWith(".") && !spec.startsWith("/");
  };

  // Pass 1: collect declared top-level symbols so heritage/type references
  // can be resolved to *our* ids even when visited out of order.
  for (const sf of program.getSourceFiles()) {
    if (!projectFileSet.has(path.resolve(sf.fileName))) continue;
    for (const { nameNode } of topLevelDecls(sf)) {
      const id = `${relPath(sf.fileName)}#${nameNode.text}`;
      const tsSymbol = checker.getSymbolAtLocation(nameNode);
      if (tsSymbol) declaredSymbols.set(tsSymbol, id);
    }
  }

  /** Resolve an identifier (following import aliases) to one of *our* symbol ids. */
  const resolveIdentifierTarget = (ident: ts.Identifier): string | undefined => {
    const sym = checker.getSymbolAtLocation(ident);
    if (!sym) return undefined;
    const resolved = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
    return declaredSymbols.get(resolved);
  };

  /** Resolve an import/export module specifier to a workspace-relative internal file path. */
  const resolveInternalFile = (spec: string, containingFile: string): string | undefined => {
    if (isExternalImport(spec, containingFile)) return undefined;
    const resolved = ts.resolveModuleName(spec, containingFile, project.compilerOptions, ts.sys);
    const targetFile = resolved.resolvedModule?.resolvedFileName;
    return targetFile ? relPath(targetFile) : undefined;
  };

  const resolveTypeRefTarget = (node: ts.TypeReferenceNode): string | undefined => {
    const sym = checker.getSymbolAtLocation(node.typeName);
    if (!sym) return undefined;
    const resolved = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
    return declaredSymbols.get(resolved);
  };

  /**
   * Map from "the ts.Symbol you get by resolving a local identifier" to
   * the external package it was imported from, for one source file.
   * Uses real module resolution (via the project's compilerOptions), so
   * a path-aliased internal import (e.g. "@app/domain") is correctly
   * NOT treated as an external package.
   */
  const buildImportBindingMap = (sf: ts.SourceFile): Map<ts.Symbol, string> => {
    const map = new Map<ts.Symbol, string>();
    ts.forEachChild(sf, (node) => {
      if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
      const spec = node.moduleSpecifier.text;
      if (!isExternalImport(spec, sf.fileName)) return;

      const pkgName = packageRootName(spec);
      externalPackages.add(pkgName);

      const clause = node.importClause;
      if (!clause) return;
      if (clause.name) {
        const sym = checker.getSymbolAtLocation(clause.name);
        if (sym) map.set(sym, pkgName);
      }
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          const sym = checker.getSymbolAtLocation(clause.namedBindings.name);
          if (sym) map.set(sym, pkgName);
        } else {
          for (const specifier of clause.namedBindings.elements) {
            const sym = checker.getSymbolAtLocation(specifier.name);
            if (sym) map.set(sym, pkgName);
          }
        }
      }
    });
    return map;
  };

  // Pass 2: build SourceFile/SourceSymbol entries and dependency edges.
  for (const sf of program.getSourceFiles()) {
    if (!projectFileSet.has(path.resolve(sf.fileName))) continue;
    const rel = relPath(sf.fileName);
    const symbols: SourceSymbol[] = [];
    const importBindings = buildImportBindingMap(sf);

    // re-exports (barrel files): `export { X } from "./y"`, `export * from "./y"`.
    // Only internal (non-external) targets are recorded — re-exporting a
    // third-party package doesn't affect module-boundary classification.
    const reExports: string[] = [];
    // every internal file this file imports (static imports — including
    // `import type`, side-effect imports and `import x = require()` — plus
    // re-exports), regardless of whether / how the binding is used.
    const imports = new Set<string>();
    ts.forEachChild(sf, (node) => {
      let spec: string | undefined;
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        spec = node.moduleSpecifier.text;
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        spec = node.moduleSpecifier.text;
      } else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference) &&
        ts.isStringLiteral(node.moduleReference.expression)
      ) {
        spec = node.moduleReference.expression.text;
      }
      if (spec === undefined) return;
      const targetFile = resolveInternalFile(spec, sf.fileName);
      if (!targetFile) return;
      imports.add(targetFile);
      if (ts.isExportDeclaration(node)) reExports.push(targetFile);
    });

    for (const { node, modifierNode, nameNode, kind } of topLevelDecls(sf)) {
      const name = nameNode.text;
      const id = `${rel}#${name}`;
      const decorators = (ts.canHaveDecorators(modifierNode) ? ts.getDecorators(modifierNode) : undefined)?.map(
        (d) => `@${d.expression.getText(sf)}`
      );

      const { line, character } = sf.getLineAndCharacterOfPosition(nameNode.getStart(sf));

      symbols.push({
        id,
        kind,
        name,
        file: rel,
        exported: isExported(modifierNode),
        decorators,
        line: line + 1,
        column: character + 1,
      });
      graph.addNode(id);

      const handledTypeRefs = new Set<ts.TypeReferenceNode>();
      // targets already linked from this declaration, so a value usage of
      // something already reached via a type/heritage edge isn't duplicated
      const linkedTargets = new Set<string>();
      const addEdge = (target: ts.TypeReferenceNode, type: "extends" | "implements" | "injects" | "dependsOn") => {
        const targetId = resolveTypeRefTarget(target);
        handledTypeRefs.add(target);
        if (targetId && targetId !== id) {
          linkedTargets.add(targetId);
          graph.addEdge({ from: id, to: targetId, type, file: rel });
        }
      };

      // heritage clauses: extends / implements
      const heritage = (node as ts.ClassDeclaration | ts.InterfaceDeclaration).heritageClauses;
      for (const clause of heritage ?? []) {
        const type = clause.token === ts.SyntaxKind.ExtendsKeyword ? "extends" : "implements";
        for (const t of clause.types) {
          if (ts.isExpressionWithTypeArguments(t)) {
            const sym = checker.getSymbolAtLocation(t.expression);
            const resolved = sym && sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
            const targetId = resolved && declaredSymbols.get(resolved);
            if (targetId && targetId !== id) {
              linkedTargets.add(targetId);
              graph.addEdge({ from: id, to: targetId, type, file: rel });
            }
          }
        }
      }

      // constructor parameters -> injects
      if (ts.isClassDeclaration(node)) {
        for (const member of node.members) {
          if (ts.isConstructorDeclaration(member)) {
            for (const param of member.parameters) {
              if (param.type && ts.isTypeReferenceNode(param.type)) {
                addEdge(param.type, "injects");
              }
            }
          }
        }
      }

      // any other type reference inside the declaration -> dependsOn,
      // and any identifier resolving to an imported external binding
      // -> imports (deduped per package per declaration).
      const importedPackagesSeen = new Set<string>();
      const visit = (n: ts.Node) => {
        if (ts.isTypeReferenceNode(n) && !handledTypeRefs.has(n)) {
          addEdge(n, "dependsOn");
        }
        if (ts.isIdentifier(n)) {
          const sym = checker.getSymbolAtLocation(n);
          const pkg = sym && importBindings.get(sym);
          if (pkg && !importedPackagesSeen.has(pkg)) {
            importedPackagesSeen.add(pkg);
            graph.addEdge({ from: id, to: `pkg:${pkg}`, type: "imports", file: rel });
          }
          // value usage of one of our own symbols: `new Db()`, `connect()`,
          // `pool.size`, passing a class as an argument, ...
          const targetId = resolveIdentifierTarget(n);
          if (targetId && targetId !== id && !linkedTargets.has(targetId)) {
            linkedTargets.add(targetId);
            const parent = n.parent;
            const type =
              ts.isNewExpression(parent) && parent.expression === n
                ? "creates"
                : ts.isCallExpression(parent) && parent.expression === n
                  ? "calls"
                  : "references";
            graph.addEdge({ from: id, to: targetId, type, file: rel });
          }
        }
        ts.forEachChild(n, visit);
      };
      ts.forEachChild(node, visit);
    }

    sourceFiles.push({
      path: rel,
      symbols,
      reExports: reExports.length ? reExports : undefined,
      imports: imports.size ? [...imports] : undefined,
    });
  }
}

/**
 * Analyze one or more TypeScript projects and produce a merged,
 * symbol-level SourceModel + DependencyGraph.
 *
 * - Pass `projects: [tsconfigPath, ...]` for monorepos: each project is
 *   compiled with its own real compilerOptions (so its own path aliases
 *   resolve correctly), and results are merged into one graph using
 *   paths relative to `workspaceRoot`.
 * - Pass `rootDir` for the simple single-project case; a tsconfig.json is
 *   auto-discovered by walking up from rootDir if present.
 *
 * Note: cross-project references that aren't plain relative imports
 * (e.g. package A importing from package B's dist output) are not
 * resolved across the project boundary in this prototype — each
 * tsconfig is compiled independently.
 */
export function analyze(options: AnalyzeOptions): AnalyzeResult {
  if (options.solution) {
    const { project, configPaths } = resolveSolution(options.solution);
    const workspaceRoot = options.workspaceRoot
      ? path.resolve(options.workspaceRoot)
      : commonAncestor(configPaths.map((c) => path.dirname(c)));

    const graph = new DependencyGraph();
    const sourceFiles: SourceFile[] = [];
    const externalPackages = new Set<string>();
    analyzeProject(project, workspaceRoot, graph, sourceFiles, externalPackages);

    return {
      source: {
        files: sourceFiles,
        packages: [...externalPackages].map((name) => ({ name, external: true as const })),
      },
      graph,
      projectsAnalyzed: configPaths,
    };
  }

  const usingExplicitProjects = !!options.projects?.length;
  const projects: ResolvedProject[] = usingExplicitProjects
    ? options.projects!.map(loadProject)
    : [resolveRootDirProject(options.rootDir ?? process.cwd(), options.files)];

  // Default workspaceRoot: for single-project rootDir mode, always the
  // rootDir itself (even if a tsconfig.json was auto-discovered further
  // up the tree) — otherwise architecture globs like "domain/**" would
  // silently stop matching anything and every rule would appear to pass.
  // For explicit multi-project mode, default to the common ancestor of
  // the projects' own directories.
  const workspaceRoot = options.workspaceRoot
    ? path.resolve(options.workspaceRoot)
    : usingExplicitProjects
      ? commonAncestor(projects.map((p) => p.baseDir))
      : path.resolve(options.rootDir ?? process.cwd());

  const graph = new DependencyGraph();
  const sourceFiles: SourceFile[] = [];
  const externalPackages = new Set<string>();

  for (const project of projects) {
    analyzeProject(project, workspaceRoot, graph, sourceFiles, externalPackages);
  }

  const source: SourceModel = {
    files: sourceFiles,
    packages: [...externalPackages].map((name) => ({ name, external: true as const })),
  };

  return {
    source,
    graph,
    projectsAnalyzed: projects.map((p) => p.configPath ?? `${p.baseDir} (no tsconfig found)`),
  };
}
