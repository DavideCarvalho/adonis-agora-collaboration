---
"@adonis-agora/collaboration": patch
---

perf: cut Redis commands for presence (join 6 → 4, list 4 → 2, leave 4 → 2, refresh tick 10 → 4 per document, idle 2.5 → 1.0 billable commands/s for 5 open docs) by using pipelines instead of MULTI/EXEC and batching member writes into one HSET and one ZADD.
