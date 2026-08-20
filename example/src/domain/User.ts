export class User {
  constructor(
    public readonly id: string,
    public readonly email: string
  ) {}
}

export interface UserRepository {
  findById(id: string): Promise<User | undefined>;
}
