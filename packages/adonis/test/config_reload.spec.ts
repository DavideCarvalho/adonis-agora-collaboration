import { configProvider } from '@adonisjs/core';
import { describe, expect, it, vi } from 'vitest';
import CollaborationServiceProvider from '../providers/collaboration_provider.js';
import { CollaborationManager } from '../src/collaboration_manager.js';
import { type CollaborationAppConfig, defineConfig } from '../src/define_config.js';
import { defineDocument } from '../src/documents.js';
import { type PresenceMember, type PresenceStore } from '../src/services/presence_service.js';
import { InMemoryCollaborationStorage } from '../src/storage/in_memory_storage.js';
import type { CollaborationConfig, CollaborationStorage } from '../src/types.js';
import { TEST_TOKEN_SECRET } from './helpers/token.js';

const allow = async () => ({ canRead: true, canWrite: true, canComment: true }) as const;
const deny = async () => ({ canRead: false, canWrite: false, canComment: false }) as const;

interface FakeApp {
  config: { get(key: string, fallback?: unknown): unknown };
  container: {
    singleton(token: unknown, resolver: () => unknown): void;
    make(token: unknown): Promise<unknown>;
  };
  getEnvironment(): string;
  inProduction: boolean;
  booted(callback: () => unknown): void;
  makePath(...parts: string[]): string;
  router?: {
    routes: Array<{ method: string; pattern: string }>;
  };
}

function makeApp(raw: unknown): FakeApp {
  const factories = new Map<unknown, () => unknown>();
  const cache = new Map<unknown, unknown>();
  const routes: Array<{ method: string; pattern: string }> = [];
  const record =
    (method: string) =>
    (pattern: string, _handler: unknown): void => {
      routes.push({ method, pattern });
    };
  let groupStart = 0;
  const group = {
    prefix(prefix: string) {
      for (let index = groupStart; index < routes.length; index++) {
        routes[index]!.pattern = `${prefix}${routes[index]!.pattern}`;
      }
      return group;
    },
    middleware() {
      return group;
    },
  };
  const router = {
    routes,
    group(callback: () => void) {
      groupStart = routes.length;
      callback();
      return group;
    },
    get: record('GET'),
    post: record('POST'),
    patch: record('PATCH'),
    delete: record('DELETE'),
  };
  const app: FakeApp = {
    config: {
      get(key: string, fallback?: unknown) {
        if (key === 'collaboration') return raw;
        return fallback;
      },
    },
    container: {
      singleton(token, resolver) {
        factories.set(token, resolver);
      },
      async make(token) {
        if (token === 'router') return router;
        if (token === 'logger') throw new Error('no logger bound');
        if (!cache.has(token)) {
          const factory = factories.get(token);
          if (!factory) throw new Error(`unbound: ${String(token)}`);
          cache.set(token, await factory());
        }
        return cache.get(token);
      },
    },
    getEnvironment: () => 'console',
    inProduction: false,
    booted: () => undefined,
    makePath: (...parts) => parts.join('/'),
    router,
  };
  return app;
}

async function bootManager(raw: unknown): Promise<{
  manager: CollaborationManager;
  provider: CollaborationServiceProvider;
  app: FakeApp;
}> {
  const app = makeApp(raw);
  const provider = new CollaborationServiceProvider(app as never);
  provider.register();
  const manager = (await app.container.make(CollaborationManager)) as CollaborationManager;
  return { manager, provider, app };
}

function baseConfig(
  storage: CollaborationStorage,
  overrides: Partial<CollaborationAppConfig> = {},
): CollaborationAppConfig {
  return defineConfig({
    engine: 'yjs',
    path: '/collab',
    debounce: 2000,
    tokenSecret: TEST_TOKEN_SECRET,
    authorize: allow,
    storage,
    ...overrides,
  });
}

