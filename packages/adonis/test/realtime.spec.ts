import { describe, expect, it, vi } from 'vitest';
import { CollaborationManager } from '../src/collaboration_manager.js';
import type { CollabHttpContext, CollabManagerLike } from '../src/http/types.js';
import {
  createRealtimeBroadcaster,
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_REALTIME_CHANNEL,
  ensureSocketChannel,
  normalizeRealtime,
  type RealtimeBroadcaster,
  type RealtimePayload,
  type SocketBaseChannel,
} from '../src/realtime.js';
import { collaborationRoutes } from '../src/routes.js';
import { InMemoryCollaborationStorage } from '../src/storage/in_memory_storage.js';

const DOC = 'researches/42/writing';
const jane = { id: 'u_1', name: 'Jane' };

describe('normalizeRealtime', () => {
  it('maps every accepted shape to the push transport or polling', () => {
    const defaults = {
      transport: null,
      channel: DEFAULT_REALTIME_CHANNEL,
      intervalMs: DEFAULT_POLL_INTERVAL_MS,
      middleware: [],
    };
    expect(normalizeRealtime(undefined)).toEqual(defaults);
    expect(normalizeRealtime(false)).toEqual(defaults);
    expect(normalizeRealtime('poll')).toEqual(defaults);
    expect(normalizeRealtime(true)).toEqual({ ...defaults, transport: 'transmit' });
    expect(normalizeRealtime('transmit')).toEqual({ ...defaults, transport: 'transmit' });
    expect(normalizeRealtime('socket')).toEqual({ ...defaults, transport: 'socket' });
    expect(normalizeRealtime({ transport: 'socket', channel: 'docs', intervalMs: 5_000 })).toEqual({
      transport: 'socket',
      channel: 'docs',
      intervalMs: 5_000,
      middleware: [],
    });
    expect(normalizeRealtime({ transport: false })).toEqual(defaults);
  });
});

describe('createRealtimeBroadcaster — transmit', () => {
  it('publishes a value-free payload on the configured channel', async () => {
    const calls: Array<{ channel: string; payload: RealtimePayload }> = [];
    const broadcaster = await createRealtimeBroadcaster(normalizeRealtime('transmit'), {
      loadTransmit: async () => ({
        broadcast(channel, payload) {
          calls.push({ channel, payload });
        },
      }),
    });
    expect(broadcaster?.transport).toBe('transmit');
    broadcaster!.publish({ docName: DOC, resource: 'comments' });
    expect(calls).toEqual([
      { channel: DEFAULT_REALTIME_CHANNEL, payload: { docName: DOC, resource: 'comments' } },
    ]);
  });

  it('warns once with the package prefix and degrades to null when unavailable', async () => {
    const warnings: string[] = [];
    const broadcaster = await createRealtimeBroadcaster(
      normalizeRealtime({ transport: 'transmit', channel: 'x' }),
      {
        logger: { warn: (message) => warnings.push(message) },
        loadTransmit: async () => {
          throw new Error('missing peer');
        },
      },
    );
    expect(broadcaster).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('[@adonis-agora/collaboration]');
    expect(warnings[0]).toContain('transmit');
  });

  it('swallows publish failures and warns only once', async () => {
    const warnings: string[] = [];
    const broadcaster = await createRealtimeBroadcaster(normalizeRealtime('transmit'), {
      logger: { warn: (message) => warnings.push(message) },
      loadTransmit: async () => ({
        broadcast() {
          throw new Error('offline');
        },
      }),
    });
    expect(() => broadcaster!.publish({ docName: DOC, resource: 'versions' })).not.toThrow();
    expect(() => broadcaster!.publish({ docName: DOC, resource: 'versions' })).not.toThrow();
    expect(warnings).toHaveLength(1);
  });
});

