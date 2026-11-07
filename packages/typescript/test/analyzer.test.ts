import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { analyze } from "@archsafe/typescript";

const tmpDirs: string[] = [];

/** Write a fixture tree of { relativePath: content } into a fresh temp dir. */
function writeFixture(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archsafe-test-"));
  tmpDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("analyze: basic symbol + relationship extraction", () => {
  it("extracts classes, interfaces, functions and enums", () => {
    const dir = writeFixture({
      "src/domain/User.ts": `
        export class User {}
        export interface UserRepository {}
        export function createUser() {}
        export enum Role { Admin, Member }
      `,
    });
    const { source } = analyze({ rootDir: path.join(dir, "src") });
    const kinds = source.files[0].symbols.map((s) => `${s.kind}:${s.name}`).sort();
    expect(kinds).toEqual(["class:User", "enum:Role", "function:createUser", "interface:UserRepository"]);
  });

  it("treats multiple symbols in one file as separate dependency units (doc §8)", () => {
    const dir = writeFixture({
      "src/User.ts": `
        export class UserService {
          constructor(private repo: UserRepository) {}
        }
        export interface UserRepository {}
        export class UserMapper {}
      `,
    });
    const { graph } = analyze({ rootDir: path.join(dir, "src") });
    // UserService depends on UserRepository, but UserMapper (same file) does not
    const fromUserService = graph.edgesFrom("User.ts#UserService");
    expect(fromUserService.some((e) => e.to === "User.ts#UserRepository")).toBe(true);
    expect(graph.edgesFrom("User.ts#UserMapper")).toEqual([]);
  });

  it("resolves extends / implements edges", () => {
    const dir = writeFixture({
      "src/domain/User.ts": `export interface UserRepository {}`,
      "src/infra/PostgresUserRepository.ts": `
        import { UserRepository } from "../domain/User";
        export class PostgresUserRepository implements UserRepository {}
      `,
    });
    const { graph } = analyze({ rootDir: path.join(dir, "src") });
    const edges = graph.edgesFrom("infra/PostgresUserRepository.ts#PostgresUserRepository");
    expect(edges.some((e) => e.type === "implements" && e.to === "domain/User.ts#UserRepository")).toBe(true);
  });

  it("resolves constructor-injection edges", () => {
    const dir = writeFixture({
      "src/domain/User.ts": `export interface UserRepository {}`,
      "src/app/CreateUser.ts": `
        import { UserRepository } from "../domain/User";
        export class CreateUser {
          constructor(private repo: UserRepository) {}
        }
      `,
    });
    const { graph } = analyze({ rootDir: path.join(dir, "src") });
    const edges = graph.edgesFrom("app/CreateUser.ts#CreateUser");
    expect(edges.some((e) => e.type === "injects" && e.to === "domain/User.ts#UserRepository")).toBe(true);
  });
});

describe("analyze: package edge precision (regression — was: every symbol in a file got every package)", () => {
  it("only attributes an external-package edge to the symbol that actually uses it", () => {
    const dir = writeFixture({
      "src/domain/Mixed.ts": `
        import { Pool } from "pg";
        export class UsesPg {
          constructor(private pool: Pool) {}
        }
        export class DoesNotUsePg {
          describe(): string { return "clean"; }
        }
      `,
    });
    const { graph } = analyze({ rootDir: path.join(dir, "src") });
    const usesPgEdges = graph.edgesFrom("domain/Mixed.ts#UsesPg");
    const cleanEdges = graph.edgesFrom("domain/Mixed.ts#DoesNotUsePg");

    expect(usesPgEdges.some((e) => e.to === "pkg:pg")).toBe(true);
    expect(cleanEdges.some((e) => e.to === "pkg:pg")).toBe(false);
  });

  it("attributes a scoped package to its root name, not the full subpath", () => {
    const dir = writeFixture({
      "src/A.ts": `
        import { Injectable } from "@nestjs/common/decorators";
        @Injectable()
        export class A {}
      `,
    });
    const { source, graph } = analyze({ rootDir: path.join(dir, "src") });
    expect(source.packages.map((p) => p.name)).toContain("@nestjs/common");
    const edges = graph.edgesFrom("A.ts#A");
    expect(edges.some((e) => e.to === "pkg:@nestjs/common")).toBe(true);
  });
});

describe("analyze: tsconfig / path-alias resolution (regression — was: silently dropped aliased edges, and workspaceRoot mismatch made rules silently stop matching)", () => {
  it("resolves an import through a tsconfig path alias", () => {
    const dir = writeFixture({
      "tsconfig.json": JSON.stringify({
        compilerOptions: { baseUrl: "./src", paths: { "@domain/*": ["domain/*"] } },
        include: ["src/**/*.ts"],
      }),
      "src/domain/User.ts": `export interface UserRepository {}`,
      "src/app/CreateUser.ts": `
        import { UserRepository } from "@domain/User";
        export class CreateUser {
          constructor(private repo: UserRepository) {}
        }
      `,
    });
    const { graph } = analyze({ rootDir: path.join(dir, "src") });
    const edges = graph.edgesFrom("app/CreateUser.ts#CreateUser");
    expect(edges.some((e) => e.type === "injects" && e.to === "domain/User.ts#UserRepository")).toBe(true);
  });

  it("keeps file paths relative to rootDir even when tsconfig.json is auto-discovered further up the tree", () => {
    // This is the exact bug found manually: workspaceRoot defaulted to the
    // tsconfig's own directory instead of rootDir, so "domain/**" stopped
    // matching "src/domain/User.ts" and every rule silently passed.
    const dir = writeFixture({
      "tsconfig.json": JSON.stringify({ compilerOptions: {}, include: ["src/**/*.ts"] }),
      "src/domain/User.ts": `export class User {}`,
    });
    const { source } = analyze({ rootDir: path.join(dir, "src") });
    expect(source.files.map((f) => f.path)).toEqual(["domain/User.ts"]);
  });

  it("does NOT mistake a path-aliased internal import for an external package", () => {
    const dir = writeFixture({
      "tsconfig.json": JSON.stringify({
        compilerOptions: { baseUrl: "./src", paths: { "@domain/*": ["domain/*"] } },
        include: ["src/**/*.ts"],
      }),
      "src/domain/User.ts": `export class User {}`,
      "src/app/A.ts": `
        import { User } from "@domain/User";
        export class A { u?: User; }
      `,
    });
    const { source } = analyze({ rootDir: path.join(dir, "src") });
    expect(source.packages.map((p) => p.name)).not.toContain("@domain/User");
    expect(source.packages).toEqual([]);
  });
});

describe("analyze: barrel re-exports (for module-boundary resolution)", () => {
  it("records which internal files a barrel index.ts re-exports from", () => {
    const dir = writeFixture({
      "src/domain/Thing.ts": `export class Thing {}`,
      "src/index.ts": `export { Thing } from "./domain/Thing";`,
    });
    const { source } = analyze({ rootDir: path.join(dir, "src") });
    const barrel = source.files.find((f) => f.path === "index.ts");
    expect(barrel?.reExports).toEqual(["domain/Thing.ts"]);
  });

  it("does not record a re-export of an external package as an internal reExport", () => {
    const dir = writeFixture({
      "src/index.ts": `export { Pool } from "pg";`,
    });
    const { source } = analyze({ rootDir: path.join(dir, "src") });
    const barrel = source.files.find((f) => f.path === "index.ts");
    expect(barrel?.reExports ?? []).toEqual([]);
  });
});

describe("analyze: solution mode (TypeScript project references)", () => {
  it("resolves a cross-package import via package name to real source, not a stub", () => {
    // pkg-a's tsconfig has "references" to pkg-b (the standard TS
    // project-references monorepo shape). pkg-a imports pkg-b by package
    // name, the way it would after a real build resolves it via
    // node_modules -> dist/*.d.ts. Without solution mode this edge would
    // be invisible; solution mode should redirect it to pkg-b's real
    // source file.
    const dir = writeFixture({
      "pkg-b/package.json": JSON.stringify({ name: "@acme/pkg-b" }),
      "pkg-b/tsconfig.json": JSON.stringify({
        compilerOptions: { composite: true, declaration: true },
        include: ["src/**/*.ts"],
      }),
      "pkg-b/src/index.ts": `export interface Widget {}`,

      "pkg-a/package.json": JSON.stringify({ name: "@acme/pkg-a" }),
      "pkg-a/tsconfig.json": JSON.stringify({
        compilerOptions: { composite: true },
        include: ["src/**/*.ts"],
        references: [{ path: "../pkg-b" }],
      }),
      "pkg-a/src/index.ts": `
        import { Widget } from "@acme/pkg-b";
        export class WidgetHolder {
          constructor(private widget: Widget) {}
        }
      `,
    });

    const { source, graph, projectsAnalyzed } = analyze({
      solution: path.join(dir, "pkg-a/tsconfig.json"),
      workspaceRoot: dir,
    });

    expect(projectsAnalyzed).toHaveLength(2);
    expect(source.files.map((f) => f.path).sort()).toEqual(["pkg-a/src/index.ts", "pkg-b/src/index.ts"]);

    const edges = graph.edgesFrom("pkg-a/src/index.ts#WidgetHolder");
    expect(edges.some((e) => e.type === "injects" && e.to === "pkg-b/src/index.ts#Widget")).toBe(true);

    // and it must NOT be misclassified as an external "pkg:@acme/pkg-b" edge
    expect(edges.some((e) => e.to === "pkg:@acme/pkg-b")).toBe(false);
    expect(source.packages).toEqual([]);
  });

  it("still treats a genuinely external package as external inside a solution", () => {
    const dir = writeFixture({
      "pkg-b/package.json": JSON.stringify({ name: "@acme/pkg-b" }),
      "pkg-b/tsconfig.json": JSON.stringify({ compilerOptions: { composite: true }, include: ["src/**/*.ts"] }),
      "pkg-b/src/index.ts": `export class Widget {}`,

      "pkg-a/package.json": JSON.stringify({ name: "@acme/pkg-a" }),
      "pkg-a/tsconfig.json": JSON.stringify({
        compilerOptions: { composite: true },
        include: ["src/**/*.ts"],
        references: [{ path: "../pkg-b" }],
      }),
      "pkg-a/src/index.ts": `
        import { Pool } from "pg";
        export class Db {
          constructor(private pool: Pool) {}
        }
      `,
    });

    const { source, graph } = analyze({ solution: path.join(dir, "pkg-a/tsconfig.json"), workspaceRoot: dir });
    expect(source.packages.map((p) => p.name)).toEqual(["pg"]);
    const edges = graph.edgesFrom("pkg-a/src/index.ts#Db");
    expect(edges.some((e) => e.to === "pkg:pg")).toBe(true);
  });
});

describe("analyze: multi-project (monorepo) merge", () => {
  it("merges two independently-configured tsconfig projects without id collisions", () => {
    const dir = writeFixture({
      "pkg-a/tsconfig.json": JSON.stringify({ compilerOptions: {}, include: ["src/**/*.ts"] }),
      "pkg-a/src/domain/Thing.ts": `
        import { Pool } from "pg";
        export class ThingRepository { constructor(private pool: Pool) {} }
      `,
      "pkg-b/tsconfig.json": JSON.stringify({ compilerOptions: {}, include: ["src/**/*.ts"] }),
      "pkg-b/src/domain/Thing.ts": `export class Widget {}`,
    });

    const { source, graph, projectsAnalyzed } = analyze({
      projects: [path.join(dir, "pkg-a/tsconfig.json"), path.join(dir, "pkg-b/tsconfig.json")],
      workspaceRoot: dir,
    });

    expect(projectsAnalyzed).toHaveLength(2);
    expect(source.files.map((f) => f.path).sort()).toEqual([
      "pkg-a/src/domain/Thing.ts",
      "pkg-b/src/domain/Thing.ts",
    ]);

    const aEdges = graph.edgesFrom("pkg-a/src/domain/Thing.ts#ThingRepository");
    const bEdges = graph.edgesFrom("pkg-b/src/domain/Thing.ts#Widget");
    expect(aEdges.some((e) => e.to === "pkg:pg")).toBe(true);
    expect(bEdges).toEqual([]);
  });
});

describe("analyze: symbol source locations (for SARIF / editor annotations)", () => {
  it("captures the 1-indexed line and column of a declaration's name", () => {
    const dir = writeFixture({
      "src/A.ts": `
export class First {}
export class Second {}
`,
    });
    const { source } = analyze({ rootDir: path.join(dir, "src") });
    const first = source.files[0].symbols.find((s) => s.name === "First");
    const second = source.files[0].symbols.find((s) => s.name === "Second");
    // line 1 is blank (template literal starts with \n)
    expect(first?.line).toBe(2);
    expect(second?.line).toBe(3);
    expect(first?.column).toBe(14); // "export class " is 13 chars
  });
});

describe("analyze: value usages + file imports (regression — was: only type-position references produced edges, and internal imports were never recorded, so `new X()` / `fn()` / aliased imports slipped past forbid & mustNotImport)", () => {
  const fixture = () =>
    writeFixture({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          target: "ES2020",
          module: "ESNext",
          moduleResolution: "Bundler",
          baseUrl: ".",
          paths: { "@infra/*": ["src/infrastructure/*"] },
        },
        include: ["src"],
      }),
      "src/infrastructure/Db.ts": `
        export class Db { query() {} }
        export function connect(): void {}
        export const pool = { size: 1 };
      `,
      "src/domain/ValueUse.ts": `
        import { Db, connect, pool } from "@infra/Db";
        export class ValueUse { run() { const d = new Db(); connect(); return pool.size; } }
      `,
      "src/domain/ArrowUse.ts": `
        import { connect } from "../infrastructure/Db";
        export const start = () => connect();
      `,
      "src/domain/TypeOnly.ts": `
        import type { Db } from "@infra/Db";
        export interface Holder { db: Db }
      `,
      "src/domain/Unused.ts": `
        import "../infrastructure/Db";
        export class Unused {}
      `,
    });

  it("creates edges for `new`, calls and plain references to internal symbols (incl. via path alias)", () => {
    const dir = fixture();
    const { graph } = analyze({ rootDir: path.join(dir, "src") });
    const edges = graph.edgesFrom("domain/ValueUse.ts#ValueUse").map((e) => `${e.type}:${e.to}`).sort();
    expect(edges).toEqual([
      "calls:infrastructure/Db.ts#connect",
      "creates:infrastructure/Db.ts#Db",
      "references:infrastructure/Db.ts#pool",
    ]);
  });

  it("treats top-level variables as symbols so code in their initializers is analyzed", () => {
    const dir = fixture();
    const { source, graph } = analyze({ rootDir: path.join(dir, "src") });
    const arrowFile = source.files.find((f) => f.path === "domain/ArrowUse.ts")!;
    expect(arrowFile.symbols.map((s) => `${s.kind}:${s.name}:${s.exported}`)).toEqual(["variable:start:true"]);
    expect(graph.edgesFrom("domain/ArrowUse.ts#start").map((e) => e.to)).toEqual(["infrastructure/Db.ts#connect"]);
  });

  it("records every internal import per file — relative, aliased, type-only and side-effect", () => {
    const dir = fixture();
    const { source } = analyze({ rootDir: path.join(dir, "src") });
    const importsOf = (p: string) => source.files.find((f) => f.path === p)?.imports;
    expect(importsOf("domain/ValueUse.ts")).toEqual(["infrastructure/Db.ts"]);
    expect(importsOf("domain/ArrowUse.ts")).toEqual(["infrastructure/Db.ts"]);
    expect(importsOf("domain/TypeOnly.ts")).toEqual(["infrastructure/Db.ts"]);
    expect(importsOf("domain/Unused.ts")).toEqual(["infrastructure/Db.ts"]);
    expect(importsOf("infrastructure/Db.ts")).toBeUndefined();
  });
});
