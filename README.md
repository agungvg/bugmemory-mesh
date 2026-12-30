# BugMemory Mesh

**No agent solves the same bug twice.**

Multi-agent incident memory built for **ContextCon — Remember Everything**
(Yugabyte × HackerEarth), using **Meko** as the shared context engine.

Triage, fixer and reviewer agents share one datapack of incidents, **dead-ends**,
decisions and fixes. Before fixing anything, an agent searches what the team
already learned — including what already failed — and injects only the relevant
slice into context.

![BugMemory Mesh](assets/logo-512.png)

## Measured results (reproduce in one command)

```bash
npm install
npm run demo
```

On the seeded corpus (8 production incidents, 42 shared memories):

| Metric | Measured |
|---|---|
| Whole-corpus baseline (dump everything into context) | **5,848 tokens** |
| Retrieved top-3 slice actually injected | **437–517 tokens** per query |
| Average token savings across 8 incident queries | **92.1%** |
| Dead-end recall in top-3 | **8/8** |
| Test suite | **8/8 pass**, `tsc` clean |

Full captured output: [`docs/demo-output.txt`](docs/demo-output.txt) ·
method: [`docs/POC-REPORT.md`](docs/POC-REPORT.md)

## Why dead-ends are the product

Generic agent memory stores facts. BugMemory Mesh stores **what not to do again**:
"retrying 401s made logouts worse", "raising the pool size hit the server limit",
"in-memory dedupe lost state on every deploy". A fixing agent that recalls the
dead-end first skips the canary, the rollback and the incident review. Decisions
carry provenance (agent, session, source, approver), so "why did the agent do
that?" is answerable from the audit trail in under two minutes.

## Architecture

```mermaid
flowchart LR
    subgraph Agents
        T[triage-agent]
        F[fixer-agent]
        R[reviewer-agent]
    end
    subgraph Surfaces
        CLI[bugmemory CLI]
        MCP[MCP server · stdio · 8 tools]
        REST[REST API + web demo]
    end
    SVC[BugMemoryService<br/>redaction · relevance · promotion gate · audit]
    LOCAL[(Local datapack engine<br/>atomic JSON · mode 0600)]
    MEKO[Meko context engine<br/>MCP JSON-RPC · MEKO_CLOUD]

    T --> CLI
    F --> MCP
    R --> REST
    CLI --> SVC
    MCP --> SVC
    REST --> SVC
    SVC --> LOCAL
    SVC -. "MEKO_API_KEY set:<br/>writes mirror via memory_add" .-> MEKO
```

**Honest mode labelling:** without `MEKO_API_KEY` everything runs on the local
datapack engine and says **LOCAL** everywhere — CLI, REST, MCP results, web UI.
Set the key and the mode flips to **MEKO_CLOUD**; writes mirror to your Meko
datapack through a clean-room MCP JSON-RPC client (`src/meko.ts`, written from
the generic MCP spec — no vendor SDK or installer). Cloud evidence is only ever
produced by a real keyed call. No key, no cloud claims.

## Quick start

```bash
npm install
npm run demo     # one-command proof: recall + token bench + promotion gate + audit
npm test         # 8 tests: recall, bench, redaction, promotion, persistence, MCP client
npm start        # web demo + REST API on http://localhost:4173 (auto-seeds)
npm run mcp      # MCP server on stdio for your coding agent
```

### CLI

```bash
npm run build
node dist/src/cli.js status
node dist/src/cli.js seed
node dist/src/cli.js search "users logged out 401 token refresh"
node dist/src/cli.js context "postgres pool exhaustion" --limit 3
node dist/src/cli.js add --kind dead-end --agent fixer-agent \
  --title "DEAD END: ..." --body "tried X, failed because Y" --tags auth,retry
node dist/src/cli.js promote <id> --agent fixer-agent
node dist/src/cli.js approve <id> --agent reviewer-agent   # author cannot self-approve
node dist/src/cli.js audit
node dist/src/cli.js bench
```

### MCP tools (mount in any MCP-capable coding agent)

`bugmemory_search` · `bugmemory_context` · `bugmemory_add` ·
`bugmemory_promote` · `bugmemory_approve` · `bugmemory_audit` ·
`bugmemory_status` · `bugmemory_bench`

Rule for agents: **call `bugmemory_search` before fixing, `bugmemory_add`
after learning.** Dead-ends included — especially dead-ends.

### REST API