describe('createRealtimeBroadcaster — socket', () => {
  class FakeBaseChannel {
    static pattern = '';
    static middlewares: unknown[] = [];
  }

  it('registers the library channel class once and emits `changed` on it', async () => {
    const registered: unknown[] = [];
    const list: Array<{ pattern: string }> = [];
    const emitted: Array<{ channel: string; event: string; data: unknown }> = [];
    const router = {
      register(channel: unknown) {
        registered.push(channel);
        list.push({ pattern: (channel as { pattern: string }).pattern });
      },
      list: () => list,
    };
    const socket = {
      to(channel: string) {
        return {
          emit(event: string, data: unknown) {
            emitted.push({ channel, event, data });
          },
        };
      },
    };
    const middleware = [{ name: 'auth' }];
    const broadcaster = await createRealtimeBroadcaster(
      normalizeRealtime({ transport: 'socket', channel: 'collab-docs', middleware }),
      {
        loadSocket: async () => ({
          socket,
          router,
          BaseChannel: FakeBaseChannel as unknown as SocketBaseChannel,
        }),
      },
    );

    expect(broadcaster?.transport).toBe('socket');
    expect(registered).toHaveLength(1);
    const channelClass = registered[0] as typeof FakeBaseChannel;
    expect(Object.getPrototypeOf(channelClass)).toBe(FakeBaseChannel);
    expect(channelClass.pattern).toBe('collab-docs');
    expect(channelClass.middlewares).toBe(middleware);

    // A second registration for the same pattern is skipped.
    expect(
      ensureSocketChannel(
        router,
        FakeBaseChannel as unknown as SocketBaseChannel,
        'collab-docs',
        middleware,
      ),
    ).toBe(false);
    expect(registered).toHaveLength(1);

    broadcaster!.publish({ docName: DOC, resource: 'comments' });
    expect(emitted).toEqual([
      {
        channel: 'collab-docs',
        event: 'changed',
        data: { docName: DOC, resource: 'comments' },
      },
    ]);
  });

  it('degrades when the socket binding is missing', async () => {
    const warnings: string[] = [];
    const broadcaster = await createRealtimeBroadcaster(normalizeRealtime('socket'), {
      logger: { warn: (message) => warnings.push(message) },
      container: {
        hasBinding: () => false,
        make: async () => {
          throw new Error('unbound');
        },
      },
    });
    expect(broadcaster).toBeNull();
    expect(warnings[0]).toContain('[@adonis-agora/collaboration]');
    expect(warnings[0]).toContain('socket');
  });
});

function makeManager(overrides: Partial<CollabManagerLike> = {}) {
  const calls: string[] = [];
  const manager: CollabManagerLike & { calls: string[] } = {
    calls,
    async authorize() {
      return { canRead: true, canWrite: true, canComment: true };
    },
    async getDocumentState() {
      return new Uint8Array([1]);
    },
    async createVersion() {
      calls.push('version');
      return { id: 'v1', seq: 1 };
    },
    async listVersions() {
      return [];
    },
    async renameVersion({ versionId, label }) {
      calls.push(`rename-version:${versionId}:${label}`);
      return { id: versionId, seq: 1, label };
    },
    async countVersions() {
      return 0;
    },
    async restoreVersion() {
      calls.push('restore');
    },
    comments: {
      async list() {
        return [];
      },
      async count() {
        return 0;
      },
      async get() {
        return { id: 'c1', userId: jane.id };
      },
      async create(_docName, comment) {
        calls.push('create-comment');
        return { id: 'c2', ...comment };
      },
      async resolve() {
        calls.push('resolve-comment');
        return { id: 'c1' };
      },
      async remove() {
        calls.push('remove-comment');
        return true;
      },
    },
    ...overrides,
  };
  return manager;
}

interface RecordedRoute {
  handler: (ctx: CollabHttpContext) => Promise<unknown>;
}

function makeRouter() {
  const routes = new Map<string, RecordedRoute>();
  const router = {
    group(callback: () => void) {
      callback();
      return {
        prefix() {
          return this;
        },
        middleware() {
          return this;
        },
      };
    },
    get(pattern: string, handler: RecordedRoute['handler']) {
      routes.set(`GET ${pattern}`, { handler });
    },
    post(pattern: string, handler: RecordedRoute['handler']) {
      routes.set(`POST ${pattern}`, { handler });
    },
    patch(pattern: string, handler: RecordedRoute['handler']) {
      routes.set(`PATCH ${pattern}`, { handler });
    },
    delete(pattern: string, handler: RecordedRoute['handler']) {
      routes.set(`DELETE ${pattern}`, { handler });
    },
  };
  return {
    router,
    async call(method: string, pattern: string, ctx: CollabHttpContext) {
      return routes.get(`${method} ${pattern}`)!.handler(ctx);
    },
  };
}

function makeCtx(input: {
  qs?: Record<string, unknown>;
  params?: Record<string, unknown>;
  body?: unknown;
  user?: unknown;
}) {
  const responses: Array<{ status?: number; payload?: unknown }> = [];
  const ctx = {
    __responses: responses,
    params: input.params ?? {},
    request: {
      qs: () => input.qs ?? {},
      body: <T>() => (input.body ?? {}) as T,
      raw: () => undefined,
      header: () => undefined,
    },
    response: {
      status(code: number) {
        return {
          json(payload: unknown) {
            responses.push({ status: code, payload });
            return payload;
          },
        };
      },
      json(payload: unknown) {
        responses.push({ payload });
        return payload;
      },
      send(payload: unknown) {
        return payload;
      },
      noContent() {
        responses.push({ status: 204 });
        return undefined;
      },
      header() {
        return undefined;
      },
    },
  };
  return ctx as unknown as CollabHttpContext;
}

