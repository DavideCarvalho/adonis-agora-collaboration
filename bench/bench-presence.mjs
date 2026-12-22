#!/usr/bin/env node
/**
 * Reproducible presence benchmark for adonis-collaboration.
 *
 * Measures against a real Redis 7:
 *  - billable commands per operation (INFO commandstats deltas; EVAL = 1 + each redis.call,
 *    MULTI/EXEC count, PING/INFO/CONFIG/QUIT/AUTH/HELLO/SELECT/COMMAND are free — Upstash model);
 *  - the periodic refresh tick for 5 docs x 3 members (the method the 20 s interval calls), and
 *    the resulting idle billable commands/second;
 *  - wall-clock throughput of join / list / leave / refresh (interleaved rounds).
 *
 * Usage (from the branch worktree, after building both roots):
 *   node bench/bench-presence.mjs --redis redis://127.0.0.1:6379 \
 *     --baseline /path/to/baseline --branch /path/to/branch
 * Run under `flock /tmp/perfaudit-bench.lock -c '...'` for clean wall-clock numbers.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(process.cwd(), 'packages/adonis/package.json'));
const { Redis } = require('ioredis');

const FREE = new Set([
  'ping',
  'info',
  'config',
  'quit',
  'auth',
  'hello',
  'select',
  'command',
  'client',
]);

function cliArg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const redisUrl = cliArg('--redis', 'redis://127.0.0.1:6379');
const TTL_SECONDS = 60;
const REFRESH_INTERVAL_MS = (TTL_SECONDS * 1000) / 3;

function parseStats(info) {
  const out = {};
  for (const line of info.split('\n')) {
    const m = /^cmdstat_([^:]+):calls=(\d+)/.exec(line.trim());
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

function billable(stats) {
  let total = 0;
  for (const [cmd, calls] of Object.entries(stats)) {
    if (!FREE.has(cmd.split('|')[0])) total += calls;
  }
  return total;
}

async function loadStore(root) {
  const mod = await import(
    pathToFileURL(path.join(root, 'packages/adonis/dist/src/services/presence_service.js')).href
  );
  return mod.RedisPresenceStore;
}

const members = [
  { userId: 'u_1', name: 'Ana', avatarUrl: null },
  { userId: 'u_2', name: 'Bruno', avatarUrl: null },
  { userId: 'u_3', name: 'Carla', avatarUrl: null },
];

async function timeIt(fn, iterations) {
  const start = process.hrtime.bigint();
  for (let i = 0; i < iterations; i++) await fn(i);
  const ns = Number(process.hrtime.bigint() - start);
  return (iterations / ns) * 1e9;
}

async function runChild(root) {
  const RedisPresenceStore = await loadStore(root);
  const admin = new Redis(redisUrl);
  const makeStore = () => new RedisPresenceStore(new Redis(redisUrl));

  async function count(name, setup, run, iterations) {
    await admin.flushall();
    const store = makeStore();
    await setup(store);
    await admin.config('RESETSTAT');
    await run(store);
    const stats = parseStats(await admin.info('commandstats'));
    await store.close();
    return {
      perOp: Number((billable(stats) / iterations).toFixed(2)),
      total: billable(stats),
      commands: Object.fromEntries(
        Object.entries(stats)
          .filter(([cmd]) => !FREE.has(cmd.split('|')[0]))
          .sort((a, b) => b[1] - a[1]),
      ),
      name,
    };
  }

  const joins = await count(
    'join',
    async () => {},
    async (store) => {
      for (let d = 0; d < 10; d++) {
        for (const m of members) await store.join(`docs/${d}`, m);
      }
    },
    30,
  );

  const lists = await count(
    'list',
    async (store) => {
      for (let d = 0; d < 5; d++) for (const m of members) await store.join(`docs/${d}`, m);
    },
    async (store) => {
      for (let i = 0; i < 10; i++) {
        for (let d = 0; d < 5; d++) await store.list(`docs/${d}`);
      }
    },
    50,
  );

  const leaves = await count(
    'leave',
    async (store) => {
      for (let d = 0; d < 10; d++) for (const m of members) await store.join(`docs/${d}`, m);
    },
    async (store) => {
      for (let d = 0; d < 10; d++)
        for (const m of members) await store.leave(`docs/${d}`, m.userId);
    },
    30,
  );

  const refresh = await count(
    'refreshTick',
    async (store) => {
      for (let d = 0; d < 5; d++) for (const m of members) await store.join(`docs/${d}`, m);
    },
    async (store) => {
      for (let i = 0; i < 10; i++) await store.refresh();
    },
    10,
  );
  const refreshPerDoc = Number((refresh.perOp / 5).toFixed(2));
  const idleBillablePerSec = Number((refresh.perOp / (REFRESH_INTERVAL_MS / 1000)).toFixed(3));

  // list() with one expired member (prune path)
  const prune = await count(
    'listWithPrune',
    async (store) => {
      for (const m of members) await store.join('docs/prune', m);
      const old = Date.now() - 120_000;
      // Mark u_1 stale in both the 1.x layout (stamp zset) and the 2.x layout (seenAt in value).
      await admin.zadd('collab:presence:docs/prune:seen', old, 'u_1');
      const raw = await admin.hget('collab:presence:docs/prune', 'u_1');
      if (raw) {
        await admin.hset(
          'collab:presence:docs/prune',
          'u_1',
          JSON.stringify({ ...JSON.parse(raw), seenAt: old }),
        );
      }
    },
    async (store) => {
      await store.list('docs/prune');
    },
    1,
  );

  // wall-clock throughput
  const N = 300;
  const ops = {};
  {
    await admin.flushall();
    const store = makeStore();
    let d = 0;
    ops.join = Number(
      (
        await timeIt(async () => {
          for (const m of members) await store.join(`bench/${d}`, m);
          d++;
        }, N)
      ).toFixed(0),
    );
    await store.close();
  }
  {
    await admin.flushall();
    const store = makeStore();
    for (let d = 0; d < 20; d++) for (const m of members) await store.join(`bench/${d}`, m);
    ops.list = Number(
      (
        await timeIt(async (i) => {
          await store.list(`bench/${i % 20}`);
        }, N)
      ).toFixed(0),
    );
    await store.close();
  }
  {
    await admin.flushall();
    const store = makeStore();
    for (let d = 0; d < 20; d++) for (const m of members) await store.join(`bench/${d}`, m);
    ops.leave = Number(
      (
        await timeIt(async (i) => {
          await store.leave(`bench/${i % 20}`, members[i % 3].userId);
        }, N)
      ).toFixed(0),
    );
    await store.close();
  }
  {
    await admin.flushall();
    const store = makeStore();
    for (let d = 0; d < 5; d++) for (const m of members) await store.join(`bench/${d}`, m);
    ops.refreshTick = Number((await timeIt(() => store.refresh(), N)).toFixed(0));
    await store.close();
  }

  await admin.quit();
  return {
    root,
    counts: { joins, lists, leaves, refresh, prune },
    refreshPerDoc,
    idleBillablePerSec,
    ops,
  };
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function aggregate(rounds, pick) {
  const values = rounds.map(pick);
  return {
    median: Number(median(values).toFixed(2)),
    min: Number(Math.min(...values).toFixed(2)),
    max: Number(Math.max(...values).toFixed(2)),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (args.includes('--child')) {
    const result = await runChild(arg('--root'));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  const baseline = arg('--baseline');
  const branch = arg('--branch');
  if (!baseline || !branch) {
    console.error('usage: node bench/bench-presence.mjs --baseline <root> --branch <root>');
    process.exit(1);
  }
  const self = fileURLToPath(import.meta.url);
  const rounds = Number(arg('--rounds') ?? 5);
  const results = { baseline: [], branch: [] };
  const run = (root) => {
    const out = execFileSync(
      process.execPath,
      [self, '--child', '--root', root, '--redis', redisUrl],
      { encoding: 'utf8' },
    );
    return JSON.parse(out.trim().split('\n').at(-1));
  };
  run(baseline);
  run(branch);
  for (let r = 0; r < rounds; r++) {
    if (r % 2 === 0) {
      results.baseline.push(run(baseline));
      results.branch.push(run(branch));
    } else {
      results.branch.push(run(branch));
      results.baseline.push(run(baseline));
    }
  }
  const summary = { rounds, baseline: {}, branch: {} };
  for (const side of ['baseline', 'branch']) {
    const rs = results[side];
    const last = rs[rs.length - 1];
    summary[side] = {
      counts: last.counts,
      refreshPerDoc: last.refreshPerDoc,
      idleBillablePerSec: last.idleBillablePerSec,
      ops: Object.fromEntries(
        Object.keys(last.ops).map((k) => [k, aggregate(rs, (r) => r.ops[k])]),
      ),
    };
  }
  console.log(JSON.stringify(summary, null, 2));
}

await main();
