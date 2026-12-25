# BugMemory Mesh — Pitch

## The problem

Coding agents have amnesia with confidence. Every session starts from zero, so
the same dead-ends get re-explored at full price: the retry that made logouts
worse, the pool-size raise that hit the server limit, the cache flush that did
nothing. Teams pay three times — in tokens dumped into context "just in case",
in canaries that re-prove known failures, and in incident reviews nobody can
reconstruct because the reasoning evaporated with the session.

Generic agent memory doesn't fix this. Storing facts ("the pool size is 10")
is not the same as storing **judgment** ("raising the pool size already failed,
here is the arithmetic for why").

## The product

BugMemory Mesh is a shared incident memory for multi-agent teams, built on
Meko as the context engine:

- **Triage, fixer and reviewer agents share one datapack** of incidents,
  dead-ends, decisions, fixes and notes — each with provenance.
- **Search before fixing.** The MCP tool contract is explicit:
  `bugmemory_search` first, `bugmemory_add` after learning. Dead-ends are
  relevance-boosted so "what already failed" surfaces before "what might work".
- **Private → approval → shared.** Agents record privately; promotion to
  shared knowledge requires a reviewer agent's approval. The author cannot
  approve their own memory — enforced in code. This is how a mesh avoids
  becoming a rumor mill.
- **Redaction before write.** Secrets and PII are stripped before storage,
  locally or in Meko. Shared memory must never become a credential leak.
- **Auditability.** Every add, request, approval and rejection is an audit
  event. "Why did the agent do that?" is a two-minute lookup, not archaeology.
- **Token efficiency, measured.** Inject the retrieved slice, not the whole
  history.

## Measured, not asserted

Seeded corpus: 8 production incidents, 42 shared memories, 5,848 tokens if
dumped whole. Across 8 incident queries, the top-3 retrieved slice costs
437–517 tokens — **92.1% average savings** — and the relevant dead-end lands
in the top-3 **8 out of 8 times**. One command reproduces all of it offline:

```bash
npm run demo
```

## Why Meko

The mesh needs memory that outlives sessions, is shared across agents, and is
queryable as context — exactly Meko's datapack + MCP model. BugMemory Mesh
speaks to Meko through a clean-room MCP JSON-RPC client (`datapack_list`,
`memory_add`, `memory_search`, `context_search`, `conversation_create`,
`conversation_add_message`, `memory_promote`), and mirrors every write to the
cloud datapack when `MEKO_API_KEY` is set. Without a key it runs on a local
engine with the identical interface and labels itself **LOCAL** everywhere —
so the demo is honest, offline-runnable, and one env var from cloud.

## Who it's for

Any team running more than one coding agent — or one agent across many
sessions — on a codebase with incident history worth remembering. That is
every team that has ever written a postmortem and then watched an agent
repeat the mistake the postmortem described.

## One line

**Postmortems humans forget, agents re-live. BugMemory Mesh makes the mesh
remember — dead-ends first.**
