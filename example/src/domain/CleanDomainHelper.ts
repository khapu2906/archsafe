import { Pool } from "pg";
import { User } from "./User";

/**
 * This class is imported alongside `Pool` in the same file but never
 * actually references it — it must NOT be flagged by
 * forbidPackages("domain", "pg"), proving that package edges are
 * attributed per-identifier-usage, not per-file.
 */
export class CleanDomainHelper {
  describe(user: User): string {
    return `${user.id}: ${user.email}`;
  }
}
