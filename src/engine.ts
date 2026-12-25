import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type {
  AddMemoryInput, AuditEvent, Conversation, MemoryRecord, SearchHit,
} from "./types.js";
import { redact } from "./redact.js";
import { estimateTokens, recordText } from "./tokens.js";

interface Store {
  version: 1;
  memories: MemoryRecord[];
  conversations: Conversation[];
  audit: AuditEvent[];
}

const STOP = new Set(
  "the a an and or of to in is was were are be been it this that with for on at by from as not but we our you they he she i".split(" "),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

/**
 * Local datapack engine. Implements the exact same interface the Meko
 * cloud adapter exposes, persisted to one JSON file written atomically
 * (tmp + rename) with mode 0600. This is what makes the demo and the
 * test-suite runnable offline, with zero accounts.
 *
 * Mode is always labelled LOCAL — nothing here pretends to be cloud.
 */
export class LocalDatapackEngine {
  readonly mode = "LOCAL" as const;
  private store: Store;

  constructor(private readonly filePath: string) {
    this.store = this.load();
  }

  private load(): Store {
    if (existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as Store;
        if (parsed && Array.isArray(parsed.memories)) return parsed;
      } catch {
        /* corrupted file -> start empty rather than crash the agent */
      }
    }
    return { version: 1, memories: [], conversations: [], audit: [] };
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(this.store, null, 2), { mode: 0o600 });
    renameSync(tmp, this.filePath);
    try { chmodSync(this.filePath, 0o600); } catch { /* best effort */ }
  }

  private audit(actor: string, action: string, datapack: string, detail: string, memoryId?: string): void {
    this.store.audit.push({
      id: randomUUID(), at: new Date().toISOString(), actor, action, datapack, detail, memoryId,
    });
  }

  datapackList(): { name: string; memories: number; shared: number; private: number; tokens: number }[] {
    const byName = new Map<string, { name: string; memories: number; shared: number; private: number; tokens: number }>();
    for (const m of this.store.memories) {
      const row = byName.get(m.datapack) ?? { name: m.datapack, memories: 0, shared: 0, private: 0, tokens: 0 };
      row.memories += 1;
      if (m.scope === "shared") row.shared += 1; else row.private += 1;
      row.tokens += m.tokens;
      byName.set(m.datapack, row);
    }
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  memoryAdd(input: AddMemoryInput): MemoryRecord {
    const title = redact(input.title);
    const body = redact(input.body);
    const record: MemoryRecord = {
      id: randomUUID(),
      datapack: input.datapack,
      scope: input.scope ?? "private",
      kind: input.kind,
      title: title.text,
      body: body.text,
      tags: (input.tags ?? []).map((t) => t.toLowerCase()),
      status: "active",
      redactions: title.count + body.count,
      tokens: estimateTokens(recordText(title.text, body.text, input.tags ?? [])),
      provenance: {
        agent: input.agent,
        session: input.session ?? "unspecified",
        source: input.source ?? "cli",
        createdAt: new Date().toISOString(),
      },
    };
    this.store.memories.push(record);
    this.audit(input.agent, "memory_add", record.datapack,
      `${record.kind} "${record.title}" scope=${record.scope} redactions=${record.redactions}`, record.id);
    this.save();
    return record;
  }

  /**
   * Relevance search: TF-IDF over title+tags+body, title/tag terms weigh
   * more, dead-ends get a small boost because "what already failed" is
   * the highest-value recall for a fixing agent. Deterministic, no
   * embeddings, no network — scores are explainable via matchedTerms.
   */
  memorySearch(query: string, opts: { datapack?: string; scope?: "private" | "shared" | "all"; limit?: number } = {}): SearchHit[] {
    const limit = opts.limit ?? 5;
    const scope = opts.scope ?? "all";
    const pool = this.store.memories.filter(
      (m) => m.status !== "rejected"
        && (!opts.datapack || m.datapack === opts.datapack)
        && (scope === "all" || m.scope === scope),
    );
    const qTerms = [...new Set(tokenize(query))];
    if (qTerms.length === 0 || pool.length === 0) return [];

    const docTerms = pool.map((m) => tokenize(recordText(m.title, m.body, m.tags)));
    const df = new Map<string, number>();
    for (const terms of docTerms) {
      for (const t of new Set(terms)) df.set(t, (df.get(t) ?? 0) + 1);
    }
    const idf = (t: string) => Math.log(1 + pool.length / (1 + (df.get(t) ?? 0)));

    const hits: SearchHit[] = [];
    pool.forEach((record, i) => {
      const terms = docTerms[i]!;
      const tf = new Map<string, number>();
      for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1);
      const titleTerms = new Set(tokenize(record.title));
      const tagTerms = new Set(record.tags.flatMap((t) => tokenize(t)));
      let score = 0;
      const matched: string[] = [];
      for (const q of qTerms) {
        const count = tf.get(q) ?? 0;
        if (count === 0) continue;
        matched.push(q);
        let w = (1 + Math.log(count)) * idf(q);
        if (titleTerms.has(q)) w *= 2.2;
        if (tagTerms.has(q)) w *= 1.8;
        score += w;
      }
      if (matched.length === 0) return;
      score /= Math.sqrt(Math.max(terms.length, 1));
      if (record.kind === "dead-end") score *= 1.25;
      if (record.kind === "decision") score *= 1.1;
      hits.push({ record, score: Number(score.toFixed(4)), matchedTerms: matched });
    });
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** context_search = search + assemble the exact slice an agent would inject. */
  contextSearch(query: string, opts: { datapack?: string; limit?: number } = {}): {
    hits: SearchHit[]; context: string; contextTokens: number;
  } {
    const hits = this.memorySearch(query, { ...opts, scope: "all" });
    const context = hits
      .map((h) => `[${h.record.kind}] ${h.record.title} (by ${h.record.provenance.agent}, score ${h.score})\n${h.record.body}`)
      .join("\n\n");
    return { hits, context, contextTokens: estimateTokens(context) };
  }

  conversationCreate(datapack: string, title: string, agent: string): Conversation {
    const conv: Conversation = {
      id: randomUUID(), datapack, title: redact(title).text, messages: [],
      createdAt: new Date().toISOString(),
    };
    this.store.conversations.push(conv);
    this.audit(agent, "conversation_create", datapack, `conversation "${conv.title}"`);
    this.save();
    return conv;
  }

  conversationAddMessage(id: string, agent: string, role: string, text: string): Conversation {
    const conv = this.store.conversations.find((c) => c.id === id);
    if (!conv) throw new Error(`conversation not found: ${id}`);
    const clean = redact(text);
    conv.messages.push({ role, agent, text: clean.text, at: new Date().toISOString() });
    this.audit(agent, "conversation_add_message", conv.datapack,
      `message in "${conv.title}" redactions=${clean.count}`);
    this.save();
    return conv;
  }

  /** Private -> pending. Nothing becomes shared knowledge silently. */
  memoryPromoteRequest(id: string, agent: string): MemoryRecord {
    const record = this.mustFind(id);
    if (record.scope === "shared") throw new Error("memory is already shared");
    record.status = "pending-promotion";
    this.audit(agent, "memory_promote_request", record.datapack,
      `promotion requested for "${record.title}"`, record.id);
    this.save();
    return record;
  }

  /** Approval must come from a different agent than the author. */
  memoryPromoteApprove(id: string, approver: string): MemoryRecord {
    const record = this.mustFind(id);
    if (record.status !== "pending-promotion") throw new Error("memory is not pending promotion");
    if (approver === record.provenance.agent) {
      throw new Error("author cannot approve their own promotion; a reviewer agent must approve");
    }
    record.scope = "shared";
    record.status = "active";
    record.provenance = { ...record.provenance, promotedFrom: record.id, approvedBy: approver };
    this.audit(approver, "memory_promote_approve", record.datapack,
      `"${record.title}" promoted private->shared (author ${record.provenance.agent})`, record.id);
    this.save();
    return record;
  }

  memoryPromoteReject(id: string, approver: string, reason: string): MemoryRecord {
    const record = this.mustFind(id);
    if (record.status !== "pending-promotion") throw new Error("memory is not pending promotion");
    record.status = "rejected";
    this.audit(approver, "memory_promote_reject", record.datapack,
      `"${record.title}" rejected: ${redact(reason).text}`, record.id);
    this.save();
    return record;
  }

  auditTrail(datapack?: string, limit = 100): AuditEvent[] {
    return this.store.audit
      .filter((e) => !datapack || e.datapack === datapack)
      .slice(-limit)
      .reverse();
  }

  allMemories(datapack?: string): MemoryRecord[] {
    return this.store.memories.filter((m) => !datapack || m.datapack === datapack);
  }

  stats(): { memories: number; shared: number; pending: number; conversations: number; auditEvents: number; totalTokens: number } {
    return {
      memories: this.store.memories.length,
      shared: this.store.memories.filter((m) => m.scope === "shared").length,
      pending: this.store.memories.filter((m) => m.status === "pending-promotion").length,
      conversations: this.store.conversations.length,
      auditEvents: this.store.audit.length,
      totalTokens: this.store.memories.reduce((s, m) => s + m.tokens, 0),
    };
  }

  private mustFind(id: string): MemoryRecord {
    const record = this.store.memories.find((m) => m.id === id);
    if (!record) throw new Error(`memory not found: ${id}`);
    return record;
  }
}
