import type { LocalDatapackEngine } from "./engine.js";
import { estimateTokens, recordText } from "./tokens.js";

/**
 * Token-efficiency benchmark, measured — not asserted.
 *
 * Baseline: what an agent without shared memory pays when a team dumps
 * the whole incident history into context ("read everything, then fix").
 * Retrieved: the top-k slice BugMemory Mesh actually injects.
 * Same estimator both sides (src/tokens.ts). Re-run any time:
 *   npm run demo        (seeds a temp datapack and prints this table)
 */

export interface BenchQuery {
  query: string;
  expectDeadEndTitleIncludes: string;
}

export const BENCH_QUERIES: BenchQuery[] = [
  { query: "users randomly logged out 401 after token refresh parallel requests", expectDeadEndTitleIncludes: "retrying 401" },
  { query: "postgres connection pool exhaustion latency afternoon report queries", expectDeadEndTitleIncludes: "raising pool size" },
  { query: "cache stampede hot key expiry origin database overload", expectDeadEndTitleIncludes: "longer TTL" },
  { query: "duplicate payment webhook double credited balance retry", expectDeadEndTitleIncludes: "in-memory dedupe" },
  { query: "kubernetes worker OOMKilled memory batch image processing", expectDeadEndTitleIncludes: "raising memory limit" },
  { query: "scheduled report hour late daylight saving timezone", expectDeadEndTitleIncludes: "fixed UTC offset" },
  { query: "poison message blocked order queue consumer crash retry", expectDeadEndTitleIncludes: "exponential backoff alone" },
  { query: "new listings not appearing in search index delay", expectDeadEndTitleIncludes: "clearing the search cache" },
];

export interface BenchRow {
  query: string;
  baselineTokens: number;
  retrievedTokens: number;
  savingsPct: number;
  topHit: string;
  deadEndRecalledInTop3: boolean;
}

export interface BenchReport {
  datapack: string;
  corpusMemories: number;
  corpusTokens: number;
  topK: number;
  rows: BenchRow[];
  avgSavingsPct: number;
  deadEndRecall: string;
}

export function runBench(engine: LocalDatapackEngine, datapack: string, topK = 3): BenchReport {
  const corpus = engine.allMemories(datapack).filter((m) => m.scope === "shared");
  const baselineText = corpus.map((m) => recordText(m.title, m.body, m.tags)).join("\n\n");
  const baselineTokens = estimateTokens(baselineText);

  const rows: BenchRow[] = BENCH_QUERIES.map(({ query, expectDeadEndTitleIncludes }) => {
    const { hits, contextTokens } = engine.contextSearch(query, { datapack, limit: topK });
    return {
      query,
      baselineTokens,
      retrievedTokens: contextTokens,
      savingsPct: Number(((1 - contextTokens / baselineTokens) * 100).toFixed(1)),
      topHit: hits[0]?.record.title ?? "(none)",
      deadEndRecalledInTop3: hits.some((h) => h.record.title.includes(expectDeadEndTitleIncludes)),
    };
  });

  const recalled = rows.filter((r) => r.deadEndRecalledInTop3).length;
  return {
    datapack,
    corpusMemories: corpus.length,
    corpusTokens: baselineTokens,
    topK,
    rows,
    avgSavingsPct: Number((rows.reduce((s, r) => s + r.savingsPct, 0) / rows.length).toFixed(1)),
    deadEndRecall: `${recalled}/${rows.length}`,
  };
}

export function formatBench(report: BenchReport): string {
  const lines: string[] = [];
  lines.push(`Corpus: ${report.corpusMemories} shared memories in datapack "${report.datapack}" = ${report.corpusTokens.toLocaleString()} tokens if dumped whole`);
  lines.push(`Retrieved slice: top-${report.topK} per query\n`);
  for (const row of report.rows) {
    lines.push(`Q: ${row.query}`);
    lines.push(`   baseline ${row.baselineTokens.toLocaleString()} tok -> retrieved ${row.retrievedTokens.toLocaleString()} tok  (saved ${row.savingsPct}%)  dead-end in top-3: ${row.deadEndRecalledInTop3 ? "YES" : "NO"}`);
    lines.push(`   top hit: ${row.topHit}`);
  }
  lines.push(`\nAverage token savings: ${report.avgSavingsPct}%   Dead-end recall: ${report.deadEndRecall}`);
  return lines.join("\n");
}
