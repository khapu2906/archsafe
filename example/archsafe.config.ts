import { architecture, allow, forbid, forbidPackages, noCycles } from "@archsafe/core";

export default {
  architecture: architecture("My System")
    .layer("domain", "domain/**")
    .layer("application", "application/**")
    .layer("infrastructure", "infrastructure/**")
    .layer("presentation", "presentation/**")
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

  // resolved relative to this config file
  rootDir: "./src",
};
