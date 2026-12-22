import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisPresenceStore } from '../../src/services/presence_service.js';

/**
 * The Redis presence roster against a real Redis.
 *
 * Every instance writes its members into one hash per document. A member must
 * drop out of the roster once nobody has confirmed it for the TTL — even on a
 * document other instances keep busy — and must stay in it, however long,
 * while the instance holding it is alive.
 */

const url = process.env.COLLAB_TEST_REDIS_URL;
if (!url) throw new Error('COLLAB_TEST_REDIS_URL is not set — run through test:integration');

const DOC = 'researches/42/writing';
const HASH = `collab:presence:${DOC}`;

let admin: Redis;
const stores: RedisPresenceStore[] = [];
const instance = () => {
  const store = new RedisPresenceStore(new Redis(url));
  stores.push(store);
  return store;
};

beforeEach(async () => {
  admin = new Redis(url);
  await admin.flushall();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.allSettled(stores.splice(0).map((store) => store.close()));
  await admin.quit();
});

const ids = async (store: RedisPresenceStore) =>
  (await store.list(DOC)).map((member) => member.userId).sort();

describe('RedisPresenceStore', () => {
  it('joins, lists and leaves', async () => {
    const store = instance();
    await store.join(DOC, { userId: 'u_1', name: 'Ana' });
    await store.join(DOC, { userId: 'u_2' });

    expect(await store.list(DOC)).toEqual(
      expect.arrayContaining([{ userId: 'u_1', name: 'Ana' }, { userId: 'u_2' }]),
    );
    await store.leave(DOC, 'u_1');
    expect(await ids(store)).toEqual(['u_2']);
  });

  it('drops the members of a dead instance while a live one keeps the document busy', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const dead = instance();
    const live = instance();

    await dead.join(DOC, { userId: 'u_dead' });
    // The process dies: no disconnects run, nothing re-stamps its members.
    await dead.close();

    // The live instance keeps joining people for three minutes.
    for (let minute = 0; minute < 3; minute++) {
      await live.join(DOC, { userId: `u_live_${minute}` });
      await vi.advanceTimersByTimeAsync(60_000);
    }

    expect(await ids(live)).toEqual(['u_live_0', 'u_live_1', 'u_live_2']);
    // Pruned, not merely hidden.
    expect(await admin.hexists(HASH, 'u_dead')).toBe(0);
  });

  it('keeps a connected member listed past the TTL', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const store = instance();
    await store.join(DOC, { userId: 'u_1' });

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(await ids(store)).toEqual(['u_1']);
  });

  it('puts a connected member back when its entry expired or another instance removed it', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const store = instance();
    const other = instance();
    await store.join(DOC, { userId: 'u_1', name: 'Ana' });

    // The key ran out (or another instance's last tab of u_1 just closed).
    await other.leave(DOC, 'u_1');
    await admin.del(HASH);
    expect(await ids(store)).toEqual([]);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(await store.list(DOC)).toEqual([{ userId: 'u_1', name: 'Ana' }]);
    expect(await admin.ttl(HASH)).toBeGreaterThan(0);
  });

  it('stops re-stamping a member once it leaves', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const store = instance();
    await store.join(DOC, { userId: 'u_1' });
    await store.leave(DOC, 'u_1');

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await ids(store)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lists legacy entries written without seenAt', async () => {
    const store = instance();
    await admin.hset(HASH, 'u_plain', JSON.stringify({ userId: 'u_plain' }));
    await admin.expire(HASH, 60);

    expect(await ids(store)).toEqual(['u_plain']);
  });

  it('stores the member JSON with seenAt in a single hash', async () => {
    const store = instance();
    await store.join(DOC, { userId: 'u_1', name: 'Ana' });

    const stored = await admin.hgetall(HASH);
    expect(Object.keys(stored)).toEqual(['u_1']);
    const parsed = JSON.parse(stored.u_1!) as Record<string, unknown>;
    expect(parsed).toEqual({ userId: 'u_1', name: 'Ana', seenAt: expect.any(Number) });
    expect(Date.now() - (parsed.seenAt as number)).toBeLessThan(5_000);
    expect(await admin.exists(`${HASH}:seen`)).toBe(0);
  });

  it('re-stamps every open document in one round trip per tick', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const redis = new Redis(url);
    const store = new RedisPresenceStore(redis);
    stores.push(store);
    const docs = ['researches/1/writing', 'researches/2/writing', 'researches/3/writing'];
    for (const [i, doc] of docs.entries()) await store.join(doc, { userId: `u_${i}` });

    const pipeline = vi.spyOn(redis, 'pipeline');
    const multi = vi.spyOn(redis, 'multi');
    await vi.advanceTimersByTimeAsync(5 * 60_000);

    // 15 ticks, one pipeline each, no per-document transactions of their own.
    expect(pipeline).toHaveBeenCalledTimes(15);
    expect(multi).not.toHaveBeenCalled();
    for (const [i, doc] of docs.entries()) {
      expect((await store.list(doc)).map((member) => member.userId)).toEqual([`u_${i}`]);
      expect(await admin.ttl(`collab:presence:${doc}`)).toBeGreaterThan(60);
      expect(await admin.exists(`collab:presence:${doc}:seen`)).toBe(0);
    }
  });

  it('never uses MULTI/EXEC and pipelines join writes', async () => {
    const redis = new Redis(url);
    const store = new RedisPresenceStore(redis);
    stores.push(store);
    const pipeline = vi.spyOn(redis, 'pipeline');
    const multi = vi.spyOn(redis, 'multi');

    await store.join(DOC, { userId: 'u_1', name: 'Ana' });
    await store.list(DOC);
    await store.leave(DOC, 'u_1');

    expect(pipeline).toHaveBeenCalledTimes(1);
    expect(multi).not.toHaveBeenCalled();
  });

  it('stamps each member with one HSET and one EXPIRE', async () => {
    const redis = new Redis(url);
    const store = new RedisPresenceStore(redis);
    stores.push(store);
    const pipeline = redis.pipeline.bind(redis);
    const commands: string[] = [];
    vi.spyOn(redis, 'pipeline').mockImplementation(() => {
      const chain = pipeline();
      for (const name of ['hset', 'zadd', 'expire', 'exec']) {
        const original = (chain as unknown as Record<string, (...args: unknown[]) => unknown>)[
          name
        ].bind(chain);
        (chain as unknown as Record<string, (...args: unknown[]) => unknown>)[name] = (
          ...args: unknown[]
        ) => {
          commands.push(name);
          return original(...args);
        };
      }
      return chain;
    });

    await store.join(DOC, { userId: 'u_1', name: 'Ana' });
    expect(commands).toEqual(['hset', 'expire', 'exec']);
    commands.length = 0;
    await store.join(DOC, { userId: 'u_2' });
    expect(commands).toEqual(['hset', 'expire', 'exec']);
    expect(await ids(store)).toEqual(['u_1', 'u_2']);
  });

  it('still re-stamps the other documents when one document fails', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const store = instance();
    await store.join('researches/broken/writing', { userId: 'u_b' });
    await store.join(DOC, { userId: 'u_1' });

    // Break one document: its hash key now holds the wrong type, so its HSET fails.
    await admin.del('collab:presence:researches/broken/writing');
    await admin.set('collab:presence:researches/broken/writing', 'oops');

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(await ids(store)).toEqual(['u_1']);
    const raw = await admin.hget(HASH, 'u_1');
    expect(JSON.parse(raw!).seenAt).toBe(Date.now());
    expect(await admin.get('collab:presence:researches/broken/writing')).toBe('oops');
  });
});
