import type { Architecture, SourceModel, DependencyGraph, Violation, ArchitectureMetrics } from "@archsafe/core";
import { allSymbols, computeMetrics } from "@archsafe/core";

const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";

function useColor(): boolean {
  return process.stdout.isTTY === true && !process.env.NO_COLOR;
}

function c(code: string, text: string): string {
  return useColor() ? `${code}${text}${RESET}` : text;
}

export function printCliReport(
  architecture: Architecture,
  source: SourceModel,
  graph: DependencyGraph,
  violations: Violation[]
): void {
  console.log(`\n${c(BOLD, "ArchSafe")}\n`);
  console.log(`Architecture: ${architecture.name}\n`);

  console.log("Source");
  console.log("─".repeat(50));
  console.log(`Files:   ${source.files.length}`);
  console.log(`Symbols: ${source.files.reduce((n, f) => n + f.symbols.length, 0)}`);
  console.log(`Edges:   ${graph.getEdges().length}`);

  console.log(`\nViolations`);
  console.log("─".repeat(50));

  if (violations.length === 0) {
    console.log(c(GREEN, "✓ none"));
  } else {
    const byRuleKind = new Map<string, Violation[]>();
    for (const v of violations) {
      const list = byRuleKind.get(v.rule.kind) ?? [];
      list.push(v);
      byRuleKind.set(v.rule.kind, list);
    }
    for (const [kind, list] of byRuleKind) {
      console.log(`\n${c(DIM, kind)} ${c(DIM, `(${list.length})`)}`);
      for (const v of list) {
        console.log(`  ${c(RED, "✗")} ${v.message}`);
      }
    }
  }

  console.log();
  if (violations.length === 0) {
    console.log(c(GREEN, "Architecture check passed."));
  } else {
    console.log(`${violations.length} architecture violation(s)`);
    console.log(c(RED, "Architecture check failed."));
  }
}

/** Stable-ish fingerprint for a violation, used for baseline and diff comparisons. */
export function fingerprint(v: { rule: { kind: string }; from?: string; to?: string; message: string }): string {
  return `${v.rule.kind}:${v.from ?? ""}->${v.to ?? ""}:${v.message}`;
}

export interface JsonReport {
  architecture: string;
  summary: { files: number; symbols: number; edges: number; violations: number };
  violations: Array<{ rule: string; message: string; from?: string; to?: string; file?: string }>;
  passed: boolean;
}

