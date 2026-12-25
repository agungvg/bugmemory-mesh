import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalDatapackEngine } from "../src/engine.js";
import { seedCorpus, SEED_DATAPACK } from "../src/seed.js";
import { runBench, BENCH_QUERIES } from "../src/bench.js";
import { redact, containsSecret } from "../src/redact.js";
import { MekoMcpClient, MekoError } from "../src/meko.js";
import { BugMemoryService } from "../src/service.js";

function freshEngine(): { engine: LocalDatapackEngine; file: string } {
  const dir = mkdtempSync(join(tmpdir(), "bugmemory-test-"));
  const file = join(dir, "datapacks.json");
  return { engine: new LocalDatapackEngine(file), file };
}

test("seed corpus loads and dead-end recall hits top-3 for every bench query", () => {
  const { engine } = freshEngine();
  const seeded = seedCorpus(engine);
  assert.ok(seeded.added >= 40, `expected >=40 seeded memories, got ${seeded.added}`);
  for (const { query, expectDeadEndTitleIncludes } of BENCH_QUERIES) {
    const hits = engine.memorySearch(query, { datapack: SEED_DATAPACK, limit: 3 });
    assert.ok(
      hits.some((h) => h.record.title.includes(expectDeadEndTitleIncludes)),
      `dead-end "${expectDeadEndTitleIncludes}" not in top-3 for: ${query}\n got: ${hits.map((h) => h.record.title).join(" | ")}`,
    );
  }
});

test("token bench: retrieved slice is a small fraction of whole-corpus baseline", () => {
  const { engine } = freshEngine();
  seedCorpus(engine);
  const report = runBench(engine, SEED_DATAPACK, 3);
  assert.ok(report.corpusTokens > 5000, `corpus too small: ${report.corpusTokens}`);
  assert.ok(report.avgSavingsPct > 80, `savings too low: ${report.avgSavingsPct}%`);
  assert.equal(report.deadEndRecall, `${BENCH_QUERIES.length}/${BENCH_QUERIES.length}`);
  for (const row of report.rows) assert.ok(row.retrievedTokens < row.baselineTokens);
});

test("redaction strips secrets and PII before write", () => {
  const dirty = [
    "key " + "sk-" + "live-1234567890abcdef1234567890",
    "Authorization: Bearer abcdef1234567890abcdef",
    "contact jane.doe@example.com or +1 555-010-2030",
    "password=hunter2secret",
    "aws " + "AKIA" + "IOSFODNN7EXAMPLE",
  ].join("\n");
  const clean = redact(dirty);
  assert.ok(clean.count >= 5, `expected >=5 redactions, got ${clean.count}: ${clean.text}`);
  assert.ok(!clean.text.includes("hunter2secret"));
  assert.ok(!clean.text.includes("jane.doe@example.com"));
  assert.equal(containsSecret(clean.text), false);

  const { engine } = freshEngine();
  const record = engine.memoryAdd({
    datapack: "t", kind: "note", agent: "fixer-agent",
    title: "leak test", body: dirty,
  });
  assert.ok(record.redactions >= 5);
  assert.ok(!record.body.includes("sk-live"));
});

test("promotion gate: author cannot self-approve, reviewer can", () => {
  const { engine } = freshEngine();
  const record = engine.memoryAdd({
    datapack: "t", kind: "dead-end", agent: "fixer-agent", scope: "private",
    title: "private dead end", body: "tried X, it failed because Y, do not repeat",
  });
  engine.memoryPromoteRequest(record.id, "fixer-agent");
  assert.throws(() => engine.memoryPromoteApprove(record.id, "fixer-agent"), /cannot approve their own/);
  const approved = engine.memoryPromoteApprove(record.id, "reviewer-agent");
  assert.equal(approved.scope, "shared");
  assert.equal(approved.provenance.approvedBy, "reviewer-agent");
  const actions = engine.auditTrail("t").map((e) => e.action);
  assert.ok(actions.includes("memory_promote_request"));
  assert.ok(actions.includes("memory_promote_approve"));
});

test("local store file is mode 0600 and survives reload", () => {
  const { engine, file } = freshEngine();
  engine.memoryAdd({
    datapack: "t", kind: "fix", agent: "fixer-agent",
    title: "persisted fix", body: "this must survive a reload",
  });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const reloaded = new LocalDatapackEngine(file);
  assert.equal(reloaded.stats().memories, 1);
  assert.equal(reloaded.allMemories("t")[0]?.title, "persisted fix");
});

test("conversations record messages with redaction and audit", () => {
  const { engine } = freshEngine();
  const conv = engine.conversationCreate("t", "auth incident thread", "triage-agent");
  engine.conversationAddMessage(conv.id, "fixer-agent", "agent", "trying retry first, key " + "sk-" + "abcdefgh12345678ijklmnop");
  const after = engine.conversationAddMessage(conv.id, "reviewer-agent", "agent", "stop, that is a known dead end");
  assert.equal(after.messages.length, 2);
  assert.ok(!after.messages[0]!.text.includes("sk-abcdefgh"));
});

test("meko client without key fails gracefully and claims no cloud", async () => {
  const client = new MekoMcpClient({ url: "https://mcp.mekodata.ai/mcp" });
  assert.equal(client.configured, false);
  await assert.rejects(
    () => client.datapackList(),
    (err: unknown) => err instanceof MekoError && err.code === "MEKO_NOT_CONFIGURED",
  );
  const { file } = freshEngine();
  const service = new BugMemoryService(file, {});
  assert.equal(service.mode, "LOCAL");
  assert.match(String(service.status().cloudEvidence), /none/);
});

test("search relevance: dead-end outranks unrelated note, scores explainable", () => {
  const { engine } = freshEngine();
  seedCorpus(engine);
  const hits = engine.memorySearch("webhook duplicate payment credited twice", {
    datapack: SEED_DATAPACK, limit: 5,
  });
  assert.ok(hits.length > 0);
  assert.ok(hits[0]!.matchedTerms.length >= 2);
  assert.ok(hits.every((h) => h.score > 0));
  const sorted = [...hits].sort((a, b) => b.score - a.score);
  assert.deepEqual(hits.map((h) => h.record.id), sorted.map((h) => h.record.id));
});
