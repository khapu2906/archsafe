import { CreateUserUseCase } from "../application/CreateUserUseCase";

export class UserController {
  constructor(private createUserUseCase: CreateUserUseCase) {}
}
