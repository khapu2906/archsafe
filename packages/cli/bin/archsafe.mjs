#!/usr/bin/env node
import { register } from "tsx/esm/api";

const unregister = register();
try {
  const { run } = await import("../src/cli.ts");
  const code = await run(process.argv.slice(2));
  process.exitCode = code;
} finally {
  unregister();
}
