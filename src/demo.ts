import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalDatapackEngine } from "./engine.js";
import { seedCorpus, SEED_DATAPACK } from "./seed.js";
import { runBench, formatBench } from "./bench.js";

/**
 * One-command proof: `npm run demo`
 * Seeds a throwaway datapack, then demonstrates the three claims:
 *  1. dead-end recall  — a fixing agent finds what already failed, first
 *  2. token efficiency — measured baseline vs retrieved slice
 *  3. promotion gate   — private memory needs a reviewer to go shared
 * Everything is LOCAL mode. No account, no key, no network.
 */

const dir = mkdtempSync(join(tmpdir(), "bugmemory-demo-"));
try {
  const engine = new LocalDatapackEngine(join(dir, "datapacks.json"));
  const seeded = seedCorpus(engine);
  console.log("BugMemory Mesh — one-command demo (mode: LOCAL, offline)");
  console.log(`Seeded ${seeded.added} memories into datapack "${seeded.datapack}"\n`);

  console.log("== 1. Dead-end recall: a new agent hits the auth logout bug ==");
  const hits = engine.memorySearch(
    "users randomly logged out 401 after token refresh parallel requests",
    { datapack: SEED_DATAPACK, limit: 3 },
  );
  for (const hit of hits) {
    console.log(`  [${hit.record.kind}] score=${hit.score} by=${hit.record.provenance.agent}`);
    console.log(`    ${hit.record.title}`);
    console.log(`    matched: ${hit.matchedTerms.join(", ")}`);
  }
  console.log("  -> The agent learns retrying 401s made it worse BEFORE trying it.\n");

  console.log("== 2. Token efficiency (measured, reproducible) ==");
  console.log(formatBench(runBench(engine, SEED_DATAPACK, 3)));
  console.log();

  console.log("== 3. Promotion gate: private -> reviewer approval -> shared ==");
  const pending = engine.allMemories(SEED_DATAPACK).find((m) => m.status === "pending-promotion");
  if (pending) {
    console.log(`  pending: "${pending.title}" (author ${pending.provenance.agent})`);
    try {
      engine.memoryPromoteApprove(pending.id, pending.provenance.agent);
      console.log("  ERROR: self-approval should have been rejected");
    } catch (err) {
      console.log(`  self-approval rejected: ${err instanceof Error ? err.message : String(err)}`);
    }
    const approved = engine.memoryPromoteApprove(pending.id, "reviewer-agent");
    console.log(`  approved by reviewer-agent -> scope=${approved.scope}, provenance.approvedBy=${approved.provenance.approvedBy}`);
  }

  console.log("\n== 4. Audit trail (why did the agent do that?) ==");
  for (const event of engine.auditTrail(SEED_DATAPACK, 6)) {
    console.log(`  ${event.at}  ${event.actor}  ${event.action}  ${event.detail}`);
  }

  console.log("\nMode: LOCAL. Set MEKO_API_KEY to mirror writes to Meko cloud (MEKO_CLOUD).");
  console.log("No cloud evidence is claimed without a real keyed call.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
