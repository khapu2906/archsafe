import path from "node:path";
import fs from "node:fs";
import { validate } from "@archsafe/core";
import { analyze } from "@archsafe/typescript";
import {
  printCliReport,
  toJsonReport,
  toSarifReport,
  printMetricsReport,
  toMetricsReport,
  toHtmlReport,
  toJUnitReport,
  printDiffReport,
  toDiffJsonReport,
  fingerprint,
} from "./report";
import type { ArchSafeConfig } from "./config";
import { loadConfig, buildAnalyzeOptions } from "./config";
import { diffAgainstRef } from "./diff";
import { toAgentRulesMarkdown, upsertMarkedBlock } from "./agent-rules";

interface CliArgs {
  command: "check" | "baseline" | "diff" | "agent-rules";
  config: string;
  format: "cli" | "json" | "sarif" | "metrics" | "metrics-json" | "html" | "junit";
  baselinePath: string;
  useBaseline: boolean;
  diffBase?: string;
  agentRulesWrite?: string;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    command: "check",
    config: "archsafe.config.ts",
    format: "cli",
    baselinePath: ".archsafe-baseline.json",
    useBaseline: false,
  };
  const positional = argv.filter((a) => !a.startsWith("-"));
  if (positional[0] === "baseline") args.command = "baseline";
  if (positional[0] === "diff") args.command = "diff";
  if (positional[0] === "agent-rules") args.command = "agent-rules";

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--config" || a === "-c") args.config = argv[++i];
    else if (a === "--format" || a === "-f") args.format = argv[++i] as CliArgs["format"];
    else if (a === "--baseline") args.useBaseline = true;
    else if (a === "--baseline-path") args.baselinePath = argv[++i];
    else if (a === "--base") args.diffBase = argv[++i];
    else if (a === "--write") args.agentRulesWrite = argv[++i];
  }
  return args;
}

export async function run(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const configPath = path.resolve(process.cwd(), args.config);

  let config: ArchSafeConfig;
  try {
    config = await loadConfig(configPath);
  } catch (err) {
    console.error(`Could not load config at ${configPath}`);
    console.error(err instanceof Error ? err.message : err);
    return 2;
  }

  const configDir = path.dirname(configPath);

  if (args.command === "agent-rules") {
    const markdown = toAgentRulesMarkdown(config, args.config);
    if (args.agentRulesWrite) {
      const targetPath = path.resolve(process.cwd(), args.agentRulesWrite);
      const existing = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, "utf8") : "";
      fs.writeFileSync(targetPath, upsertMarkedBlock(existing, markdown));
      console.log(`Wrote architecture constraints to ${args.agentRulesWrite}`);
    } else {
      console.log(markdown);
    }
    return 0;
  }

  if (args.command === "diff") {
    if (!args.diffBase) {
      console.error(`"archsafe diff" requires --base <git-ref> (e.g. --base origin/main)`);
      return 2;
    }
    let diff;
    try {
      diff = diffAgainstRef({ baseRef: args.diffBase, configDir, config });
    } catch (err) {
      console.error(`Could not diff against "${args.diffBase}"`);
      console.error(err instanceof Error ? err.message : err);
      return 2;
    }
    if (args.format === "json") {
      console.log(JSON.stringify(toDiffJsonReport(diff), null, 2));
    } else {
      printDiffReport(diff);
    }
    return diff.passed ? 0 : 1;
  }

  const analyzeOptions = buildAnalyzeOptions(config, configDir);

  const { source, graph } = analyze(analyzeOptions);
  const violations = validate(config.architecture, source, graph, config.rules);
  const baselinePath = path.resolve(process.cwd(), args.baselinePath);

  if (args.command === "baseline") {
    const fingerprints = violations.map(fingerprint);
    fs.writeFileSync(
      baselinePath,
      JSON.stringify({ count: fingerprints.length, violations: fingerprints }, null, 2)
    );
    console.log(`Wrote baseline with ${fingerprints.length} known violation(s) to ${args.baselinePath}`);
    return 0;
  }

  let reportable = violations;
  let newCount = violations.length;
  if (args.useBaseline) {
    if (!fs.existsSync(baselinePath)) {
      console.error(`--baseline was passed but no baseline file found at ${args.baselinePath}`);
      console.error(`Run "archsafe baseline" first.`);
      return 2;
    }
    const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8")) as { violations: string[] };
    const known = new Set(baseline.violations);
    reportable = violations.filter((v) => !known.has(fingerprint(v)));
    newCount = reportable.length;
  }

  if (args.format === "json") {
    console.log(JSON.stringify(toJsonReport(config.architecture, source, graph, reportable), null, 2));
  } else if (args.format === "sarif") {
    console.log(JSON.stringify(toSarifReport(source, reportable), null, 2));
  } else if (args.format === "html") {
    console.log(toHtmlReport(config.architecture, source, graph, reportable));
  } else if (args.format === "junit") {
    console.log(toJUnitReport(config.architecture, reportable));
  } else if (args.format === "metrics") {
    printMetricsReport(config.architecture, source, graph);
    return 0;
  } else if (args.format === "metrics-json") {
    console.log(JSON.stringify(toMetricsReport(config.architecture, source, graph), null, 2));
    return 0;
  } else {
    printCliReport(config.architecture, source, graph, reportable);
    if (args.useBaseline) {
      const suppressed = violations.length - newCount;
      if (suppressed > 0) {
        console.log(`(${suppressed} pre-existing violation(s) suppressed by baseline)`);
      }
    }
  }

  return newCount === 0 ? 0 : 1;
}
