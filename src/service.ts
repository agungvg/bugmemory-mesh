import { homedir } from "node:os";
import { join } from "node:path";
import { LocalDatapackEngine } from "./engine.js";
import { MekoMcpClient, mekoConfigFromEnv } from "./meko.js";
import { redact } from "./redact.js";
import type { AddMemoryInput } from "./types.js";

export type Mode = "LOCAL" | "MEKO_CLOUD";

export function defaultDbPath(env: NodeJS.ProcessEnv = process.env): string {
  return env.BUGMEMORY_DB ?? join(homedir(), ".bugmemory-mesh", "datapacks.json");
}

/**
 * Facade every surface (CLI, MCP server, REST, web) talks to.
 * Local engine always works. When MEKO_API_KEY is present, writes are
 * mirrored to Meko cloud through the clean-room MCP client and the mode
 * label flips to MEKO_CLOUD; a cloud failure is reported, never hidden,
 * and the local record still stands.
 */
export class BugMemoryService {
  readonly local: LocalDatapackEngine;
  readonly meko: MekoMcpClient;

  constructor(dbPath: string = defaultDbPath(), env: NodeJS.ProcessEnv = process.env) {
    this.local = new LocalDatapackEngine(dbPath);
    this.meko = new MekoMcpClient(mekoConfigFromEnv(env));
  }

  get mode(): Mode {
    return this.meko.configured ? "MEKO_CLOUD" : "LOCAL";
  }

  status(): Record<string, unknown> {
    return {
      app: "BugMemory Mesh",
      mode: this.mode,
      mekoEndpoint: this.meko.endpoint,
      mekoConfigured: this.meko.configured,
      cloudEvidence: this.meko.configured
        ? "key present — cloud calls attempted and reported per operation"
        : "none — no MEKO_API_KEY set, all evidence is LOCAL",
      ...this.local.stats(),
      datapacks: this.local.datapackList(),
    };
  }

  async addMemory(input: AddMemoryInput): Promise<{ record: unknown; cloud: string }> {
    const record = this.local.memoryAdd(input);
    let cloud = "skipped (LOCAL mode, no MEKO_API_KEY)";
    if (this.meko.configured) {
      try {
        await this.meko.memoryAdd({
          datapack: record.datapack,
          content: redact(`${record.title}\n\n${record.body}`).text,
          metadata: {
            kind: record.kind, scope: record.scope, tags: record.tags,
            agent: record.provenance.agent, localId: record.id,
          },
        });
        cloud = "mirrored to Meko cloud via memory_add";
      } catch (err) {
        cloud = `cloud mirror failed, local record kept: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
    return { record, cloud };
  }

  search(query: string, datapack?: string, limit = 5) {
    return this.local.memorySearch(query, { datapack, limit });
  }

  context(query: string, datapack?: string, limit = 5) {
    return this.local.contextSearch(query, { datapack, limit });
  }
}
