# BugMemory Mesh — PoC Report & Evidence

All numbers below were measured by running the code in this repo.
Reproduce everything with:

```bash
npm install
npm run demo    # recall + token bench + promotion gate + audit
npm test        # 8/8 tests, tsc clean
npm start       # web demo + REST on :4173
```

Captured output: [`demo-output.txt`](demo-output.txt) · [`test-output.txt`](test-output.txt)

## Judging criteria map

| Criterion (weight) | How BugMemory Mesh addresses it | Evidence in repo |
|---|---|---|
| **Use of Meko (30%)** | Meko is the shared-memory backbone: one datapack shared by triage/fixer/reviewer agents; clean-room MCP JSON-RPC client wrapping `datapack_list`, `memory_add`, `memory_search`, `context_search`, `conversation_create`, `conversation_add_message`, `memory_promote`; writes mirror to cloud when `MEKO_API_KEY` is set; identical-interface local engine for offline demo with honest LOCAL/MEKO_CLOUD labelling | `src/meko.ts`, `src/service.ts`, `bugmemory meko-tools`, mode badge in web UI + every API/MCP result |
| **Impact (25%)** | Coding agents never solve the same bug twice: dead-end-first recall prevents repeated failed fixes; measured 92.1% token savings vs whole-history context dumps; audit trail cuts "why did the agent do that?" to a lookup | bench table below, `src/bench.ts`, audit demo in `npm run demo` §4 |
| **Technical execution (20%)** | TypeScript, zero runtime dependencies; CLI + MCP server (stdio, 8 tools) + REST API + web demo; deterministic TF-IDF relevance with explainable scores; promotion gate with self-approval rejection; secret/PII redaction before write; atomic 0600 local store; 8/8 tests, `tsc` clean | `src/`, `tests/bugmemory.test.ts`, `docs/test-output.txt` |
| **Innovation (15%)** | Memory typed by epistemic status — dead-end / decision / fix / incident — with dead-ends relevance-boosted; private→reviewer-approval→shared promotion as an anti-rumor-mill gate; provenance on every record; token-efficiency as a measured, reproducible benchmark instead of a claim | `src/types.ts`, `src/engine.ts`, `src/bench.ts` |
| **Presentation (10%)** | Mobile-first web demo with live search over the real corpus, measured bench bars, honest mode labelling; logo (SVG + PNG 512); screenshots; 2–3 min captioned demo video; this report + pitch + submission draft | `web/index.html`, `assets/`, `docs/screenshots/`, `docs/demo.mp4` |

## Measured evidence

Corpus: 8 seeded production incidents → 42 shared memories (+1 private),
5,848 tokens whole (estimator: chars/4, same both sides — `src/tokens.ts`).

| Query (as a fixing agent would ask) | Baseline | Retrieved top-3 | Saved | Dead-end in top-3 |
|---|---:|---:|---:|:---:|
| users randomly logged out 401 after token refresh parallel requests | 5,848 | 517 | 91.2% | YES |
| postgres connection pool exhaustion latency afternoon report queries | 5,848 | 506 | 91.3% | YES |
| cache stampede hot key expiry origin database overload | 5,848 | 459 | 92.2% | YES |
| duplicate payment webhook double credited balance retry | 5,848 | 452 | 92.3% | YES |
| kubernetes worker OOMKilled memory batch image processing | 5,848 | 443 | 92.4% | YES |
| scheduled report hour late daylight saving timezone | 5,848 | 437 | 92.5% | YES |
| poison message blocked order queue consumer crash retry | 5,848 | 437 | 92.5% | YES |
| new listings not appearing in search index delay | 5,848 | 442 | 92.4% | YES |
| **Average** | | | **92.1%** | **8/8** |

Dead-end recall example (top-3 for the auth query): the incident record,
then "DEAD END: retrying 401 responses with backoff made logouts worse"
(score 4.362, by fixer-agent), then "DEAD END: extending access token
lifetime only hid the refresh race" (3.381). The agent learns both failed
approaches before writing a line of code.

Promotion gate evidence (`npm run demo` §3): self-approval rejected with
"author cannot approve their own promotion; a reviewer agent must approve";
reviewer approval flips scope private→shared and stamps `approvedBy`.

Redaction evidence (tests): API keys, bearer tokens, JWTs, AWS keys,
password assignments, emails and phone numbers stripped before write;
record carries a redaction count; stored body contains none of the secrets.

## Honest limits

- **Cloud proof pending the author's key.** This package was built without a
  Meko account key, deliberately: the adapter is clean-room (generic MCP
  JSON-RPC spec), and no cloud evidence is claimed. Before submitting, the
  author signs up, sets `MEKO_API_KEY`, runs `bugmemory meko-tools` +
  `npm start`, and captures the MEKO_CLOUD mirror as final proof. Everything
  else — recall, bench, gate, audit, surfaces — is proven locally today.
- **Relevance is lexical** (TF-IDF), not embedding-based. That is a feature
  for reproducibility and explainability; Meko's own `context_search` can
  take over ranking in cloud mode without changing any surface.
- **Token estimator** is chars/4 both sides; ratios hold, absolute counts
  will differ slightly under a vendor BPE tokenizer (one-function swap).
- Seed corpus is synthetic-but-realistic incident history, identical for
  every clone so judges reproduce the exact numbers.