describe('routes emit side-channel events only after successful mutations', () => {
  it('emits comments for create/resolve/delete and versions for create/restore', async () => {
    const events: RealtimePayload[] = [];
    const manager = makeManager();
    const { router, call } = makeRouter();
    collaborationRoutes(router, {
      manager,
      resolveUser: () => jane,
      authorize: async () => ({ canRead: true, canWrite: true, canComment: true }),
      notify: (payload) => {
        events.push(payload);
      },
    });

    await call(
      'POST',
      '/comments',
      makeCtx({
        body: { docName: DOC, space: 'text', anchor: {}, body: 'hi' },
        user: jane,
      }),
    );
    await call(
      'PATCH',
      '/comments/:id',
      makeCtx({
        qs: { doc: DOC },
        params: { id: 'c1' },
        body: { resolved: true },
        user: jane,
      }),
    );
    await call(
      'DELETE',
      '/comments/:id',
      makeCtx({
        qs: { doc: DOC },
        params: { id: 'c1' },
        user: jane,
      }),
    );
    await call('POST', '/versions', makeCtx({ body: { docName: DOC, label: 'v' }, user: jane }));
    await call(
      'PATCH',
      '/versions/:id',
      makeCtx({
        qs: { doc: DOC },
        params: { id: 'v1' },
        body: { label: 'renomeada' },
        user: jane,
      }),
    );
    await call(
      'POST',
      '/versions/restore',
      makeCtx({
        body: { docName: DOC, versionId: 'v1' },
        user: jane,
      }),
    );

    expect(events).toEqual([
      { docName: DOC, resource: 'comments' },
      { docName: DOC, resource: 'comments' },
      { docName: DOC, resource: 'comments' },
      { docName: DOC, resource: 'versions' },
      { docName: DOC, resource: 'versions' },
      { docName: DOC, resource: 'versions' },
    ]);
  });

  it('does not notify when the mutation fails, and a throwing notifier never fails a write', async () => {
    const events: RealtimePayload[] = [];
    const failing = makeManager({
      comments: {
        async list() {
          return [];
        },
        async count() {
          return 0;
        },
        async get() {
          return { id: 'c1', userId: jane.id };
        },
        async create() {
          throw new Error('storage down');
        },
        async resolve() {
          return null;
        },
        async remove() {
          return true;
        },
      },
    });
    const { router, call } = makeRouter();
    collaborationRoutes(router, {
      manager: failing,
      resolveUser: () => jane,
      authorize: async () => ({ canRead: true, canWrite: true, canComment: true }),
      notify: (payload) => {
        events.push(payload);
      },
    });

    await expect(
      call(
        'POST',
        '/comments',
        makeCtx({
          body: { docName: DOC, space: 'text', anchor: {}, body: 'hi' },
          user: jane,
        }),
      ),
    ).rejects.toThrow(/storage down/);
    expect(events).toEqual([]);

    const ok = makeManager();
    const second = makeRouter();
    collaborationRoutes(second.router, {
      manager: ok,
      resolveUser: () => jane,
      authorize: async () => ({ canRead: true, canWrite: true, canComment: true }),
      notify: () => {
        throw new Error('push down');
      },
    });
    const result = await second.call(
      'POST',
      '/versions',
      makeCtx({
        body: { docName: DOC },
        user: jane,
      }),
    );
    expect(result).toEqual({ id: 'v1', seq: 1 });
  });

  it('falls back to manager.notify when no notifier option is given', async () => {
    const notify = vi.fn(() => true);
    const manager = makeManager({ notify });
    const { router, call } = makeRouter();
    collaborationRoutes(router, {
      manager,
      resolveUser: () => jane,
      authorize: async () => ({ canRead: true, canWrite: true, canComment: true }),
    });
    await call('POST', '/versions', makeCtx({ body: { docName: DOC }, user: jane }));
    expect(notify).toHaveBeenCalledWith({ docName: DOC, resource: 'versions' });
  });
});

describe('manager.notify', () => {
  it('forwards to the installed broadcaster and is a no-op without one', () => {
    const store = new InMemoryCollaborationStorage();
    const manager = new CollaborationManager({ engine: 'yjs', storage: store });
    expect(manager.notify({ docName: DOC, resource: 'presence' })).toBe(false);

    const published: RealtimePayload[] = [];
    const broadcaster: RealtimeBroadcaster = {
      transport: 'transmit',
      channel: 'collaboration',
      publish: (payload) => published.push(payload),
    };
    manager.setRealtimeBroadcaster(broadcaster);
    expect(manager.notify({ docName: DOC, resource: 'presence' })).toBe(true);
    expect(published).toEqual([{ docName: DOC, resource: 'presence' }]);
  });
});
