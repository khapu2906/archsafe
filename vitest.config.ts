import { defineConfig } from "vitest/config";
import path from "node:path";

const dirname = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);

export default defineConfig({
  resolve: {
    alias: {
      "@archsafe/core": path.resolve(dirname, "packages/core/src/index.ts"),
      "@archsafe/typescript": path.resolve(dirname, "packages/typescript/src/index.ts"),
    },
  },
  test: {
    include: ["packages/*/test/**/*.test.ts"],
  },
});