describe('configProvider + live reload', () => {
  it('boots from a config/collaboration.ts configProvider (manager and REST routes)', async () => {
    const storage = new InMemoryCollaborationStorage();
    const current = defineConfig({
      engine: 'yjs',
      path: '/collab',
      storage,
      authorize: allow,
      routes: { enabled: true, prefix: '/custom-collab' },
    });
    let resolutions = 0;
    const app = makeApp(
      configProvider.create(async () => {
        resolutions += 1;
        return current;
      }),
    );
    const provider = new CollaborationServiceProvider(app as never);
    provider.register();
    await provider.boot();
    expect(resolutions).toBe(1);
    // Boot mounted the routes from the RESOLVED provider config (not the raw provider object).
    expect(app.router!.routes.some((route) => route.pattern.startsWith('/custom-collab/'))).toBe(
      true,
    );
    expect(app.router!.routes.length).toBe(10);

    const manager = (await app.container.make(CollaborationManager)) as CollaborationManager;
    expect(manager.engine).toBe('yjs');
    expect((manager as unknown as { config: CollaborationConfig }).config.storage).toBe(storage);
    await expect(manager.authorize({ userId: 'u1' }, 'docs/1')).resolves.toMatchObject({
      canRead: true,
    });
    await provider.shutdown();
  });

  it('reload() re-resolves the source and applies new values on the same manager instance', async () => {
    const storage = new InMemoryCollaborationStorage();
    let resolutions = 0;
    let current = baseConfig(storage, {
      tokenSecret: 'secret-one-32-chars-minimum-ok!!',
      authorize: allow,
      documents: {
        'researches/:id/writing': defineDocument({ engine: 'yjs', authorize: allow }),
      },
    });
    const { manager } = await bootManager(
      configProvider.create(async () => {
        resolutions += 1;
        return current;
      }),
    );

    expect(resolutions).toBe(1);
    // Materialize the default driver so we can prove it is kept on hook-only reloads.
    await manager.getDocumentState({ docName: 'docs/start' });
    const driver = (manager as unknown as { drivers: Map<string, unknown> }).drivers.get('yjs');
    expect(driver).toBeDefined();

    current = baseConfig(storage, {
      tokenSecret: 'secret-two-32-chars-minimum-ok!!',
      authorize: deny,
      documents: {
        'researches/:id/writing': defineDocument({ engine: 'automerge', authorize: deny }),
      },
    });

    const applied = await manager.reload();
    expect(resolutions).toBe(2);
    expect(applied.tokenSecret).toBe('secret-two-32-chars-minimum-ok!!');
    // Same singleton instance; hooks read the new config without rebuilding the driver.
    expect((manager as unknown as { drivers: Map<string, unknown> }).drivers.get('yjs')).toBe(
      driver,
    );
    await expect(manager.authorize({ userId: 'u1' }, 'docs/1')).resolves.toMatchObject({
      canRead: false,
    });
    await expect(manager.engineFor({ docName: 'researches/42/writing' })).resolves.toBe(
      'automerge',
    );
    await expect(manager.tokenSecret()).resolves.toBe('secret-two-32-chars-minimum-ok!!');
  });

  it('keeps the previous config when resolution or validation fails', async () => {
    const storage = new InMemoryCollaborationStorage();
    let current: CollaborationAppConfig = baseConfig(storage, {
      authorize: allow,
    });
    let failResolver = false;
    const { manager } = await bootManager(
      configProvider.create(async () => {
        if (failResolver) throw new Error('config server unavailable');
        return current;
      }),
    );

    const driver = (manager as unknown as { drivers: Map<string, unknown> }).drivers.get('yjs');

    // Invalid runtime shape (JSON from a config server can be wrong even though TS is happy).
    current = { engine: 'bogus', storage } as unknown as CollaborationAppConfig;
    await expect(manager.reload()).rejects.toThrow(/invalid engine/);
    expect(manager.engine).toBe('yjs');
    expect((manager as unknown as { drivers: Map<string, unknown> }).drivers.get('yjs')).toBe(
      driver,
    );

    // Negative debounce fails validation.
    current = { ...baseConfig(storage), debounce: -1 };
    await expect(manager.reload()).rejects.toThrow(/debounce/);
    expect((manager as unknown as { config: CollaborationConfig }).config.debounce).toBe(2000);

    // A resolver failure (config server down) preserves the applied config.
    failResolver = true;
    await expect(manager.reload()).rejects.toThrow(/config server unavailable/);
    expect(manager.engine).toBe('yjs');
    await expect(manager.authorize({ userId: 'u1' }, 'docs/1')).resolves.toMatchObject({
      canRead: true,
    });
  });

  it('rebuilds storage, comments and drivers on a storage change, closing the old driver', async () => {
    const storageA = new InMemoryCollaborationStorage();
    const storageB = new InMemoryCollaborationStorage();
    await storageB.saveDocument('docs/b', new Uint8Array([7, 8, 9]));
    let current = baseConfig(storageA);
    const { manager } = await bootManager(configProvider.create(async () => current));

    await manager.getDocumentState({ docName: 'docs/a' });
    const oldDriver = (
      manager as unknown as { drivers: Map<string, { close(): Promise<void> }> }
    ).drivers.get('yjs')!;
    const closeSpy = vi.spyOn(oldDriver, 'close');

    current = baseConfig(storageB);
    await manager.reload();

    expect(closeSpy).toHaveBeenCalledTimes(1);
    const newDriver = (
      manager as unknown as { drivers: Map<string, { close(): Promise<void> }> }
    ).drivers.get('yjs')!;
    expect(newDriver).not.toBe(oldDriver);
    await expect(manager.getDocumentState({ docName: 'docs/b' })).resolves.toEqual(
      new Uint8Array([7, 8, 9]),
    );

    // Comments follow the new storage too.
    await manager.comments.create('docs/b', {
      space: 'text',
      anchor: { kind: 'text-range', start: 0, end: 1, selectedText: 'a' },
      body: 'after reload',
      userId: 'u1',
    });
    await expect(storageB.listComments('docs/b')).resolves.toHaveLength(1);
    await expect(storageA.listComments('docs/b')).resolves.toHaveLength(0);
  });

  it('rebuilds self-hosted drivers on debounce/reauthorize changes and keeps them otherwise', async () => {
    const storage = new InMemoryCollaborationStorage();
    let current = baseConfig(storage, { debounce: 2000, reauthorizeEveryMs: 30_000 });
    const { manager } = await bootManager(configProvider.create(async () => current));
    await manager.getDocumentState({ docName: 'docs/a' });
    const first = (
      manager as unknown as { drivers: Map<string, { close(): Promise<void> }> }
    ).drivers.get('yjs')!;
    const firstClose = vi.spyOn(first, 'close');

    current = baseConfig(storage, { debounce: 500, reauthorizeEveryMs: 30_000 });
    await manager.reload();
    expect(firstClose).toHaveBeenCalledTimes(1);
    const second = (
      manager as unknown as { drivers: Map<string, { close(): Promise<void> }> }
    ).drivers.get('yjs')!;
    expect(second).not.toBe(first);

    const secondClose = vi.spyOn(second, 'close');
    current = baseConfig(storage, { debounce: 500, reauthorizeEveryMs: 60_000 });
    await manager.reload();
    expect(secondClose).toHaveBeenCalledTimes(1);
    const third = (
      manager as unknown as { drivers: Map<string, { close(): Promise<void> }> }
    ).drivers.get('yjs')!;
    expect(third).not.toBe(second);

    const thirdClose = vi.spyOn(third, 'close');
    current = baseConfig(storage, {
      debounce: 500,
      reauthorizeEveryMs: 60_000,
      authorize: deny,
    });
    await manager.reload();
    expect(thirdClose).not.toHaveBeenCalled();
    expect(
      (manager as unknown as { drivers: Map<string, { close(): Promise<void> }> }).drivers.get(
        'yjs',
      ),
    ).toBe(third);
  });

  it('refuses boot-only path and routes changes with a restart error, keeping the previous config', async () => {
    const storage = new InMemoryCollaborationStorage();
    let current = baseConfig(storage, {
      path: '/collab',
      routes: { enabled: true, prefix: '/c1', middleware: [] },
    });
    const { manager } = await bootManager(configProvider.create(async () => current));

    current = baseConfig(storage, {
      path: '/other',
      routes: { enabled: true, prefix: '/c1', middleware: [] },
    });
    await expect(manager.reload()).rejects.toThrow(/cannot change path .* without a restart/);
    expect((manager as unknown as { config: CollaborationConfig }).config.path).toBe('/collab');

    current = baseConfig(storage, {
      path: '/collab',
      routes: { enabled: true, prefix: '/c2', middleware: [] },
    });
    await expect(manager.reload()).rejects.toThrow(/cannot change routes .* without a restart/);
    expect(manager.engine).toBe('yjs');
    await expect(manager.authorize({ userId: 'u1' }, 'docs/1')).resolves.toMatchObject({
      canRead: true,
    });
  });

  it('keeps plain config objects working and accepts a direct reload(config)', async () => {
    const storageA = new InMemoryCollaborationStorage();
    const storageB = new InMemoryCollaborationStorage();
    const plain = baseConfig(storageA, { path: '/collab' });
    const { manager } = await bootManager(plain);

    expect(manager.engine).toBe('yjs');
    await expect(manager.authorize({ userId: 'u1' }, 'docs/1')).resolves.toMatchObject({
      canRead: true,
    });

    const applied = await manager.reload(
      baseConfig(storageB, { path: '/collab', authorize: deny }),
    );
    expect(applied.storage).toBe(storageB);
    await expect(manager.authorize({ userId: 'u1' }, 'docs/1')).resolves.toMatchObject({
      canRead: false,
    });
    expect((manager as unknown as { config: CollaborationConfig }).config.storage).toBe(storageB);

    // Plain config source re-resolves on no-arg reload (back to the exported config).
    await expect(manager.reload()).resolves.toMatchObject({ storage: storageA });
    expect((manager as unknown as { config: CollaborationConfig }).config.storage).toBe(storageA);
    // Direct invalid config keeps previous one.
    await expect(
      manager.reload({ ...baseConfig(storageB), engine: 'nope' as never }),
    ).rejects.toThrow(/invalid engine/);
    expect((manager as unknown as { config: CollaborationConfig }).config.storage).toBe(storageA);
  });

  it('a direct reload without a config or with a configProvider on a hand-built manager gives a clear error', async () => {
    const manager = new CollaborationManager({
      engine: 'yjs',
      tokenSecret: TEST_TOKEN_SECRET,
      authorize: allow,
      storage: new InMemoryCollaborationStorage(),
    });
    await expect(manager.reload()).rejects.toThrow(/reload\(\) without a config needs/);
    await expect(
      manager.reload(
        configProvider.create(async () =>
          defineConfig({ engine: 'yjs', authorize: allow }),
        ) as never,
      ),
    ).rejects.toThrow(/needs the CollaborationProvider to resolve it/);
  });

  it('swaps the presence store on reload, closing the old one and keeping it when unchanged', async () => {
    const storage = new InMemoryCollaborationStorage();
    class FakePresenceStore implements PresenceStore {
      members = new Map<string, PresenceMember>();
      closed = false;
      constructor(readonly label: string) {}
      async join(docName: string, member: PresenceMember) {
        this.members.set(`${docName}:${member.userId}`, member);
      }
      async leave(docName: string, userId: string) {
        this.members.delete(`${docName}:${userId}`);
      }
      async list(docName: string) {
        return [...this.members.entries()]
          .filter(([key]) => key.startsWith(`${docName}:`))
          .map(([, member]) => member);
      }
      async close() {
        this.closed = true;
      }
    }

    const storeA = new FakePresenceStore('a');
    const storeB = new FakePresenceStore('b');
    let presenceStore: PresenceStore | undefined = storeA;
    let config: CollaborationConfig = {
      engine: 'yjs',
      path: '/collab',
      debounce: 2000,
      tokenSecret: TEST_TOKEN_SECRET,
      authorize: allow,
      storage,
      redis: { url: 'redis://one' },
    };
    const manager = new CollaborationManager(config, storeA, {
      resolve: async () => ({
        appConfig: baseConfig(storage),
        managerConfig: config,
        presenceStore,
      }),
    });

    await storeB.join('docs/1', { userId: 'u1', name: 'B' });
    presenceStore = storeB;
    config = { ...config, redis: { url: 'redis://two' } };
    await manager.reload();
    expect(storeA.closed).toBe(true);
    expect(storeB.closed).toBe(false);
    await expect(manager.listPresence({ docName: 'docs/1' })).resolves.toEqual([
      { userId: 'u1', name: 'B' },
    ]);

    // Unchanged presence store reference is kept (not closed and replaced).
    await manager.reload();
    expect(storeB.closed).toBe(false);
    await expect(manager.listPresence({ docName: 'docs/1' })).resolves.toHaveLength(1);

    // Removing redis clears presence and closes the previous store.
    presenceStore = undefined;
    config = { ...config, redis: undefined };
    const applied = await manager.reload();
    expect(storeB.closed).toBe(true);
    expect(manager.presence).toBeUndefined();
    expect(applied.engine).toBe('yjs');
  });
});
