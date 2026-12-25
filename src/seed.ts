import type { LocalDatapackEngine } from "./engine.js";
import type { MemoryKind } from "./types.js";

/**
 * Seeded incident corpus: 8 production incidents, each with the dead-ends
 * agents actually burned time on, the decision that ended the argument,
 * and the fix that shipped. This is the corpus the token benchmark and
 * the dead-end recall proof run against — identical for every clone.
 */

interface SeedRow {
  kind: MemoryKind;
  title: string;
  body: string;
  tags: string[];
  agent: string;
}

const DP = "incident-memory";

const ROWS: SeedRow[] = [
  // --- Incident 1: auth refresh race ---
  { kind: "incident", agent: "triage-agent", tags: ["auth", "token", "race", "401"],
    title: "Intermittent 401s after access token refresh under parallel requests",
    body: "Users saw random logouts roughly once per hour. Logs showed bursts of 401 responses immediately after a successful token refresh, always when the dashboard fired six or more parallel API calls with an expired access token. Each call independently triggered a refresh; the identity provider rotated the refresh token on first use, so every subsequent refresh presented an already-rotated token and was rejected as reuse, which revoked the whole token family and forced a full re-login. Reproduction needed concurrency: a single request never failed, which is why staging smoke tests stayed green for weeks while production burned." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["auth", "retry", "401"],
    title: "DEAD END: retrying 401 responses with backoff made logouts worse",
    body: "First attempt added automatic retry with exponential backoff on any 401. It made things measurably worse: retries raced the same rotation window, multiplied refresh attempts, and tripped the provider reuse detection faster, converting a one-in-twenty logout rate into one-in-five during the canary. Lesson recorded so no agent tries it again: a 401 caused by refresh-token rotation is not a transient error, retrying it is actively harmful. Reverted within the hour; the retry helper still exists for 5xx only and must never be wired to auth failures." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["auth", "token", "expiry", "clock"],
    title: "DEAD END: extending access token lifetime only hid the refresh race",
    body: "Second attempt stretched access token lifetime from 15 to 60 minutes to reduce refresh frequency. Logout rate dropped but did not disappear, and security review rejected the change because it widened the stolen-token window fourfold for zero root-cause progress. The race still fired whenever expiry finally happened under load. Recorded as a dead end: lifetime tuning changes how often a concurrency bug triggers, never whether it triggers. Any future proposal to fix auth flakes by changing expiry should be rejected on sight with a link to this memory." },
  { kind: "decision", agent: "reviewer-agent", tags: ["auth", "single-flight", "decision"],
    title: "DECISION: single-flight refresh with a shared in-flight promise",
    body: "Decision after two dead ends: all concurrent callers must share exactly one in-flight refresh. The first caller to notice expiry starts the refresh and stores the promise; every other caller awaits the same promise instead of starting its own. This guarantees one rotation per expiry window regardless of parallelism, which matches how the identity provider expects refresh tokens to be used. Alternative considered was a server-side token broker, rejected as over-engineering for a client-side race. Decision owner reviewer-agent, agreed by triage and fixer after the retry canary data came in." },
  { kind: "fix", agent: "fixer-agent", tags: ["auth", "single-flight", "fix"],
    title: "FIX: single-flight token refresh shipped, logout rate to zero",
    body: "Implemented a module-level in-flight refresh promise cleared in a finally block, with a queue of waiters resolved with the new access token. Added a regression test firing 50 parallel requests against an expired token and asserting exactly one refresh call and zero 401s. Production logout rate fell to zero within one deploy and stayed there for 30 days of monitoring. The key detail future agents must preserve: clear the in-flight slot only after waiters resolve, otherwise a late caller starts a second refresh inside the same rotation window and the bug returns." },
  { kind: "note", agent: "triage-agent", tags: ["auth", "monitoring"],
    title: "Watch refresh-token reuse alarms as the early signal for auth races",
    body: "The identity provider emits a reuse-detection alarm minutes before users report logouts. Wiring that alarm to the on-call channel turned a user-reported mystery into a paged, timestamped signal. Any future auth incident should start by checking reuse alarms and refresh concurrency, in that order, before reading application code. This note exists because the first investigation spent two days in session middleware that was never at fault." },

  // --- Incident 2: pg pool exhaustion ---
  { kind: "incident", agent: "triage-agent", tags: ["postgres", "pool", "timeout", "database"],
    title: "API latency cliffs every afternoon from Postgres connection pool exhaustion",
    body: "p99 latency jumped from 180ms to 9 seconds most afternoons, with pool wait queue depth spiking while database CPU sat idle. The database was healthy; the application was starving itself. Long-running report queries held connections for tens of seconds, and request handlers queued behind them. Because the pool is per-process and we run twelve replicas, total possible connections also approached the server limit, so raising the pool size had a hard ceiling. The pattern correlated with the reporting cron, not with user traffic, which misdirected the first two investigations toward load testing." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["postgres", "pool", "scaling"],
    title: "DEAD END: raising pool size moved the cliff, then hit the server limit",
    body: "Raising per-process pool size from 10 to 40 delayed the afternoon cliff by about an hour, then produced a worse failure: total connections across replicas exceeded the Postgres max_connections setting and new deploys could not connect at all. Bigger pools also let more report queries run concurrently, increasing lock contention. Recorded so nobody repeats it: pool size is a concurrency budget shared across every replica, not a per-process knob you turn until latency improves. The arithmetic replicas times pool size must stay under the server limit with headroom for migrations and admin sessions." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["postgres", "timeout", "retry"],
    title: "DEAD END: statement timeouts on report queries caused retry storms",
    body: "Adding a 5 second statement timeout to report queries looked principled and backfired: the reporting job retried each killed query immediately, so the same expensive scans restarted continuously and held connections almost permanently. Timeout without backoff and without fixing the query plan is a load amplifier. If a future agent proposes timeouts as the fix for pool exhaustion, this memory is the rebuttal: first separate the workloads, then tune timeouts with jittered backoff on the retry side." },
  { kind: "decision", agent: "reviewer-agent", tags: ["postgres", "pool", "isolation", "decision"],
    title: "DECISION: separate pools for request traffic and reporting, hard budgets",
    body: "Decision: split into two pools with hard budgets, request pool sized for p99 concurrency, reporting pool capped at 4 connections with a queue and a deadline after which reports defer instead of competing. Total budget across replicas documented in the runbook with the multiplication shown. A pgbouncer-style external pooler was considered and deferred: correct long-term, but the in-process split solved the incident in a day without new infrastructure. Revisit the external pooler when replica count doubles." },
  { kind: "fix", agent: "fixer-agent", tags: ["postgres", "pool", "fix", "index"],
    title: "FIX: workload pool isolation plus missing index on report query",
    body: "Shipped separate pools and, while profiling the reporting queries, found the real amplifier: a sequential scan over 40 million rows because the composite index on tenant and created_at was never created after a schema split. Adding the index cut the worst report from 38 seconds to 0.4 seconds. Afternoon p99 returned to 190ms and pool wait queue stayed at zero for a month. Future pool incidents: check for missing indexes and workload mixing before touching pool sizes, in that order." },
  { kind: "note", agent: "reviewer-agent", tags: ["postgres", "runbook"],
    title: "Pool wait queue depth is the metric; database CPU was a red herring",
    body: "Every dashboard led with database CPU, which was idle throughout, sending investigators to the wrong layer. The signal that mattered was application-side pool wait queue depth and connection hold time by query fingerprint. Both are now first-row panels. When latency cliffs appear with an idle database, suspect client-side queueing before server capacity." },

  // --- Incident 3: cache stampede ---
  { kind: "incident", agent: "triage-agent", tags: ["cache", "redis", "stampede", "hot-key"],
    title: "Cache stampede on hot key expiry took the origin down for 11 minutes",
    body: "A single product page key with a 60 second TTL expired during a traffic spike; thousands of concurrent requests missed simultaneously and all queried the origin database, which saturated and started timing out, which prevented the cache from ever refilling. Classic thundering herd. The origin query itself was fast in isolation, around 40ms, so load tests with warm cache never reproduced it. Only the synchronized expiry of a hot key under real traffic created the failure, and it self-sustained because every retry also missed." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["cache", "ttl", "jitter"],
    title: "DEAD END: longer TTL only made the eventual stampede bigger",
    body: "Extending the hot key TTL from 60 seconds to 10 minutes reduced stampede frequency but increased blast radius: more traffic accumulated behind the key, so when it finally expired the herd was ten times larger and the outage lasted longer. TTL tuning trades frequency for severity on hot keys. Jitter alone was also insufficient because one key has one expiry no matter how you jitter it. Recorded to kill the recurring suggestion that cache incidents are TTL problems; on hot keys they are concurrency problems." },
  { kind: "decision", agent: "reviewer-agent", tags: ["cache", "stale-while-revalidate", "decision"],
    title: "DECISION: stale-while-revalidate with single-flight refill lock",
    body: "Decision: serve stale content while exactly one request refills the cache under a short lock; everyone else gets the stale value immediately. Staleness budget agreed with product at 30 seconds for product pages, zero for pricing. This bounds origin load to one query per key per refresh window regardless of traffic, which is the invariant that actually prevents stampedes. Probabilistic early expiration was considered and kept as a later refinement, not the primary defense." },
  { kind: "fix", agent: "fixer-agent", tags: ["cache", "fix", "lock"],
    title: "FIX: SWR plus refill lock, origin QPS during expiry fell 400x",
    body: "Implemented stale-while-revalidate with a Redis SET NX lock with 5 second expiry as the refill guard, falling back to stale on lock contention. Measured origin queries during a hot key expiry under load test: from roughly 4,000 concurrent to exactly 1. The lock expiry matters: if the refilling process dies, the lock must free itself or the key serves stale forever, so lock TTL plus a stale-age alarm were shipped together. Any future cache work must preserve both halves." },
  { kind: "note", agent: "triage-agent", tags: ["cache", "monitoring"],
    title: "Alarm on stale age, not cache hit ratio",
    body: "Hit ratio stayed above 98 percent during the stampede because only one key was involved. Stale age per hot key and refill lock contention are the metrics that would have paged us in the first minute. Hit ratio is a cost metric, not a health metric, for hot-key workloads." },

  // --- Incident 4: webhook idempotency ---
  { kind: "incident", agent: "triage-agent", tags: ["webhook", "payments", "idempotency", "duplicate"],
    title: "Duplicate payment webhooks double-credited customer balances",
    body: "The payment provider retried webhook deliveries after our endpoint answered slowly, and our handler credited the balance on every delivery. Fourteen customers were double-credited before finance caught it in reconciliation. The provider documents at-least-once delivery; our handler implicitly assumed exactly-once. The event id was present in every payload and ignored. Slow acknowledgment was the trigger, missing idempotency was the bug, and the two compounded: the slower we got, the more duplicates arrived." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["webhook", "dedupe", "memory"],
    title: "DEAD END: in-memory dedupe set lost state on every deploy",
    body: "First fix kept processed event ids in an in-memory set. It passed tests and failed in production within a day: deploys and autoscaling meant each replica had its own set and every restart forgot everything, so duplicates delivered to a different replica or after a deploy still double-credited. Idempotency state must live in the same transactional store as the balance it protects. Any agent proposing in-process dedupe for money movement should be shown this memory and stopped." },
  { kind: "decision", agent: "reviewer-agent", tags: ["webhook", "idempotency", "decision", "payments"],
    title: "DECISION: idempotency key table with unique constraint, same transaction",
    body: "Decision: insert the provider event id into a processed_events table with a unique constraint inside the same database transaction that credits the balance. Duplicate delivery violates the constraint, the transaction rolls back, and we return 200 so the provider stops retrying. Returning 200 on duplicates is deliberate: a 4xx would trigger more retries of an event we have already applied. The unique constraint is the mechanism, not application-level checking, because check-then-insert races under concurrent duplicate delivery." },
  { kind: "fix", agent: "fixer-agent", tags: ["webhook", "fix", "idempotency"],
    title: "FIX: transactional idempotency shipped, duplicates now no-op with 200",
    body: "Shipped the processed_events table, wrapped credit plus insert in one transaction, and ack fast by moving downstream notifications to a queue. Replayed the original duplicate deliveries against staging: balances unchanged, all responses 200. Added a reconciliation job comparing provider settlement totals to credited totals daily, so any future double-credit is caught by us within a day instead of by finance within a week. Fast ack matters too: handlers should acknowledge in under a second and process asynchronously." },
  { kind: "note", agent: "reviewer-agent", tags: ["payments", "reconciliation"],
    title: "Every money path needs an independent reconciliation check",
    body: "The bug was found by reconciliation, not monitoring, because every individual request looked successful. Any code path that moves money needs a scheduled comparison against the provider record of truth, with differences paged. Correctness of the handler and detection of handler failure are separate systems; ship both." },

  // --- Incident 5: k8s OOM ---
  { kind: "incident", agent: "triage-agent", tags: ["kubernetes", "oom", "memory", "node"],
    title: "Nightly OOMKills on the image worker after batch size change",
    body: "The image-processing worker started dying with OOMKilled every night around 02:00, coinciding with a partner bulk import. Each pod loaded the full batch into memory before processing; batch size had grown from 200 to 5,000 images, and decoded bitmaps are roughly 40 times their compressed size. Memory limit was 2Gi, working set peaked near 6Gi. Kubernetes killed the container, the job retried from scratch, and the retry hit the same wall, so the import never completed and the queue backed up into the morning." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["kubernetes", "memory", "limits"],
    title: "DEAD END: raising memory limit to 8Gi just moved the kill to the node",
    body: "Raising the container memory limit let one pod survive by consuming most of the node, which then evicted neighboring pods including the API. The workload memory grows linearly with batch size, so any fixed limit is a temporary reprieve until the next bigger batch. Recorded: when memory usage scales with input size, the fix is streaming or chunking, never a bigger limit. Limit raises are for fixed working sets that were misestimated, which this was not." },
  { kind: "decision", agent: "reviewer-agent", tags: ["kubernetes", "streaming", "decision"],
    title: "DECISION: stream processing with bounded concurrency, memory independent of batch",
    body: "Decision: process images as a stream with at most 8 concurrent decodes, so peak memory is a function of concurrency, not batch size. Checkpoint progress per image so a killed pod resumes instead of restarting the batch. This makes the memory limit meaningful again and lets us set requests honestly for scheduling. The alternative, splitting batches at the producer, was rejected because it pushes our implementation detail onto every partner integration." },
  { kind: "fix", agent: "fixer-agent", tags: ["kubernetes", "fix", "streaming"],
    title: "FIX: streaming worker, peak memory flat at 700Mi for any batch size",
    body: "Rewrote the worker to pull from a queue with bounded concurrency and per-item checkpointing. Peak memory measured flat at about 700Mi for batches of 200, 5,000, and a synthetic 50,000. Nightly import completes in 22 minutes with zero OOMKills over 60 days. The checkpoint table also made retries cheap, which removed the retry-amplification half of the original incident. Future bulk jobs must state their memory bound as a function of concurrency in the design doc, or they do not ship." },
  { kind: "note", agent: "triage-agent", tags: ["kubernetes", "alerting"],
    title: "Alert on OOMKill reason, not just pod restarts",
    body: "Restart count alerts fired but were indistinguishable from deploy churn, so the first three nights were ignored. Alerting specifically on lastState terminated reason OOMKilled, grouped by workload, pages only for real memory failures. Restart metrics without reasons are noise." },

  // --- Incident 6: timezone / DST ---
  { kind: "incident", agent: "triage-agent", tags: ["timezone", "dst", "scheduling", "cron"],
    title: "Scheduled reports fired an hour late after daylight saving transition",
    body: "After the spring DST transition, customer reports scheduled for 09:00 local arrived at 10:00. The scheduler stored the next run as a UTC timestamp computed once at creation, so the wall-clock intent was lost the moment the offset changed. Users think in wall-clock time, the system stored an instant, and the two diverge twice a year. Only customers in DST regions were affected, which made the bug look regional and delayed diagnosis by a day." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["timezone", "offset", "cron"],
    title: "DEAD END: storing a fixed UTC offset per user breaks at every transition",
    body: "A quick fix stored each user UTC offset and added it at fire time. It worked until the autumn transition, when every stored offset was stale by an hour in the opposite direction. An offset is a snapshot, not a timezone; it cannot express future rule changes or transitions. Recorded because this fix gets proposed every time: store the IANA timezone name and the wall-clock time, compute instants at scheduling time, never persist a bare offset as user intent." },
  { kind: "decision", agent: "reviewer-agent", tags: ["timezone", "decision", "scheduling"],
    title: "DECISION: store wall-clock plus IANA zone, resolve instants per occurrence",
    body: "Decision: schedules persist local time and IANA zone name; each occurrence instant is computed from those at enqueue time using the tz database. Ambiguous times during fall-back resolve to the first occurrence, nonexistent times during spring-forward shift forward by the gap, and both rules are documented in the product help. This matches user intent, which is the only correct semantics for recurring local schedules. One-shot reminders remain stored as instants, because there the instant is the intent." },
  { kind: "fix", agent: "fixer-agent", tags: ["timezone", "fix", "dst"],
    title: "FIX: zone-aware scheduling shipped with transition tests for 6 zones",
    body: "Migrated schedules to wall-clock plus zone, backfilled zones from account settings, and added tests covering spring-forward gaps and fall-back ambiguity across six zones including half-hour and 45-minute offsets. Two transitions have passed since with zero timing complaints. The test fixtures pin specific transition dates so tz database updates that change future rules fail loudly in CI instead of silently in production." },
  { kind: "note", agent: "reviewer-agent", tags: ["timezone", "testing"],
    title: "Time bugs need transition-date fixtures, not relative offsets",
    body: "Tests using now plus one hour never cross a transition and never catch these bugs. Pin fixtures to real transition instants for representative zones. Any scheduling change without a transition fixture should be sent back in review." },

  // --- Incident 7: queue poison message ---
  { kind: "incident", agent: "triage-agent", tags: ["queue", "poison-message", "retry", "worker"],
    title: "One malformed message blocked the order queue for three hours",
    body: "A single order message with a null currency field crashed the consumer, which retried it immediately, crashed again, and looped. Because the queue preserved order per partition, every later order for that partition waited behind the poison message. Head-of-line blocking turned one bad record into a three-hour order outage. The producer had deployed a schema change without a version bump, so consumers received a shape they could not parse and had no path to skip." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["queue", "retry", "backoff"],
    title: "DEAD END: exponential backoff alone still blocks the partition forever",
    body: "Adding backoff slowed the crash loop but the poison message still never succeeded, so the partition stayed blocked indefinitely, just more politely. Backoff fixes transient failures; a deterministically malformed message is a permanent failure and needs a bounded retry count plus somewhere to go. Recorded because backoff is the reflexive first answer to every queue incident. Ask first whether the failure can ever succeed on retry; if not, backoff is decoration." },
  { kind: "decision", agent: "reviewer-agent", tags: ["queue", "dlq", "decision"],
    title: "DECISION: max 5 attempts then dead-letter queue with replay tooling",
    body: "Decision: bounded retries with backoff and jitter, then dead-letter queue, partition proceeds. DLQ messages carry the original payload, error, and attempt history, and a replay tool requeues them after a fix with the same idempotency keys. Alert fires on first DLQ arrival, not on depth, because one poison message is already an incident. Schema versioning with consumer-side tolerance for unknown fields was adopted at the same time so producer changes stop being consumer outages." },
  { kind: "fix", agent: "fixer-agent", tags: ["queue", "fix", "dlq"],
    title: "FIX: DLQ plus schema tolerance, poison messages now isolated in seconds",
    body: "Shipped bounded retries, DLQ routing, replay CLI, and tolerant parsing that defaults missing optional fields while rejecting truly invalid ones to the DLQ with a reason code. In the next producer schema drift, three messages landed in the DLQ, alerted immediately, and were replayed after a consumer patch with zero partition blockage. The replay tool preserving idempotency keys is the detail that makes replay safe for orders; without it, replay risks double-processing." },
  { kind: "note", agent: "triage-agent", tags: ["queue", "schema"],
    title: "Producer schema changes are consumer incidents waiting to happen",
    body: "Both queue outages this year started as producer deploys. Contract tests in the producer pipeline, run against consumer schemas, now block breaking changes before deploy. Queue consumers should assume payloads will drift and design the failure path first." },

  // --- Incident 8: search relevance / index lag ---
  { kind: "incident", agent: "triage-agent", tags: ["search", "index", "lag", "relevance"],
    title: "New listings invisible in search for up to 40 minutes after creation",
    body: "Sellers created listings that appeared on their profile immediately but not in search for up to 40 minutes. The indexing pipeline batched updates every 15 minutes and a failing transformer silently dropped batches containing emoji in titles, retrying them into the next window. Two bugs compounded: batch latency set the floor, silent drops set the ceiling. Support tickets said search is broken; the truth was indexing was lossy and nobody was alerted because the pipeline reported success on partial batches." },
  { kind: "dead-end", agent: "fixer-agent", tags: ["search", "cache", "index"],
    title: "DEAD END: clearing the search cache did nothing, index itself was stale",
    body: "First response flushed search result caches repeatedly, which changed nothing because the documents were never in the index. Cache flushing is the search equivalent of turning it off and on again: it feels like action and produces no information. Recorded so the next responder checks document presence in the index directly before touching any cache layer. Diagnosis order matters: source of truth first, derived copies second, caches last." },
  { kind: "decision", agent: "reviewer-agent", tags: ["search", "indexing", "decision", "cdc"],
    title: "DECISION: change-data-capture indexing with per-document error isolation",
    body: "Decision: stream changes via CDC into the indexer with per-document error isolation, so one malformed listing fails alone into a quarantine table instead of poisoning its batch. Freshness target under 60 seconds from creation to searchable, measured end to end with a synthetic probe listing created every minute. Batch reindex remains as a nightly reconciliation that compares counts and repairs drift, because streaming systems still need a ground-truth sweep." },
  { kind: "fix", agent: "fixer-agent", tags: ["search", "fix", "cdc"],
    title: "FIX: CDC indexing shipped, freshness p95 now 23 seconds",
    body: "Shipped CDC-based indexing with quarantine for unparseable documents and a freshness probe. p95 creation-to-searchable fell from 40 minutes to 23 seconds. The emoji transformer bug was fixed and covered by fixtures, but the structural win is isolation: bad documents quarantine individually with an alert, good documents never wait for them. Nightly reconciliation has caught two drift cases since, both repaired automatically before sellers noticed." },
  { kind: "note", agent: "reviewer-agent", tags: ["search", "observability"],
    title: "Partial batch success must be reported as failure with counts",
    body: "The pipeline logged success while dropping documents, which hid the bug for weeks. Any batch job must report attempted, succeeded, and quarantined counts, and alert when quarantined is nonzero. Success with silent loss is the most expensive kind of green dashboard." },
];

