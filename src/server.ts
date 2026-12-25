#!/usr/bin/env node
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BugMemoryService } from "./service.js";
import { seedCorpus, SEED_DATAPACK } from "./seed.js";
import { runBench } from "./bench.js";

/**
 * REST API + web demo on one port (default 4173).
 *   GET  /                      web demo (mobile-first)
 *   GET  /api/status            mode, datapacks, counts
 *   GET  /api/search?q=&datapack=&limit=
 *   GET  /api/context?q=&datapack=&limit=
 *   GET  /api/audit?datapack=&limit=
 *   GET  /api/bench?datapack=
 *   POST /api/memories          {title, body, kind, agent, datapack?, scope?, tags?}
 *   POST /api/promote           {id, agent}
 *   POST /api/approve           {id, agent}
 *   POST /api/seed              seed the demo corpus (idempotent-ish: adds again)
 *   POST /api/conversations     {datapack, title, agent}
 *   POST /api/conversations/:id/messages {agent, role, text}
 */

const service = new BugMemoryService();
const engine = service.local;
const port = Number(process.env.PORT ?? 4173);

const here = dirname(fileURLToPath(import.meta.url));
const webCandidates = [
  join(here, "..", "..", "web", "index.html"),
  join(process.cwd(), "web", "index.html"),
];
const webPath = webCandidates.find((p) => existsSync(p));

function json(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(payload, null, 2));
}

async function bodyJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    const path = url.pathname;
    try {
      if (req.method === "GET" && (path === "/" || path === "/index.html")) {
        if (!webPath) return json(res, 500, { error: "web/index.html not found" });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(readFileSync(webPath));
      }
      if (req.method === "GET" && path === "/api/status") return json(res, 200, service.status());
      if (req.method === "GET" && path === "/api/search") {
        const q = url.searchParams.get("q") ?? "";
        return json(res, 200, {
          mode: service.mode, query: q,
          hits: service.search(q, url.searchParams.get("datapack") ?? undefined,
            Number(url.searchParams.get("limit") ?? 5)),
        });
      }
      if (req.method === "GET" && path === "/api/context") {
        const q = url.searchParams.get("q") ?? "";
        const { hits, context, contextTokens } = service.context(
          q, url.searchParams.get("datapack") ?? undefined, Number(url.searchParams.get("limit") ?? 3));
        return json(res, 200, { mode: service.mode, query: q, contextTokens, context, hits });
      }
      if (req.method === "GET" && path === "/api/audit") {
        return json(res, 200, {
          mode: service.mode,
          events: engine.auditTrail(url.searchParams.get("datapack") ?? undefined,
            Number(url.searchParams.get("limit") ?? 50)),
        });
      }
      if (req.method === "GET" && path === "/api/bench") {
        return json(res, 200, { mode: service.mode, ...runBench(engine, url.searchParams.get("datapack") ?? SEED_DATAPACK, 3) });
      }
      if (req.method === "POST" && path === "/api/memories") {
        const b = await bodyJson(req);
        const result = await service.addMemory({
          datapack: (b.datapack as string) ?? SEED_DATAPACK,
          kind: (b.kind as never) ?? "note",
          scope: (b.scope as never) ?? "private",
          title: String(b.title ?? ""), body: String(b.body ?? ""),
          tags: (b.tags as string[]) ?? [], agent: String(b.agent ?? "web-agent"),
          session: "rest", source: "rest-api",
        });
        return json(res, 201, { mode: service.mode, ...result });
      }
      if (req.method === "POST" && path === "/api/promote") {
        const b = await bodyJson(req);
        return json(res, 200, engine.memoryPromoteRequest(String(b.id), String(b.agent ?? "web-agent")));
      }
      if (req.method === "POST" && path === "/api/approve") {
        const b = await bodyJson(req);
        return json(res, 200, engine.memoryPromoteApprove(String(b.id), String(b.agent ?? "reviewer-agent")));
      }
      if (req.method === "POST" && path === "/api/seed") {
        return json(res, 200, { mode: service.mode, ...seedCorpus(engine) });
      }
      if (req.method === "POST" && path === "/api/conversations") {
        const b = await bodyJson(req);
        return json(res, 201, engine.conversationCreate(
          (b.datapack as string) ?? SEED_DATAPACK, String(b.title ?? "incident"),
          String(b.agent ?? "web-agent")));
      }
      const msgMatch = path.match(/^\/api\/conversations\/([^/]+)\/messages$/);
      if (req.method === "POST" && msgMatch) {
        const b = await bodyJson(req);
        return json(res, 200, engine.conversationAddMessage(
          msgMatch[1]!, String(b.agent ?? "web-agent"), String(b.role ?? "agent"), String(b.text ?? "")));
      }
      return json(res, 404, { error: `not found: ${req.method} ${path}` });
    } catch (err) {
      return json(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  })();
});

server.listen(port, () => {
  console.log(`BugMemory Mesh listening on http://localhost:${port} (mode ${service.mode})`);
  if (engine.stats().memories === 0) {
    const seeded = seedCorpus(engine);
    console.log(`Seeded ${seeded.added} demo memories into "${seeded.datapack}"`);
  }
});
