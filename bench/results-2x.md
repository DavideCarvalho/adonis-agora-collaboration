# Collaboration performance results (2.x aggressive track, 2026-12)

Branch: `perf/next-major` (based on `perf/1x-2026-12`). Keeps every 1.x improvement and replaces the two-key presence model (members hash + stamp sorted set) with one self-describing hash. No changeset is required for 2.x.

Reproduce exactly as for 1.x (same script, built 2.x worktree as `--branch`, origin/main worktree as `--baseline`):

```sh
flock /tmp/perfaudit-bench.lock -c 'node bench/bench-presence.mjs \
  --redis redis://127.0.0.1:<port> \
  --baseline /path/to/origin-main-worktree \
  --branch /path/to/perf-next-major --rounds 5'
```

## Billable Redis commands per operation (real Redis 7)

| Workload | Baseline (1.x main) | 1.x branch | 2.x branch | 2.x vs baseline |
|---|---:|---:|---:|---:|
| Join (one member) | 6 | 4 | **2** | -67% |
| List document presence | 4 | 2 | **1** | -75% |
| Leave (one member) | 4 | 2 | **1** | -75% |
| List with one expired member (prune) | 8 | 6 | **2** | -75% |
| Refresh tick — per document (3 members) | 10 | 4 | **2** | -80% |
| Refresh tick — 5 documents | 50 | 20 | **10** | -80% |
| Idle billable commands/s (5 docs open) | 2.5 | 1.0 | **0.5** | -80% |

Command breakdown (from `commandstats`): join = `HSET` (all members, each JSON value carries `seenAt`) + `EXPIRE` in a pipeline; list = `HGETALL` (+ one `HDEL` only when stale members are pruned); leave = `HDEL`; refresh tick = one pipelined `HSET` + `EXPIRE` per open document. No MULTI/EXEC, no stamp sorted set, no prune Lua script.

## Wall-clock throughput — Redis (ops/s, higher is better)

| Workload | Baseline median [min–max] | 2.x median [min–max] | Delta |
|---|---:|---:|---:|
| Join | 1773 [1720–1935] | 2715 [2072–2977] | +53% |
| List | 7036 [4433–10783] | 8628 [6041–11856] | +23% |
| Leave | 10997 [5208–19507] | 16473 [7187–22941] | +50% |
| Refresh tick (5 docs) | 2288 [1670–2560] | 5880 [1948–7475] | +157% |

Wall-clock is interleaved 5 rounds under `flock`; ranges are wide on the shared host, command counts are deterministic.

## Breaking changes and migration notes

1. **Stored member format now includes `seenAt`.**
   - Each hash field value is `JSON.stringify({ ...member, seenAt: <epoch ms> })`. `list()` still returns plain `PresenceMember` objects (the `seenAt` key is stripped) and still hides members older than the 60 s window.
   - `list()` on a 1.x-written value without `seenAt` lists it (legacy/unknown age, governed by the hash TTL), so old entries do not all disappear on deploy.
   - Any external consumer reading the Redis hash directly must tolerate/expect the extra `seenAt` field.

2. **The stamp sorted set `collab:presence:<doc>:seen` is gone.**
   - Nothing reads or writes it anymore; the `PRUNE_SCRIPT` Lua script is removed. Existing `:seen` keys from 1.x expire on their own (60 s TTL) and can be ignored, or removed with `DEL collab:presence:*:seen` if a clean cut is wanted.
   - `list()` prunes expired members with a plain `HDEL key field...` instead of an EVAL that ZSCOREd/HDEL'd/ZREM'd each one.

3. **Whole-hash TTL is now 180 s (3 × the 60 s member window) instead of 60 s.**
   - Member freshness is enforced by `seenAt` (60 s cutoff, refreshed every 20 s — unchanged cadence), so the key outlives the last member and `list()` can prune it instead of the whole hash vanishing while other members are still valid.
   - Idle keys from a fully disconnected document can linger up to 180 s before Redis removes them; they return no members after 60 s.

4. **Mixed 1.x / 2.x fleets.**
   - 2.x and 1.x share key names. A 1.x reader parses 2.x values and will expose the extra `seenAt` property in its returned member objects; 1.x instances do not see 2.x stamps in `:seen`, so they rely on the key TTL/their own refresh. 2.x reads 1.x values without `seenAt` as legacy live entries.
   - Recommended: deploy 2.x fleet-wide, or `DEL collab:presence:*` on cutover (presence is ephemeral and repopulates on the next join/refresh tick). No public API, signature or constructor changes.
