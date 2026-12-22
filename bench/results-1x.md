# Collaboration performance results (1.x, 2026-12)

Scope: Redis presence store (`packages/adonis/src/services/presence_service.ts`). The `perf/presence-pipeline` (#140) and `perf/lazy-heavy-deps` (#138) work was already merged to `main`; this branch starts from current `main` and removes the remaining MULTI/EXEC and per-member commands from presence writes/reads.

Reproduce with a real Redis 7 (`docker run -d --rm -p 127.0.0.1::6379 redis:7-alpine`), after building both roots:

```sh
flock /tmp/perfaudit-bench.lock -c 'node bench/bench-presence.mjs \
  --redis redis://127.0.0.1:<port> \
  --baseline /path/to/origin-main-worktree \
  --branch /path/to/perf-1x-2026-12 --rounds 5'
```

Method: billable Redis commands come from `INFO commandstats` deltas (EVAL = 1 + each `redis.call`, MULTI/EXEC counted, PING/INFO/CONFIG/QUIT/AUTH/HELLO/SELECT/COMMAND free — the Upstash model). Wall-clock rounds are interleaved baseline/branch with alternating order, 5 rounds, median [min–max]. The machine is shared, so wall-clock ranges are wide; command counts are deterministic. The refresh tick calls the private `store.refresh()` directly (the method the 20 s interval invokes) instead of waiting 20 s per sample; TTL is 60 s, so a tick refreshes 1/3 of the TTL.

## Billable Redis commands per operation (real Redis 7)

| Workload | Baseline | Branch | Delta |
|---|---:|---:|---:|
| Join (one member) | 6 | 4 | -33.3% |
| List document presence | 4 | 2 | -50.0% |
| Leave (one member) | 4 | 2 | -50.0% |
| List with one expired member (prune path) | 8 | 6 | -25.0% |
| Refresh tick — commands per document (3 members) | 10 | 4 | -60.0% |
| Refresh tick — total commands for 5 docs | 50 | 20 | -60.0% |
| Idle billable commands/s while 5 docs are open | 2.5 | 1 | -60.0% |

Breakdown (from `commandstats`):

- **Join** baseline = `MULTI`, `HSET`, `ZADD`, 2×`EXPIRE`, `EXEC` (6). Branch = `HSET`, `ZADD`, 2×`EXPIRE` in a pipeline (4). A stamp with several members is one multi-field `HSET` + one variadic `ZADD` + 2×`EXPIRE`.
- **List** baseline = `MULTI`, `HGETALL`, `ZRANGE`, `EXEC` (4). Branch = `HGETALL`, `ZRANGE` in a pipeline (2). The prune path drops MULTI/EXEC as well (8 → 6; the prune EVAL itself is unchanged).
- **Leave** baseline = `MULTI`, `HDEL`, `ZREM`, `EXEC` (4). Branch = `HDEL`, `ZREM` in a pipeline (2).
- **Refresh tick** baseline = 10 commands per doc (`MULTI` + one `HSET` + one `ZADD` per member + 2×`EXPIRE` + `EXEC`). Branch = 4 per doc (`HSET`, `ZADD`, 2×`EXPIRE`), all docs in one pipeline, one round trip per tick.

Dropping MULTI/EXEC is safe here: the members hash and the stamp sorted set are independent keys and every command is atomic on its own. A concurrent `list()` can observe the hash before or after the paired stamp write, which is the same read-your-writes tolerance as before (a missing stamp falls back to the key TTL, as documented); no invariant spans the two keys beyond eventual expiry. Public APIs, key names, stored member JSON, TTL (60 s) and refresh cadence (20 s) are unchanged.

## Wall-clock throughput — Redis (ops/s, higher is better)

| Workload | Baseline median [min–max] | Branch median [min–max] | Delta |
|---|---:|---:|---:|
| Join | 396 [77–1135] | 486 [296–497] | +22.7% |
| List | 707 [378–2344] | 1774 [255–3237] | +150.9% |
| Leave | 2221 [605–3953] | 2646 [1568–4393] | +19.1% |
| Refresh tick (5 docs) | 457 [286–793] | 954 [596–1304] | +108.8% |

Wall-clock medians are noisy on this shared host (ranges overlap; `join` moved both ways across runs). The deterministic command-count reductions are the primary result; the round-trip reduction from 10 → 4 commands per doc per tick is what lowers both Upstash billable commands and Redis work.

## Notes

- `leave()` still fires `HDEL` + `ZREM` even when the member was not tracked locally (unchanged behavior).
- `close()` and the timer lifecycle are unchanged (`unref`'d 20 s interval, stopped when the local roster empties).
- New integration tests assert join/list/leave use `pipeline()` and never `multi()`, and that a join emits one `HSET`, one `ZADD`, two `EXPIRE`s and `EXEC`.

