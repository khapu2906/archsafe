import { Pool } from "pg";
import { PostgresUserRepository } from "../infrastructure/PostgresUserRepository";

/**
 * Deliberate architecture violation for the demo: domain code should
 * never reference an infrastructure-layer class directly.
 */
export class BadDomainService {
  constructor(
    private repo: PostgresUserRepository,
    private pool: Pool
  ) {}
}
