import { WidgetStore } from "@acme/pkg-b/infrastructure/WidgetStore";

/**
 * Deliberate violation for the solution-mode demo: pkg-a reaches past
 * pkg-b's public entry point (which only exports Widget) straight into
 * pkg-b's infrastructure layer. TypeScript project references make this
 * import resolve to real source — proving the edge is visible at all is
 * exactly what solution mode is for — and ArchSafe's module boundary
 * check (independent of *how* the import was resolved) still catches it.
 */
export class BadUsage {
  constructor(private store: WidgetStore) {}
}
