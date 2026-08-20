import { describe, it, expect } from "vitest";
import type { SourceModel, Violation } from "@archsafe/core";
import { architecture, DependencyGraph } from "@archsafe/core";
import { toJsonReport, toSarifReport, toMetricsReport, toHtmlReport, toJUnitReport } from "../src/report.js";

const source: SourceModel = {
  files: [
    {
      path: "domain/BadService.ts",
      symbols: [
        {
          id: "domain/BadService.ts#BadService",
          kind: "class",
          name: "BadService",
          file: "domain/BadService.ts",
          exported: true,
          line: 8,
          column: 14,
        },
      ],
    },
  ],
  packages: [],
};

const violations: Violation[] = [
  {
    rule: { kind: "forbid", from: "domain", to: "infrastructure" },
    from: "domain/BadService.ts#BadService",
    to: "infrastructure/Repo.ts#Repo",
    file: "domain/BadService.ts",
    message: "domain must not depend on infrastructure",
  },
  {
    rule: { kind: "noCycles", scope: "layer" },
    message: "Circular layer dependency: domain -> infrastructure -> domain",
  },
];

describe("toJsonReport", () => {
  it("summarizes counts and maps violations to plain objects", () => {
    const report = toJsonReport(
      { kind: "architecture", name: "My System", children: [] },
      source,
      { getEdges: () => [] } as any,
      violations
    );
    expect(report.architecture).toBe("My System");
    expect(report.summary.violations).toBe(2);
    expect(report.passed).toBe(false);
    expect(report.violations[0]).toMatchObject({ rule: "forbid", from: "domain/BadService.ts#BadService" });
  });
});

describe("toSarifReport", () => {
  it("produces a valid SARIF 2.1.0 shape", () => {
    const sarif = toSarifReport(source, violations) as any;
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs).toHaveLength(1);
    expect(sarif.runs[0].tool.driver.name).toBe("ArchSafe");
  });

  it("lists each distinct rule kind once under tool.driver.rules", () => {
    const sarif = toSarifReport(source, violations) as any;
    const ruleIds = sarif.runs[0].tool.driver.rules.map((r: any) => r.id);
    expect(ruleIds.sort()).toEqual(["forbid", "noCycles"]);
  });

  it("anchors a result to the violating symbol's real line/column", () => {
    const sarif = toSarifReport(source, violations) as any;
    const forbidResult = sarif.runs[0].results.find((r: any) => r.ruleId === "forbid");
    expect(forbidResult.locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: "domain/BadService.ts" },
      region: { startLine: 8, startColumn: 14 },
    });
  });

  it("falls back to an empty locations array when a violation has no file (e.g. a cycle)", () => {
    const sarif = toSarifReport(source, violations) as any;
    const cycleResult = sarif.runs[0].results.find((r: any) => r.ruleId === "noCycles");
    expect(cycleResult.locations).toEqual([]);
  });

  it("uses the violation's file with no region when the symbol has no captured line (defensive)", () => {
    const noLineSource: SourceModel = {
      files: [{ path: "a.ts", symbols: [{ id: "a.ts#A", kind: "class", name: "A", file: "a.ts", exported: true }] }],
      packages: [],
    };
    const v: Violation[] = [
      { rule: { kind: "forbid", from: "x", to: "y" }, from: "a.ts#A", file: "a.ts", message: "msg" },
    ];
    const sarif = toSarifReport(noLineSource, v) as any;
    expect(sarif.runs[0].results[0].locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: "a.ts" },
    });
  });
});

describe("toHtmlReport", () => {
  it("embeds the architecture name, summary counts, and violation messages", () => {
    const html = toHtmlReport(
      { kind: "architecture", name: "My System", children: [] },
      source,
      { getEdges: () => [] } as any,
      violations
    );
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("My System");
    expect(html).toContain("domain must not depend on infrastructure");
    expect(html).toContain("2</strong>violations");
  });

  it("escapes HTML-significant characters in violation messages", () => {
    const html = toHtmlReport(
      { kind: "architecture", name: "My System", children: [] },
      source,
      { getEdges: () => [] } as any,
      [{ rule: { kind: "forbid", from: "a", to: "b" }, message: `A<script>alert("x")</script>` }]
    );
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });

  it("renders a passing state distinctly with no rule groups", () => {
    const html = toHtmlReport(
      { kind: "architecture", name: "My System", children: [] },
      source,
      { getEdges: () => [] } as any,
      []
    );
    expect(html).toContain("PASSED");
    expect(html).toContain("No violations.");
  });
});

describe("toJUnitReport", () => {
  it("produces one testsuite per rule kind with one failing testcase per violation", () => {
    const xml = toJUnitReport({ kind: "architecture", name: "My System", children: [] }, violations);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<testsuites name="My System" tests="2" failures="2">');
    expect(xml).toContain('<testsuite name="forbid" tests="1" failures="1">');
    expect(xml).toContain('<testsuite name="noCycles" tests="1" failures="1">');
    expect((xml.match(/<failure/g) ?? []).length).toBe(2);
  });

  it("emits a single passing testcase when there are no violations", () => {
    const xml = toJUnitReport({ kind: "architecture", name: "My System", children: [] }, []);
    expect(xml).toContain('tests="1" failures="0"');
    expect(xml).toContain('name="no violations"');
    expect(xml).not.toContain("<failure");
  });

  it("escapes XML-significant characters in violation messages", () => {
    const xml = toJUnitReport({ kind: "architecture", name: "My System", children: [] }, [
      { rule: { kind: "forbid", from: "a", to: "b" }, message: `A & B <bad> "quoted"` },
    ]);
    expect(xml).toContain("A &amp; B &lt;bad&gt; &quot;quoted&quot;");
    expect(xml).not.toContain("<bad>");
  });
});

describe("toMetricsReport", () => {
  it("wraps computeMetrics with the architecture name", () => {
    const arch = architecture("My System").layer("domain", "domain/**").build();
    const report = toMetricsReport(arch, source, new DependencyGraph());
    expect(report.architecture).toBe("My System");
    expect(report.elements.find((e) => e.element === "domain")).toBeDefined();
    expect(typeof report.score).toBe("number");
  });
});
