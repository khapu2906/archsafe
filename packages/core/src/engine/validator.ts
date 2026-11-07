import type { Architecture, ArchElement } from "../model/element";
import { walkElements } from "../model/element";
import type { SourceModel } from "../model/source";
import { allSymbols } from "../model/source";
import type { DependencyGraph } from "../graph/graph";
import { matchesGlob } from "../graph/glob";
import type { Rule } from "../rules/types";
import type { Violation } from "./violation";
import { classify, enclosingModule } from "./classify";

/** All simple + qualified names of an element and its ancestors, self first. */
function ancestorNames(el: ArchElement): string[] {
  const names: string[] = [];
  let cur: ArchElement | null = el;
  while (cur) {
    names.push(cur.name, cur.qualifiedName);
    cur = cur.parent && cur.parent.kind !== "architecture" ? (cur.parent as ArchElement) : null;
  }
  return names;
}

function fileOfNode(nodeId: string): string {
  return nodeId.split("#")[0] ?? nodeId;
}

/** "@Controller(\"users\")" -> "Controller", "@Injectable" -> "Injectable". */
function decoratorName(raw: string): string {
  const withoutAt = raw.startsWith("@") ? raw.slice(1) : raw;
  const parenIndex = withoutAt.indexOf("(");
  return parenIndex === -1 ? withoutAt : withoutAt.slice(0, parenIndex);
}

