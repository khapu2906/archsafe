import { architecture, validate, DependencyGraph } from "@archsafe/core";
import type { SourceModel } from "@archsafe/core";

// identity module exposes only index.ts; order module reaches into its
// internals directly, which should be flagged.
const arch = architecture("My System")
  .module("identity", "src/modules/identity", (m) =>
    m
      .layer("domain", "domain/**")
      .layer("infrastructure", "infrastructure/**")
      .public("index.ts")
  )
  .module("order", "src/modules/order", (m) => m.layer("domain", "domain/**"))
  .build();

const source: SourceModel = {
  files: [
    { path: "src/modules/identity/index.ts", symbols: [{ id: "src/modules/identity/index.ts#IdentityApi", kind: "class", name: "IdentityApi", file: "src/modules/identity/index.ts", exported: true }] },
    { path: "src/modules/identity/infrastructure/UserTable.ts", symbols: [{ id: "src/modules/identity/infrastructure/UserTable.ts#UserTable", kind: "class", name: "UserTable", file: "src/modules/identity/infrastructure/UserTable.ts", exported: true }] },
    { path: "src/modules/order/domain/Order.ts", symbols: [{ id: "src/modules/order/domain/Order.ts#Order", kind: "class", name: "Order", file: "src/modules/order/domain/Order.ts", exported: true }] },
  ],
  packages: [],
};

const graph = new DependencyGraph();
// order -> identity's public API: OK
graph.addEdge({ from: "src/modules/order/domain/Order.ts#Order", to: "src/modules/identity/index.ts#IdentityApi", type: "dependsOn", file: "src/modules/order/domain/Order.ts" });
// order -> identity internals directly: should VIOLATE
graph.addEdge({ from: "src/modules/order/domain/Order.ts#Order", to: "src/modules/identity/infrastructure/UserTable.ts#UserTable", type: "dependsOn", file: "src/modules/order/domain/Order.ts" });

const violations = validate(arch, source, graph, []);
console.log(`violations: ${violations.length}`);
for (const v of violations) console.log(` - ${v.message}`);

if (violations.length !== 1) {
  throw new Error(`expected exactly 1 violation, got ${violations.length}`);
}
console.log("OK: module boundary enforcement works as expected");
