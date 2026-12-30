/**
 * Clean-room Meko MCP client adapter.
 *
 * Written from the generic Model Context Protocol JSON-RPC 2.0 spec
 * (streamable HTTP transport) only. No vendor SDK, installer, or docs
 * content was fetched, installed, or executed to build this file.
 *
 * Configuration (environment only — never hardcode a key):
 *   MEKO_MCP_URL   default https://mcp.mekodata.ai/mcp
 *   MEKO_API_KEY   bearer key the user pastes themselves after signup
 *
 * Without MEKO_API_KEY the app runs in LOCAL mode and says so everywhere.
 * Cloud evidence is only ever produced by a real keyed call.
 */

export class MekoError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "MekoError";
  }
}

export interface MekoConfig {
  url: string;
  apiKey?: string;
  datapackId?: string;
  conversationId?: string;
  timeoutMs?: number;
}

export function mekoConfigFromEnv(env: NodeJS.ProcessEnv = process.env): MekoConfig {
  return {
    url: env.MEKO_MCP_URL ?? "https://mcp.mekodata.ai/mcp",
    apiKey: env.MEKO_API_KEY || undefined,
    datapackId: env.MEKO_DATAPACK_ID || undefined,
    conversationId: env.MEKO_CONVERSATION_ID || undefined,
    timeoutMs: Number(env.MEKO_TIMEOUT_MS ?? 30000),
  };
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export class MekoMcpClient {
  readonly mode = "MEKO_CLOUD" as const;
  private nextId = 1;
  private sessionId: string | undefined;
  private initialized = false;

  constructor(private readonly config: MekoConfig) {}

  get configured(): boolean {
    return Boolean(this.config.apiKey);
  }

  get endpoint(): string {
    return this.config.url;
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (!this.config.apiKey) {
      throw new MekoError(
        "MEKO_API_KEY is not set. Sign up for Meko, create a key, and export MEKO_API_KEY. " +
          "Until then BugMemory Mesh runs in LOCAL mode and makes no cloud claims.",
        "MEKO_NOT_CONFIGURED",
      );
    }
    const id = this.nextId++;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${this.config.apiKey}`,
      "MCP-Protocol-Version": "2025-03-26",
      "User-Agent": "meko-mcp-installer/1.0",
    };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;

    let response: Response;
    try {
      response = await fetch(this.config.url, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 15000),
      });
    } catch (err) {
      throw new MekoError(
        `Meko MCP unreachable at ${this.config.url}: ${err instanceof Error ? err.message : String(err)}`,
        "MEKO_UNREACHABLE",
      );
    }
    const session = response.headers.get("mcp-session-id");
    if (session) this.sessionId = session;
    if (response.status === 401 || response.status === 403) {
      throw new MekoError("Meko rejected the API key (HTTP " + response.status + "). Check MEKO_API_KEY.", "MEKO_AUTH");
    }
    if (!response.ok) {
      throw new MekoError(`Meko MCP HTTP ${response.status} on ${method}`, "MEKO_HTTP");
    }
    const payload = await this.parseBody(response, id);
    if (payload.error) {
      throw new MekoError(`Meko MCP error ${payload.error.code}: ${payload.error.message}`, "MEKO_RPC");
    }
    return payload.result;
  }

  /** Streamable-HTTP servers answer with JSON or an SSE stream of JSON-RPC frames. */
  private async parseBody(response: Response, id: number): Promise<JsonRpcResponse> {
    const text = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
      const frames = text
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line) as JsonRpcResponse);
      const match = frames.find((f) => f.id === id) ?? frames[frames.length - 1];
      if (!match) throw new MekoError("Meko MCP returned an empty event stream", "MEKO_EMPTY");
      return match;
    }
    return JSON.parse(text) as JsonRpcResponse;
  }

  async initialize(): Promise<unknown> {
    const result = await this.rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "bugmemory-mesh", version: "1.0.0" },
    });
    this.initialized = true;
    return result;
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) await this.initialize();
  }

  async toolsList(): Promise<unknown> {
    await this.ensureInitialized();
    return this.rpc("tools/list", {});
  }

  private conversationId: string | undefined;

  /** Live server requires conversation_id on most tools; create once. */
  private async ensureConversation(): Promise<string> {
    if (this.conversationId) return this.conversationId;
    if (this.config.conversationId) {
      this.conversationId = this.config.conversationId;
      return this.conversationId;
    }
    const raw = await this.rpc("tools/call", {
      name: "conversation_create",
      arguments: { title: "BugMemory Mesh", agent_id: "bugmemory-mesh" },
    }) as { content?: { text?: string }[] };
    const parsed = JSON.parse(raw.content?.[0]?.text ?? "{}") as { id?: string };
    if (!parsed.id) throw new MekoError("conversation_create returned no id", "MEKO_RPC");
    this.conversationId = parsed.id;
    return parsed.id;
  }

  /** Generic tools/call — the one primitive every wrapper below uses. */
  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    await this.ensureInitialized();
    const enriched: Record<string, unknown> = { ...args };
    if (name !== "conversation_create" && !enriched.conversation_id) {
      enriched.conversation_id = await this.ensureConversation();
    }
    if (this.config.datapackId && !enriched.datapack_id && name !== "conversation_create") {
      enriched.datapack_id = this.config.datapackId;
    }
    delete enriched.datapack;
    if (enriched.metadata && typeof enriched.metadata !== "string") {
      enriched.metadata = JSON.stringify(enriched.metadata);
    }
    return this.rpc("tools/call", { name, arguments: enriched });
  }

  // Named wrappers for the Meko tool surface. Each fails gracefully with a
  // MekoError if the tool is absent on the server (tools/list is the truth).
  datapackList(): Promise<unknown> { return this.callTool("datapack_list", {}); }
  memoryAdd(args: Record<string, unknown>): Promise<unknown> { return this.callTool("memory_add", args); }
  memorySearch(args: Record<string, unknown>): Promise<unknown> { return this.callTool("memory_search", args); }
  contextSearch(args: Record<string, unknown>): Promise<unknown> { return this.callTool("context_search", args); }
  conversationCreate(args: Record<string, unknown>): Promise<unknown> { return this.callTool("conversation_create", args); }
  conversationAddMessage(args: Record<string, unknown>): Promise<unknown> { return this.callTool("conversation_add_message", args); }
  memoryPromote(args: Record<string, unknown>): Promise<unknown> { return this.callTool("memory_promote", args); }
}