export function validate(
  architecture: Architecture,
  source: SourceModel,
  graph: DependencyGraph,
  rules: Rule[]
): Violation[] {
  const violations: Violation[] = [];
  const { fileToElement, symbolToElement, modulePublicFiles } = classify(
    architecture,
    source
  );

  const forbidRules = rules.filter((r): r is Extract<Rule, { kind: "forbid" }> => r.kind === "forbid");
  const allowRules = rules.filter((r): r is Extract<Rule, { kind: "allow" }> => r.kind === "allow");
  const governedFromNames = new Set(allowRules.map((r) => r.from));
  const allowedTo = new Map<string, Set<string>>();
  for (const r of allowRules) {
    if (!allowedTo.has(r.from)) allowedTo.set(r.from, new Set());
    allowedTo.get(r.from)!.add(r.to);
  }

  // Modules with an explicit public API are always boundary-checked, even
  // without an explicit moduleBoundary() rule.
  const autoBoundaryModules = [...walkElements(architecture)]
    .filter((el) => el.kind === "module" && el.publicApi)
    .map((el) => el.qualifiedName);
  const boundaryModuleNames = new Set([
    ...rules.filter((r) => r.kind === "moduleBoundary").map((r) => (r as any).module),
    ...autoBoundaryModules,
  ]);

  const forbidPackageRules = rules.filter(
    (r): r is Extract<Rule, { kind: "forbidPackages" }> => r.kind === "forbidPackages"
  );

  // ---- 1) Edge-level checks: forbid / allow-list / module boundary / packages ----
  for (const edge of graph.getEdges()) {
    const fromEl = symbolToElement.get(edge.from);
    const toIsExternal = edge.to.startsWith("pkg:");
    const toEl = toIsExternal ? undefined : symbolToElement.get(edge.to);
    if (!fromEl) continue;

    const fromNames = ancestorNames(fromEl);

    // -- forbid --
    if (toEl) {
      const toNames = ancestorNames(toEl);
      for (const rule of forbidRules) {
        if (fromNames.includes(rule.from) && toNames.includes(rule.to)) {
          violations.push({
            rule,
            from: edge.from,
            to: edge.to,
            file: edge.file,
            message: `${rule.from} must not depend on ${rule.to} (${edge.from} -> ${edge.to})`,
          });
        }
      }

      // -- allow-list enforcement --
      const governedName = fromNames.find((n) => governedFromNames.has(n));
      if (governedName && fromEl.qualifiedName !== toEl.qualifiedName) {
        const allowed = allowedTo.get(governedName) ?? new Set();
        const isAllowed = toNames.some((n) => allowed.has(n));
        if (!isAllowed) {
          violations.push({
            rule: { kind: "allow", from: governedName, to: toEl.name },
            from: edge.from,
            to: edge.to,
            file: edge.file,
            message: `No rule allows ${governedName} -> ${toEl.name} (${edge.from} -> ${edge.to})`,
          });
        }
      }

      // -- module boundary --
      const toModule = enclosingModule(toEl);
      const fromModule = enclosingModule(fromEl);
      if (
        toModule &&
        boundaryModuleNames.has(toModule.qualifiedName) &&
        fromModule?.qualifiedName !== toModule.qualifiedName
      ) {
        const publicFiles = modulePublicFiles.get(toModule.qualifiedName) ?? new Set();
        const toFile = fileOfNode(edge.to);
        if (!publicFiles.has(toFile)) {
          violations.push({
            rule: { kind: "moduleBoundary", module: toModule.name },
            from: edge.from,
            to: edge.to,
            file: edge.file,
            message: `Module boundary violation: ${edge.from} reaches into ${toModule.name} outside its public API (${toFile})`,
          });
        }
      }
    }

    // -- forbidden external packages --
    if (toIsExternal) {
      const pkgName = edge.to.slice("pkg:".length);
      for (const rule of forbidPackageRules) {
        if (fromNames.includes(rule.scope) && rule.packages.includes(pkgName)) {
          violations.push({
            rule,
            from: edge.from,
            to: edge.to,
            file: edge.file,
            message: `${rule.scope} must not use package "${pkgName}" (${edge.from})`,
          });
        }
      }
    }
  }

  // ---- 2) Selector-based checks: mustResideIn / mustNotImport ----
  for (const rule of rules) {
    if (rule.kind === "mustResideIn") {
      for (const sym of allSymbols(source)) {
        if (rule.selector.kind !== "any" && sym.kind !== rule.selector.kind) continue;
        if (rule.selector.namePattern && !matchesGlob(sym.name, rule.selector.namePattern)) continue;
        if (rule.selector.pathGlob && !matchesGlob(sym.file, rule.selector.pathGlob)) continue;
        if (
          rule.selector.decoratorPattern &&
          !sym.decorators?.some((d) => matchesGlob(decoratorName(d), rule.selector.decoratorPattern!))
        )
          continue;
        if (!matchesGlob(sym.file, rule.pathGlob)) {
          violations.push({
            rule,
            from: sym.id,
            message: `${sym.name} must reside in "${rule.pathGlob}" but is in ${sym.file}`,
          });
        }
      }
    }

    if (rule.kind === "mustNotImport") {
      // one violation per (importing file, imported file) pair
      const reported = new Set<string>();
      const report = (fromFile: string, toFile: string, from: string, to: string) => {
        if (rule.selector.pathGlob && !matchesGlob(fromFile, rule.selector.pathGlob)) return;
        if (!matchesGlob(toFile, rule.targetGlob)) return;
        const key = `${fromFile}\0${toFile}`;
        if (reported.has(key)) return;
        reported.add(key);
        violations.push({
          rule,
          from,
          to,
          file: fromFile,
          message: `${fromFile} must not import "${rule.targetGlob}" (imports ${toFile})`,
        });
      };

      // file-level import list from the analyzer (internal imports, by
      // resolved path — catches aliases, type-only and unused imports)
      for (const f of source.files) {
        for (const toFile of f.imports ?? []) report(f.path, toFile, f.path, toFile);
      }
      // explicit "imports" edges in the graph (e.g. from custom analyzers)
      for (const edge of graph.getEdges()) {
        if (edge.type !== "imports" || !edge.file) continue;
        report(edge.file, fileOfNode(edge.to), edge.from, edge.to);
      }
    }
  }

  // ---- 3) Cycle detection ----
  for (const rule of rules) {
    if (rule.kind !== "noCycles") continue;
    const groupOf = (nodeId: string): string | undefined => {
      if (rule.scope === "symbol") return nodeId; // every symbol is its own group
      if (rule.scope === "file") return fileOfNode(nodeId);
      const el = symbolToElement.get(nodeId) ?? fileToElement.get(fileOfNode(nodeId));
      if (!el) return undefined;
      if (rule.scope === "module") return enclosingModule(el)?.qualifiedName;
      return el.qualifiedName;
    };
    const cycles = graph.findCycles(groupOf);
    for (const cycle of cycles) {
      violations.push({
        rule,
        message: `Circular ${rule.scope} dependency: ${cycle.join(" -> ")}`,
      });
    }
  }

  return violations;
}
