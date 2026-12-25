#!/usr/bin/env node
import { createInterface } from "node:readline";
import { BugMemoryService } from "./service.js";
import { runBench } from "./bench.js";
import { SEED_DATAPACK } from "./seed.js";

/**
 * BugMemory Mesh as an MCP server (stdio, JSON-RPC 2.0).
 * Any MCP-capable coding agent can mount this and get shared incident
 * memory as tools. Point your agent at:
 *   node dist/src/mcp-server.js
 * Writes mirror to Meko cloud when MEKO_API_KEY is set (MEKO_CLOUD);
 * otherwise everything is LOCAL and labelled as such in every result.
 */

const service = new BugMemoryService();
const engine = service.local;

const TOOLS = [
  {
    name: "bugmemory_search",
    description: "Search shared incident memory BEFORE fixing. Returns dead-ends, decisions and fixes with relevance scores and provenance. Always call this first on a new bug.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        datapack: { type: "string" },
        limit: { type: "number" },
      },
      required: ["query"],
    },
  },
  {
    name: "bugmemory_context",
    description: "Retrieve the exact context slice to inject into the prompt for a bug, with its measured token cost.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, datapack: { type: "string" }, limit: { type: "number" } },
      required: ["query"],
    },
  },
  {
    name: "bugmemory_add",
    description: "Record a dead-end, decision, fix, incident or note. Secrets/PII are redacted before write. Default scope is private; promotion to shared needs reviewer approval.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" }, body: { type: "string" },
        kind: { type: "string", enum: ["dead-end", "decision", "fix", "incident", "note"] },
        agent: { type: "string" }, datapack: { type: "string" },
        scope: { type: "string", enum: ["private", "shared"] },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["title", "body", "kind", "agent"],
    },
  },
  {
    name: "bugmemory_promote",
    description: "Request promotion of a private memory to shared knowledge (needs a different agent to approve).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, agent: { type: "string" } },
      required: ["id", "agent"],
    },
  },
  {
    name: "bugmemory_approve",
    description: "Approve a pending promotion as reviewer. The author cannot approve their own memory.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, agent: { type: "string" } },
      required: ["id", "agent"],
    },
  },
  {
    name: "bugmemory_audit",
    description: "Audit trail: who recorded, promoted or approved what, and when. Answers 'why did the agent do that?'",
    inputSchema: {
      type: "object",
      properties: { datapack: { type: "string" }, limit: { type: "number" } },
    },
  },
  {
    name: "bugmemory_status",
    description: "Mode (LOCAL vs MEKO_CLOUD), datapacks, counts. Never claims cloud without a key.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "bugmemory_bench",
    description: "Measured token-efficiency benchmark: whole-corpus baseline vs retrieved slice, plus dead-end recall.",
    inputSchema: { type: "object", properties: { datapack: { type: "string" } } },
  },
];

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "bugmemory_search":
      return { mode: service.mode, hits: service.search(String(args.query), args.datapack as string | undefined, Number(args.limit ?? 5)) };
    case "bugmemory_context": {
      const { hits, context, contextTokens } = service.context(String(args.query), args.datapack as string | undefined, Number(args.limit ?? 3));
      return { mode: service.mode, contextTokens, context, hits: hits.map((h) => ({ title: h.record.title, kind: h.record.kind, score: h.score })) };
    }
    case "bugmemory_add":
      return service.addMemory({
        datapack: (args.datapack as string) ?? SEED_DATAPACK,
        kind: args.kind as never, scope: (args.scope as never) ?? "private",
        title: String(args.title), body: String(args.body),
        tags: (args.tags as string[]) ?? [], agent: String(args.agent),
        session: "mcp", source: "mcp-server",
      });
    case "bugmemory_promote":
      return engine.memoryPromoteRequest(String(args.id), String(args.agent));
    case "bugmemory_approve":
      return engine.memoryPromoteApprove(String(args.id), String(args.agent));
    case "bugmemory_audit":
      return { mode: service.mode, events: engine.auditTrail(args.datapack as string | undefined, Number(args.limit ?? 50)) };
    case "bugmemory_status":
      return service.status();
    case "bugmemory_bench":
      return { mode: service.mode, ...runBench(engine, (args.datapack as string) ?? SEED_DATAPACK, 3) };
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}

process.stdout.on("error", () => process.exit(0)); // client closed the pipe

function send(payload: unknown): void {
  process.stdout.write(JSON.stringify(payload) + "\n");
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  void (async () => {
    let msg: { id?: number | string | null; method?: string; params?: Record<string, unknown> };
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const { id, method, params } = msg;
    try {
      if (method === "initialize") {
        send({ jsonrpc: "2.0", id, result: {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: "bugmemory-mesh", version: "1.0.0" },
        } });
      } else if (method === "tools/list") {
        send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      } else if (method === "tools/call") {
        const result = await callTool(String(params?.name), (params?.arguments as Record<string, unknown>) ?? {});
        send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
      } else if (method === "ping") {
        send({ jsonrpc: "2.0", id, result: {} });
      } else if (id !== undefined && id !== null) {
        send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
      }
    } catch (err) {
      send({ jsonrpc: "2.0", id, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } });
    }
  })();
});
