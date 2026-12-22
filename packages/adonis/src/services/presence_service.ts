import type { ChainableCommander, Redis } from 'ioredis';

/**
 * Presence store contract — makes the service testable without a live
 * Redis (tests use an in-memory fake).
 */
export interface PresenceStore {
  join(docName: string, member: PresenceMember): Promise<void>;
  leave(docName: string, userId: string): Promise<void>;
  list(docName: string): Promise<PresenceMember[]>;
  close(): Promise<void>;
}

export interface PresenceMember {
  userId: string;
  name?: string | null;
  avatarUrl?: string | null;
}

/** A member is listed while it has been confirmed within this window. */
const TTL_SECONDS = 60;
/** How often a live instance re-stamps the members it holds. */
const REFRESH_INTERVAL_MS = (TTL_SECONDS * 1000) / 3;
/**
 * TTL of the whole presence hash. Longer than the member window so the key
 * outlives the last confirmed member and `list()` can prune it, instead of the
 * key silently vanishing while other members are still valid.
 */
const KEY_TTL_SECONDS = TTL_SECONDS * 3;

/** A member as stored in the hash: the public member plus its last confirmation time. */
type StoredPresenceMember = PresenceMember & { seenAt?: number };

/**
 * Redis-backed presence store. One hash per document: each field is a member
 * JSON value carrying `seenAt`, the epoch-ms when its instance last confirmed
 * it. `list()` hides (and prunes) members whose `seenAt` is older than the
 * TTL, so the users of an instance that died without running its disconnects
 * drop out even while others keep the document busy. Every live instance
 * re-stamps the members it holds on an interval, which keeps them listed for
 * as long as they stay connected. Legacy entries without `seenAt` are listed
 * and governed by the TTL of the whole key alone.
 */
export class RedisPresenceStore implements PresenceStore {
  /** Members joined through this instance, by document and user. */
  private readonly local = new Map<string, Map<string, PresenceMember>>();
  private refreshTimer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly redis: Redis) {}

  private key(docName: string): string {
    return `collab:presence:${docName}`;
  }

  async join(docName: string, member: PresenceMember): Promise<void> {
    let members = this.local.get(docName);
    if (!members) {
      members = new Map();
      this.local.set(docName, members);
    }
    members.set(member.userId, member);
    this.startRefreshing();
    await this.stamp(docName, [member]);
  }

  async leave(docName: string, userId: string): Promise<void> {
    const members = this.local.get(docName);
    members?.delete(userId);
    if (members?.size === 0) this.local.delete(docName);
    if (this.local.size === 0) this.stopRefreshing();
    await this.redis.hdel(this.key(docName), userId);
  }

  async list(docName: string): Promise<PresenceMember[]> {
    const key = this.key(docName);
    const entries = (await this.redis.hgetall(key)) as Record<string, string>;

    const cutoff = Date.now() - TTL_SECONDS * 1000;
    const members: PresenceMember[] = [];
    const expired: string[] = [];
    for (const [userId, value] of Object.entries(entries)) {
      let parsed: StoredPresenceMember;
      try {
        parsed = JSON.parse(value) as StoredPresenceMember;
      } catch {
        // Entrada corrompida/parcial — ignora.
        continue;
      }
      if (typeof parsed.seenAt === 'number' && parsed.seenAt < cutoff) {
        expired.push(userId);
        continue;
      }
      delete parsed.seenAt;
      members.push(parsed);
    }
    if (expired.length > 0) {
      await this.redis.hdel(key, ...expired);
    }
    return members;
  }

  async close(): Promise<void> {
    this.stopRefreshing();
    await this.redis.quit();
  }

  /** Writes `members` with a fresh stamp and extends the key's TTL. */
  private async stamp(docName: string, members: PresenceMember[]): Promise<void> {
    const pipeline = this.redis.pipeline();
    this.queueStamp(pipeline, docName, members);
    await pipeline.exec();
  }

  /**
   * Queues the commands of one stamp (see `stamp`) onto `commands`: one
   * multi-field HSET (each value carries `seenAt`) and one EXPIRE. No separate
   * stamp set and no MULTI/EXEC — the hash is the single source of truth and
   * every write is atomic on its own.
   */
  private queueStamp(
    commands: ChainableCommander,
    docName: string,
    members: PresenceMember[],
  ): ChainableCommander {
    const key = this.key(docName);
    const now = Date.now();
    if (members.length > 0) {
      const fields: string[] = [];
      for (const member of members) {
        fields.push(member.userId, JSON.stringify({ ...member, seenAt: now }));
      }
      commands.hset(key, ...fields);
    }
    return commands.expire(key, KEY_TTL_SECONDS);
  }

  private startRefreshing(): void {
    if (this.refreshTimer) return;
    this.refreshTimer = setInterval(() => void this.refresh(), REFRESH_INTERVAL_MS);
    this.refreshTimer.unref?.();
  }

  private stopRefreshing(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = undefined;
  }

  /**
   * Re-stamps every member this instance holds, so they outlive the TTL while connected.
   *
   * Every document is two commands (HSET, EXPIRE) and all documents travel in a single
   * pipeline — one write and one round trip per tick. A failed document does not stop the
   * others; its refresh is retried on the next tick.
   */
  private async refresh(): Promise<void> {
    if (this.local.size === 0) return;
    const pipeline = this.redis.pipeline();
    for (const [docName, members] of this.local) {
      this.queueStamp(pipeline, docName, [...members.values()]);
    }
    await pipeline.exec().catch(() => {
      // A failed refresh is retried on the next tick; expiry only needs one to land.
    });
  }
}

/**
 * Server-side presence (cross-instance). Join/leave is fed by the WS
 * drivers on connect/disconnect; the client still gets richer presence via
 * Yjs awareness (peer-to-peer within a room). This service answers the
 * aggregate question ("who is online in doc X across all instances").
 */
export class PresenceService {
  constructor(private readonly store: PresenceStore) {}

  async join(docName: string, member: PresenceMember): Promise<void> {
    await this.store.join(docName, member);
  }

  async leave(docName: string, userId: string): Promise<void> {
    await this.store.leave(docName, userId);
  }

  async list(docName: string): Promise<PresenceMember[]> {
    return this.store.list(docName);
  }

  async close(): Promise<void> {
    await this.store.close();
  }
}
