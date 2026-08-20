import { User, UserRepository } from "@domain/User";

export class CreateUserUseCase {
  constructor(private userRepository: UserRepository) {}

  async execute(id: string, email: string): Promise<User> {
    const user = new User(id, email);
    return user;
  }
}
