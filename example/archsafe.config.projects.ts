import { architecture, allow, forbid, forbidPackages, noCycles } from "@archsafe/core";

export default {
  architecture: architecture("My System")
    .layer("domain", "src/domain/**")
    .layer("application", "src/application/**")
    .layer("infrastructure", "src/infrastructure/**")
    .layer("presentation", "src/presentation/**")
    .build(),

  rules: [
    allow("presentation", "application"),
    allow("application", "domain"),
    allow("infrastructure", "domain"),
    forbid("domain", "application"),
    forbid("domain", "infrastructure"),
    forbidPackages("domain", "pg", "redis", "drizzle-orm"),
    noCycles("layer"),
  ],

  // explicit tsconfig-project mode (this is how a monorepo would list
  // several packages); paths in the layer globs above are relative to
  // workspaceRoot, which defaults to the tsconfig's own directory here.
  projects: ["./tsconfig.json"],
};
