#!/usr/bin/env node
import { BugMemoryService } from "./service.js";
import { seedCorpus, SEED_DATAPACK } from "./seed.js";
import { runBench, formatBench } from "./bench.js";
import type { MemoryKind, Scope } from "./types.js";

/**
 * bugmemory CLI — the human/agent command surface.
 *   bugmemory status
 *   bugmemory seed
 *   bugmemory add --datapack incident-memory --kind dead-end --agent fixer-agent \
 *                 --title "..." --body "..." [--tags a,b] [--scope shared]
 *   bugmemory search "token refresh 401 logout" [--datapack X] [--limit 3]
 *   bugmemory context "token refresh 401 logout"
 *   bugmemory promote <id> --agent fixer-agent
 *   bugmemory approve <id> --agent reviewer-agent
 *   bugmemory audit [--datapack X]
 *   bugmemory bench
 *   bugmemory meko-tools        (needs MEKO_API_KEY; lists real cloud tools)
 */

function flag(args: string[], name: string, fallback?: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const service = new BugMemoryService();
  const engine = service.local;

  switch (command) {
    case "status":
      console.log(JSON.stringify(service.status(), null, 2));
      break;

    case "seed": {
      const result = seedCorpus(engine);
      console.log(`Seeded ${result.added} memories into "${result.datapack}" (mode ${service.mode})`);
      break;
    }

    case "add": {
      const { record, cloud } = await service.addMemory({
        datapack: flag(rest, "datapack", SEED_DATAPACK)!,
        kind: (flag(rest, "kind", "note") as MemoryKind),
        scope: (flag(rest, "scope", "private") as Scope),
        title: flag(rest, "title") ?? "",
        body: flag(rest, "body") ?? "",
        tags: (flag(rest, "tags", "") ?? "").split(",").filter(Boolean),
        agent: flag(rest, "agent", "cli-agent")!,
        session: flag(rest, "session", "cli"),
        source: "cli",
      });
      console.log(JSON.stringify({ record, cloud }, null, 2));
      break;
    }

    case "search": {
      const query = rest.filter((a) => !a.startsWith("--")).join(" ");
      const hits = service.search(query, flag(rest, "datapack"), Number(flag(rest, "limit", "5")));
      for (const hit of hits) {
        console.log(`[${hit.record.kind}] score=${hit.score} scope=${hit.record.scope} by=${hit.record.provenance.agent}`);
        console.log(`  ${hit.record.title}`);
        console.log(`  matched: ${hit.matchedTerms.join(", ")}  id=${hit.record.id}`);
      }
      if (hits.length === 0) console.log("No memories matched. Try `bugmemory seed` first.");
      break;
    }

    case "context": {
      const query = rest.filter((a) => !a.startsWith("--")).join(" ");
      const { context, contextTokens } = service.context(query, flag(rest, "datapack"), Number(flag(rest, "limit", "3")));
      console.log(context);
      console.log(`\n-- retrieved slice: ${contextTokens} tokens (mode ${service.mode})`);
      break;
    }

    case "promote": {
      const record = engine.memoryPromoteRequest(rest[0]!, flag(rest, "agent", "cli-agent")!);
      console.log(`Promotion requested: "${record.title}" is now pending reviewer approval.`);
      break;
    }

    case "approve": {
      const record = engine.memoryPromoteApprove(rest[0]!, flag(rest, "agent", "reviewer-agent")!);
      console.log(`Approved: "${record.title}" is now shared (approvedBy=${record.provenance.approvedBy}).`);
      break;
    }

    case "audit": {
      for (const e of engine.auditTrail(flag(rest, "datapack"), Number(flag(rest, "limit", "30")))) {
        console.log(`${e.at}  ${e.actor}  ${e.action}  ${e.detail}`);
      }
      break;
    }

    case "bench":
      console.log(formatBench(runBench(engine, flag(rest, "datapack", SEED_DATAPACK)!, 3)));
      break;

    case "meko-tools": {
      // Real cloud call — only succeeds with the user's own MEKO_API_KEY.
      const tools = await service.meko.toolsList();
      console.log(JSON.stringify(tools, null, 2));
      break;
    }

    default:
      console.log("Usage: bugmemory <status|seed|add|search|context|promote|approve|audit|bench|meko-tools>");
      console.log(`Mode: ${service.mode} (set MEKO_API_KEY for MEKO_CLOUD)`);
      process.exitCode = command ? 1 : 0;
  }
}

main().catch((err: unknown) => {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