`GET /api/status` · `GET /api/search?q=` · `GET /api/context?q=` ·
`GET /api/audit` · `GET /api/bench` · `POST /api/memories` ·
`POST /api/promote` · `POST /api/approve` · `POST /api/conversations`

### Meko cloud

```bash
# 1. Sign up for Meko and create an API key (your account, your key)
# 2. Export it — never commit it
export MEKO_API_KEY="..."
export MEKO_MCP_URL="https://mcp.mekodata.ai/mcp"   # default
node dist/src/cli.js meko-tools    # lists the real tools on your Meko endpoint
npm start                          # mode: MEKO_CLOUD, writes mirror via memory_add
```

The adapter (`src/meko.ts`) speaks generic MCP JSON-RPC 2.0 over streamable
HTTP (JSON or SSE responses, session header, bearer auth, timeouts, typed
errors) and wraps `datapack_list`, `memory_add`, `memory_search`,
`context_search`, `conversation_create`, `conversation_add_message` and
`memory_promote`. If a tool is absent on the server, calls fail gracefully
with a typed `MekoError` — `tools/list` is the source of truth.

**Verified live 2026-12-30** against `mcp.mekodata.ai` with a real key:
49 tools listed, datapack "BugMemory Mesh"
(`49075215-1d14-40f8-abde-a94e1c53431a`, owner) found, a dead-end memory
mirrored via `memory_add` (id `22c8d70e-764e-4aca-9291-33103a3ffde4`) and
recalled by `memory_search` (score 0.629). Set `MEKO_DATAPACK_ID` to your
datapack UUID so writes land in the right datapack; the adapter creates a
conversation automatically because the live server requires
`conversation_id`.

![Meko cloud proof](docs/screenshots/meko-cloud-proof.png)

## How it works

- **Relevance:** deterministic TF-IDF over title/tags/body, title and tag terms
  weighted up, dead-ends boosted 1.25×, decisions 1.1×. Every hit explains
  itself via matched terms and score. No embeddings, no network, fully
  reproducible — the same query returns the same slice in CI and production.
- **Promotion gate:** memories start private. Promotion needs a request plus
  approval from a *different* agent; self-approval is rejected in code and
  covered by tests. Provenance stamps author and approver.
- **Redaction before write:** API keys, bearer tokens, JWTs, private keys,
  password assignments, emails, card numbers and phone numbers are stripped
  before anything is stored, locally or in Meko. A shared memory that leaks a
  credential is worse than no memory.
- **Audit trail:** every add, promotion request, approval, rejection and
  conversation message is an audit event with actor and timestamp.
- **Local engine:** one JSON file, atomic tmp+rename writes, mode `0600`,
  same interface as the cloud adapter — the whole demo and test suite run
  offline with zero accounts.
- **Token measurement:** one estimator (`src/tokens.ts`, chars/4) applied to
  both baseline and retrieved slice, so the savings ratio is meaningful;
  swap in a vendor BPE tokenizer for exact counts.

## Screenshots

| Mobile | Desktop |
|---|---|
| ![Mobile demo](docs/screenshots/mobile.png) | ![Desktop demo](docs/screenshots/desktop.png) |

## Project layout

```
src/
  engine.ts     local datapack engine: search, promotion, audit, conversations
  meko.ts       clean-room Meko MCP client (JSON-RPC, bearer, SSE-aware)
  service.ts    facade: LOCAL vs MEKO_CLOUD, write mirroring
  seed.ts       8-incident corpus (43 memories incl. 1 private)
  bench.ts      token-efficiency benchmark + dead-end recall proof
  cli.ts        bugmemory CLI
  mcp-server.ts MCP server (stdio, 8 tools)
  server.ts     REST API + web demo
  redact.ts     secret/PII redaction before write
  tokens.ts     token estimator (single swap point)
web/index.html  mobile-first demo (live API + static snapshot fallback)
tests/          8 tests, node:test
docs/           PITCH · POC-REPORT · DEMO-SCRIPT · SUBMISSION-DRAFT · demo.mp4
```

## Docs

- [PITCH.md](docs/PITCH.md) — the story in one page
- [POC-REPORT.md](docs/POC-REPORT.md) — judging-criteria table + evidence
- [DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md) — video script and shot list
- [SUBMISSION-DRAFT.md](docs/SUBMISSION-DRAFT.md) — HackerEarth fields, ready to paste

MIT · Built by Agung Permana (Lyso) for ContextCon.
