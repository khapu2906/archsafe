import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  architecture,
  allow,
  forbid,
  forbidPackages,
  noCycles,
  validate,
} from "@archsafe/core";
import { analyze } from "@archsafe/typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 1) Define the architecture (generic layer primitives — ArchSafe doesn't
//    know this happens to be "Clean Architecture").
const arch = architecture("My System")
  .layer("domain", "domain/**")
  .layer("application", "application/**")
  .layer("infrastructure", "infrastructure/**")
  .layer("presentation", "presentation/**")
  .build();

// 2) Define the rules.
const rules = [
  allow("presentation", "application"),
  allow("application", "domain"),
  allow("infrastructure", "domain"),
  forbid("domain", "application"),
  forbid("domain", "infrastructure"),
  forbidPackages("domain", "pg", "redis", "drizzle-orm"),
  noCycles("layer"),
];

// 3) Analyze the real source code (symbol-level, via ts.Program).
const { source, graph } = analyze({ rootDir: path.join(__dirname, "src") });

// 4) Validate the dependency graph against the rules.
const violations = validate(arch, source, graph, rules);

// 5) Print a CLI-style report.
console.log("ArchSafe\n");
console.log(`Architecture: ${arch.name}\n`);

console.log("Source");
console.log("─".repeat(50));
console.log(`Files:   ${source.files.length}`);
console.log(`Symbols: ${source.files.reduce((n, f) => n + f.symbols.length, 0)}`);
console.log(`Edges:   ${graph.getEdges().length}\n`);

console.log("Violations");
console.log("─".repeat(50));
if (violations.length === 0) {
  console.log("✓ none\n");
} else {
  for (const v of violations) {
    console.log(`✗ ${v.message}`);
  }
  console.log(`\n${violations.length} architecture violation(s)`);
}

console.log(
  violations.length === 0 ? "\nArchitecture check passed." : "\nArchitecture check failed."
);

process.exitCode = violations.length === 0 ? 0 : 1;
