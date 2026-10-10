// npm run eval [-- --only T07,T10]
// Runs each fixture through the same analysis the pipeline uses and compares against the expected verdicts.
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import fs from "node:fs";
import path from "node:path";
import { analyseEnquiry } from "@/lib/analysis";
import type { Analysis, CriterionKey } from "@/lib/analysis/schema";

type Fixture = {
  id: string;
  calls: { vaaniCallId: string; fromNumber: string | null; startedAt: string; durationS: number | null; transcript: string }[];
  expected: {
    verdict: Analysis["verdict"];
    note?: string;
    criteria?: Partial<Record<CriterionKey, "pass" | "fail" | "unclear">>;
    flagsRequired?: boolean;
  };
};

const onlyArg = process.argv.find((a) => a.startsWith("--only"));
const only = onlyArg ? (onlyArg.split("=")[1] ?? process.argv[process.argv.indexOf(onlyArg) + 1] ?? "").split(",") : null;

const dir = path.join(process.cwd(), "fixtures");
const fixtures: Fixture[] = fs
  .readdirSync(dir)
  .filter((f) => /^T\d+\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
  .filter((f: Fixture) => !only || only.includes(f.id));

if (!process.env.GEMINI_API_KEY) {
  console.warn("GEMINI_API_KEY is not set: only calls that need no model call (missed) can pass.\n");
}

type Row = { id: string; expected: string; actual: string; score: string; ok: boolean; problems: string[]; analysis?: Analysis };

async function runOne(fx: Fixture): Promise<Row> {
  const parts = fx.calls.map((c) => ({ startedAt: new Date(c.startedAt), durationS: c.durationS, transcript: c.transcript }));
  try {
    const { analysis } = await analyseEnquiry(parts);
    const problems: string[] = [];
    for (const [k, want] of Object.entries(fx.expected.criteria ?? {})) {
      const got = analysis.criteria[k as CriterionKey].status;
      if (got !== want) problems.push(`${k}: expected ${want}, got ${got}`);
    }
    if (fx.expected.flagsRequired && analysis.flags.length === 0) problems.push("expected a flag, got none");
    const verdictOk = analysis.verdict === fx.expected.verdict;
    return {
      id: fx.id,
      expected: fx.expected.verdict,
      actual: analysis.verdict,
      score: String(analysis.score),
      ok: verdictOk && problems.length === 0,
      problems,
      analysis,
    };
  } catch (err) {
    return { id: fx.id, expected: fx.expected.verdict, actual: "ERROR", score: "-", ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}

async function main() {
  const rows: Row[] = [];
  // Small concurrency keeps us inside free-tier rate limits.
  const queue = [...fixtures];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (queue.length) rows.push(await runOne(queue.shift()!));
    }),
  );
  rows.sort((a, b) => a.id.localeCompare(b.id));

  const pad = (s: string, n: number) => s.padEnd(n);
  console.log(`${pad("Call", 6)}${pad("Expected", 10)}${pad("Actual", 10)}${pad("Score", 7)}Result`);
  console.log("-".repeat(60));
  for (const r of rows) {
    console.log(`${pad(r.id, 6)}${pad(r.expected, 10)}${pad(r.actual, 10)}${pad(r.score, 7)}${r.ok ? "PASS" : "FAIL"}`);
    for (const p of r.problems) console.log(`      - ${p}`);
  }
  const verdictPass = rows.filter((r) => r.actual === r.expected).length;
  const fullPass = rows.filter((r) => r.ok).length;
  console.log("-".repeat(60));
  console.log(`Verdicts matched: ${verdictPass}/${rows.length}. Verdicts and criteria checks: ${fullPass}/${rows.length}.`);

  const failures = rows.filter((r) => !r.ok && r.analysis);
  for (const r of failures) {
    console.log(`\n${r.id} reason: ${r.analysis!.reason}`);
    for (const [k, v] of Object.entries(r.analysis!.criteria)) console.log(`   ${k}: ${v.status} | ${v.evidence}`);
    if (r.analysis!.flags.length) console.log(`   flags: ${r.analysis!.flags.join("; ")}`);
  }

  fs.mkdirSync("eval-results", { recursive: true });
  fs.writeFileSync(path.join("eval-results", "latest.json"), JSON.stringify(rows, null, 2));
  process.exit(fullPass === rows.length ? 0 : 1);
}

main();
