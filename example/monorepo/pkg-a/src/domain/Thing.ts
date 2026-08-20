import { Pool } from "pg";

/**
 * Deliberate violation for the monorepo demo: pkg-a's domain layer
 * reaches directly into "pg", which the shared architecture rule
 * (applied by simple layer name across every package) forbids.
 */
export class ThingRepository {
  constructor(private pool: Pool) {}
}