export function toJsonReport(
  architecture: Architecture,
  source: SourceModel,
  graph: DependencyGraph,
  violations: Violation[]
): JsonReport {
  return {
    architecture: architecture.name,
    summary: {
      files: source.files.length,
      symbols: source.files.reduce((n, f) => n + f.symbols.length, 0),
      edges: graph.getEdges().length,
      violations: violations.length,
    },
    violations: violations.map((v) => ({
      rule: v.rule.kind,
      message: v.message,
      from: v.from,
      to: v.to,
      file: v.file,
    })),
    passed: violations.length === 0,
  };
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * JUnit XML, for CI systems that render a "tests" tab from it (GitHub
 * Actions test reporters, GitLab, Jenkins). One `<testsuite>` per rule
 * kind, one `<testcase>` per violation (marked failed); a passing run
 * emits a single synthetic testcase so the suite isn't empty.
 */
export function toJUnitReport(architecture: Architecture, violations: Violation[]): string {
  const byRuleKind = new Map<string, Violation[]>();
  for (const v of violations) {
    const list = byRuleKind.get(v.rule.kind) ?? [];
    list.push(v);
    byRuleKind.set(v.rule.kind, list);
  }

  const suites =
    violations.length === 0
      ? [
          `  <testsuite name="${escapeXml(architecture.name)}" tests="1" failures="0">\n` +
            `    <testcase classname="${escapeXml(architecture.name)}" name="no violations"/>\n` +
            `  </testsuite>`,
        ]
      : [...byRuleKind.entries()].map(([kind, list]) => {
          const cases = list
            .map(
              (v) =>
                `    <testcase classname="${escapeXml(kind)}" name="${escapeXml(v.message)}">\n` +
                `      <failure message="${escapeXml(v.message)}"/>\n` +
                `    </testcase>`
            )
            .join("\n");
          return `  <testsuite name="${escapeXml(kind)}" tests="${list.length}" failures="${list.length}">\n${cases}\n  </testsuite>`;
        });

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<testsuites name="${escapeXml(architecture.name)}" tests="${violations.length || 1}" failures="${violations.length}">\n` +
    `${suites.join("\n")}\n` +
    `</testsuites>\n`
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Self-contained HTML report (inline CSS, no external assets) for sharing as a CI artifact. */
export function toHtmlReport(
  architecture: Architecture,
  source: SourceModel,
  graph: DependencyGraph,
  violations: Violation[]
): string {
  const files = source.files.length;
  const symbols = source.files.reduce((n, f) => n + f.symbols.length, 0);
  const edges = graph.getEdges().length;
  const passed = violations.length === 0;

  const byRuleKind = new Map<string, Violation[]>();
  for (const v of violations) {
    const list = byRuleKind.get(v.rule.kind) ?? [];
    list.push(v);
    byRuleKind.set(v.rule.kind, list);
  }

  const groups = [...byRuleKind.entries()]
    .map(
      ([kind, list]) =>
        `<section class="rule-group"><h3>${escapeHtml(kind)} <span class="count">(${list.length})</span></h3><ul>${list
          .map((v) => `<li>${escapeHtml(v.message)}</li>`)
          .join("")}</ul></section>`
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>ArchSafe report — ${escapeHtml(architecture.name)}</title>
<style>
  body { font-family: -apple-system, "Segoe UI", sans-serif; max-width: 860px; margin: 2rem auto; padding: 0 1rem; color: #1a1a1a; }
  h1 { font-size: 1.5rem; }
  .summary { display: flex; gap: 2rem; margin: 1.5rem 0; }
  .summary div { font-size: .85rem; color: #555; }
  .summary strong { display: block; font-size: 1.4rem; color: #111; }
  .status { display: inline-block; padding: .25rem .75rem; border-radius: 999px; font-weight: 600; font-size: .85rem; }
  .status.pass { background: #e6f7ec; color: #157347; }
  .status.fail { background: #fdecea; color: #b02a1e; }
  .rule-group { margin: 1.5rem 0; }
  .rule-group h3 { margin-bottom: .5rem; font-size: 1rem; }
  .count { color: #888; font-weight: 400; }
  ul { margin: 0; padding-left: 1.25rem; }
  li { margin: .25rem 0; font-family: ui-monospace, monospace; font-size: .85rem; }
</style>
</head>
<body>
<h1>ArchSafe — ${escapeHtml(architecture.name)}</h1>
<span class="status ${passed ? "pass" : "fail"}">${passed ? "PASSED" : `${violations.length} violation(s)`}</span>
<div class="summary">
  <div><strong>${files}</strong>files</div>
  <div><strong>${symbols}</strong>symbols</div>
  <div><strong>${edges}</strong>edges</div>
  <div><strong>${violations.length}</strong>violations</div>
</div>
${passed ? "<p>No violations.</p>" : groups}
</body>
</html>
`;
}

export interface DiffResult {
  base: string;
  newViolations: Violation[];
  fixedViolations: Violation[];
  /** violations present on both sides — pre-existing, not this PR's doing */
  unchangedCount: number;
  passed: boolean;
}

export interface DiffJsonReport {
  base: string;
  newViolations: JsonReport["violations"];
  fixedViolations: JsonReport["violations"];
  unchangedCount: number;
  passed: boolean;
}

function toViolationSummaries(violations: Violation[]): JsonReport["violations"] {
  return violations.map((v) => ({ rule: v.rule.kind, message: v.message, from: v.from, to: v.to, file: v.file }));
}

export function toDiffJsonReport(diff: DiffResult): DiffJsonReport {
  return {
    base: diff.base,
    newViolations: toViolationSummaries(diff.newViolations),
    fixedViolations: toViolationSummaries(diff.fixedViolations),
    unchangedCount: diff.unchangedCount,
    passed: diff.passed,
  };
}

export function printDiffReport(diff: DiffResult): void {
  console.log(`\n${c(BOLD, "ArchSafe diff")} ${c(DIM, `(base: ${diff.base})`)}\n`);

  if (diff.newViolations.length === 0) {
    console.log(c(GREEN, "✓ no new violations"));
  } else {
    console.log(`${c(RED, "New violations")} ${c(DIM, `(${diff.newViolations.length})`)}`);
    for (const v of diff.newViolations) console.log(`  ${c(RED, "✗")} ${v.message}`);
  }

  if (diff.fixedViolations.length > 0) {
    console.log(`\n${c(GREEN, "Fixed violations")} ${c(DIM, `(${diff.fixedViolations.length})`)}`);
    for (const v of diff.fixedViolations) console.log(`  ${c(GREEN, "✓")} ${v.message}`);
  }

  if (diff.unchangedCount > 0) {
    console.log(`\n(${diff.unchangedCount} pre-existing violation(s), unchanged by this diff)`);
  }

  console.log();
  console.log(
    diff.passed ? c(GREEN, "No new architecture violations.") : c(RED, "New architecture violations introduced.")
  );
}

const SARIF_RULE_DESCRIPTIONS: Record<string, string> = {
  forbid: "A forbidden dependency between architectural elements.",
  allow: "A dependency not covered by any allow rule for its scope.",
  forbidPackages: "Use of a forbidden external package from a governed scope.",
  moduleBoundary: "A dependency reaching past a module's declared public API.",
  mustResideIn: "A symbol declared outside the path its selector requires.",
  mustNotImport: "A file importing a path its selector forbids.",
  noCycles: "A circular dependency.",
};

/**
 * SARIF 2.1.0 report, for GitHub code scanning (or any SARIF-consuming
 * tool). Each result is anchored to a physical location when the
 * violating symbol's declaration site is known (line/column come from
 * the TypeScript analyzer), so violations show up as inline PR
 * annotations rather than just a flat list.
 */
export interface MetricsReport {
  architecture: string;
  score: number;
  elements: ArchitectureMetrics["elements"];
}

export function toMetricsReport(
  architecture: Architecture,
  source: SourceModel,
  graph: DependencyGraph
): MetricsReport {
  const { elements, score } = computeMetrics(architecture, source, graph);
  return { architecture: architecture.name, score, elements };
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export function printMetricsReport(architecture: Architecture, source: SourceModel, graph: DependencyGraph): void {
  const { elements, score } = computeMetrics(architecture, source, graph);

  console.log(`\n${c(BOLD, "ArchSafe metrics")}\n`);
  console.log(`Architecture: ${architecture.name}\n`);

  const header = ["Element", "Kind", "Symbols", "Ca", "Ce", "Instability", "Abstractness", "Distance"];
  const rows = elements.map((e) => [
    e.element,
    e.kind,
    String(e.symbols),
    String(e.afferentCoupling),
    String(e.efferentCoupling),
    pct(e.instability),
    pct(e.abstractness),
    e.distance.toFixed(2),
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i])).join("  ");

  console.log(c(DIM, line(header)));
  for (const row of rows) console.log(line(row));

  console.log(`\nScore: ${c(score >= 0.7 ? GREEN : score >= 0.4 ? DIM : RED, score.toFixed(2))} (1.00 = healthiest)`);
}

export function toSarifReport(source: SourceModel, violations: Violation[]): object {
  const symbolById = new Map(allSymbols(source).map((s) => [s.id, s]));
  const ruleIds = [...new Set(violations.map((v) => v.rule.kind))];

  return {
    $schema: "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "ArchSafe",
            informationUri: "https://github.com/khapu2906/archsafe",
            rules: ruleIds.map((id) => ({
              id,
              shortDescription: { text: SARIF_RULE_DESCRIPTIONS[id] ?? id },
            })),
          },
        },
        results: violations.map((v) => {
          const symbol = v.from ? symbolById.get(v.from) : undefined;
          const file = symbol?.file ?? v.file;
          const region = symbol?.line ? { startLine: symbol.line, startColumn: symbol.column ?? 1 } : undefined;

          return {
            ruleId: v.rule.kind,
            level: "error",
            message: { text: v.message },
            locations: file
              ? [
                  {
                    physicalLocation: {
                      artifactLocation: { uri: file },
                      ...(region ? { region } : {}),
                    },
                  },
                ]
              : [],
          };
        }),
      },
    ],
  };
}
