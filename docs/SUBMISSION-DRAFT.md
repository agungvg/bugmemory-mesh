# ContextCon Submission Draft — BugMemory Mesh

> HackerEarth: Yugabyte ContextCon — Remember Everything.
> Deadline 17 Jan 2027, 23:59 PT. Solo, free, worldwide 18+.
> Fill every field from this file; attach `docs/demo.mp4` (<5 min) and the
> public GitHub repo. **Before submitting:** sign up for Meko, set
> `MEKO_API_KEY`, run `bugmemory meko-tools` + `npm start`, screenshot the
> MEKO_CLOUD mode badge + a mirrored write, and add that proof to the
> description (marked TODO below). Do not submit cloud claims without it.

## Project name

BugMemory Mesh

## Tagline

No agent solves the same bug twice — multi-agent incident memory on Meko, dead-ends first.

## Theme

Coding agents that never solve the same bug twice · auditability · token efficiency

## Description (paste-ready)

Coding agents have amnesia with confidence. Every session starts from zero, so
the same dead-ends get re-explored at full price: the retry that made logouts
worse, the pool-size raise that hit the server limit, the cache flush that did
nothing. Generic agent memory stores facts; what teams actually need stored is
judgment — what already failed, what was decided, and why.

BugMemory Mesh is a shared incident memory for multi-agent teams, built on
Meko as the shared context engine. Triage, fixer and reviewer agents share one
datapack of incidents, dead-ends, decisions and fixes, each with provenance
(agent, session, source, approver). Before fixing anything, an agent searches
shared memory — dead-ends are relevance-boosted so "what already failed"
surfaces first — and injects only the relevant slice into context.

Memory becomes knowledge through a gate: agents record privately, request
promotion, and a reviewer agent approves; the author cannot approve their own
memory (enforced in code, covered by tests). Secrets and PII are redacted
before write. Every add, request, approval and rejection lands in an audit
trail, so "why did the agent do that?" is a two-minute lookup.

Measured on the seeded corpus (8 production incidents, 42 shared memories):
whole-history context costs 5,848 tokens; the retrieved top-3 slice costs
437–517 tokens — 92.1% average token savings — with the relevant dead-end
recalled in the top-3 in 8 of 8 incident queries. One command reproduces all
of it offline: `npm run demo`.

Surfaces: `bugmemory` CLI, an MCP server (stdio, 8 tools) any coding agent can
mount, a REST API, and a mobile-first web demo. The Meko adapter is a
clean-room MCP JSON-RPC client wrapping datapack_list, memory_add,
memory_search, context_search, conversation_create, conversation_add_message
and memory_promote. Without a key everything runs on an identical-interface
local engine and labels itself LOCAL; set MEKO_API_KEY and writes mirror to
the Meko cloud datapack (MEKO_CLOUD).

TODO before submit: attach MEKO_CLOUD proof screenshot (mode badge + mirrored
write + `bugmemory meko-tools` output) after key signup.

## Links

- GitHub (public): https://github.com/agungvg/bugmemory-mesh
- Live demo: https://bugmemory-mesh.vercel.app
- Demo video: attach `docs/demo.mp4` (2–3 min, captioned)

## Tech stack

TypeScript (zero runtime dependencies) · MCP JSON-RPC 2.0 · Meko context
engine · Node.js CLI / MCP server / REST API · deterministic TF-IDF relevance ·
secret/PII redaction · node:test (8/8)

## X thread (post on submit day, attach demo video + screenshots)

1/ Coding agents forget everything between sessions — so they re-explore the
same dead-ends at full price. I built BugMemory Mesh for @Yugabyte
ContextCon: shared incident memory for agent teams, powered by Meko. 🧵

2/ Triage, fixer and reviewer agents share one datapack: incidents, dead-ends,
decisions, fixes — with provenance. Before fixing, an agent searches memory.
Dead-ends surface first: "retrying 401s made logouts worse" is learned before
a line of code is written, not after a canary.

3/ Measured, not asserted: whole incident history = 5,848 tokens. Retrieved
slice ≈ 460. That's 92.1% average token savings, dead-end recall 8/8.
Reproduce offline in one command: npm run demo

4/ Memory becomes knowledge through a gate: private → promotion request →
reviewer approval. Authors can't approve their own memories. Secrets are
redacted before write. Every step is auditable.

5/ CLI + MCP server (8 tools) + REST + web demo. Local mode is labelled
honestly; set MEKO_API_KEY and writes mirror to Meko cloud.
Repo: https://github.com/agungvg/bugmemory-mesh
Demo: https://bugmemory-mesh.vercel.app

## Pre-submit checklist

- [ ] Meko signup + API key created by Lyso; `MEKO_API_KEY` set locally (never committed)
- [ ] `node dist/src/cli.js meko-tools` output captured (real cloud tool list)
- [ ] `npm start` shows mode MEKO_CLOUD; one mirrored write verified in Meko
- [ ] Cloud proof screenshot added to description + repo README
- [ ] Demo video uploaded (<5 min), repo public, live demo URL filled in
- [ ] Submit on HackerEarth before 17 Jan 2027 23:59 PT
