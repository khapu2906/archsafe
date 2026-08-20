import { Pool } from "pg";
import { User, UserRepository } from "../domain/User";

export class PostgresUserRepository implements UserRepository {
  constructor(private pool: Pool) {}

  async findById(id: string): Promise<User | undefined> {
    return undefined;
  }
}