export function seedCorpus(engine: LocalDatapackEngine): { added: number; datapack: string } {
  let added = 0;
  ROWS.forEach((row, i) => {
    engine.memoryAdd({
      datapack: DP,
      scope: "shared",
      kind: row.kind,
      title: row.title,
      body: row.body,
      tags: row.tags,
      agent: row.agent,
      session: `seed-incident-${Math.floor(i / 5) + 1}`,
      source: "seed-corpus",
    });
    added += 1;
  });
  // One private memory to demonstrate the promotion gate in the demo.
  const priv = engine.memoryAdd({
    datapack: DP, scope: "private", kind: "note",
    title: "Private hypothesis: refresh race may also affect mobile SDK token storage",
    body: "Unverified: the mobile SDK stores refresh tokens in shared preferences and may have the same concurrent-refresh race as the web client did. Needs a reproduction before this becomes shared knowledge. Contact on file for the SDK owner was redacted on write; ask triage-agent for the thread.",
    tags: ["auth", "mobile", "hypothesis"], agent: "fixer-agent",
    session: "seed-private", source: "seed-corpus",
  });
  engine.memoryPromoteRequest(priv.id, "fixer-agent");
  return { added: added + 1, datapack: DP };
}

export const SEED_DATAPACK = DP;
export const SEED_COUNT = ROWS.length + 1;
