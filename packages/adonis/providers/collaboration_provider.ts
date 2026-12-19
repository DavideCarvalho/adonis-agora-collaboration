import { configProvider } from '@adonisjs/core';
import type { ApplicationService } from '@adonisjs/core/types';
import { Redis } from 'ioredis';
import {
  CollaborationManager,
  type CollaborationManagerConfigHooks,
  type CollaborationResolvedConfig,
} from '../src/collaboration_manager.js';
import {
  type CollaborationAppConfig,
  type CollaborationAppConfigFor,
  defineConfig,
  managerConfigFrom,
} from '../src/define_config.js';
import {
  outdatedPartyKitWorkerMessage,
  partyKitWorkerStubStatus,
} from '../src/drivers/partykit/worker_stub.js';
import { type CollabLogger, setCollaborationLogger } from '../src/observability.js';
import { collaborationRoutes, setCollaborationAppConfigResolver } from '../src/routes.js';
import { setBootedApp } from '../src/services/booted_app.js';
import { type PresenceStore, RedisPresenceStore } from '../src/services/presence_service.js';
import { collaborationStackUses, describeStackUse } from '../src/stack.js';
import { lucidStorageOf } from '../src/storage/lucid_storage.js';
import type { CollaborationConfig } from '../src/types.js';

export { managerConfigFrom } from '../src/define_config.js';

interface ResolvedCollaborationConfig {
  appConfig: CollaborationAppConfig;
  managerConfig: CollaborationConfig;
}

/**
 * Wires `@adonis-agora/collaboration` into the AdonisJS application:
 *
 * - `register()` hands the booted app to `services/main`, binds the
 *   `CollaborationManager` singleton from `config/collaboration.ts` and
 *   registers the live config resolver the built-in REST routes read (so a
 *   `configProvider` is resolved there too);
 * - `boot()` installs the logger and registers the built-in REST endpoints
 *   — **before** the router commits — unless `routes.enabled: false`;
 * - `ready()` attaches the collaboration WebSocket upgrade to the Adonis HTTP
 *   server (path from config, default `/collaboration`);
 * - `shutdown()` flushes pending stores and closes all connections.
 *
 * The two phases are not interchangeable, and both directions of the mistake
 * are silent:
 *
 * - routes must be registered in `boot()`, because `Server.boot()` calls
 *   `router.commit()` during `start()` and everything registered after that
 *   is dropped from the route store — the endpoints look configured and
 *   answer 404;
 * - the WebSocket attach must stay in `ready()`, because the node HTTP
 *   server only exists once Ignitor created it in `start()`.
 */
export default class CollaborationServiceProvider {
  /** The raw `config/collaboration.ts` entry as loaded (plain object or configProvider). */
  #rawConfig: unknown;
  #rawConfigCaptured = false;
  /** The last app config resolved and applied successfully. */
  #appliedConfig: CollaborationAppConfig | undefined;
  /** Config resolved once for boot — shared by `boot()`, `ready()` and the singleton. */
  #bootConfigPromise: Promise<ResolvedCollaborationConfig> | undefined;
  /** The presence store owned by the manager singleton, and the URL it came from. */
  #presenceStore: PresenceStore | undefined;
  #presenceUrl: string | undefined;
  /** The manager singleton, kept so `reload()` can delegate before/after boot. */
  #manager: CollaborationManager | undefined;
  /** Live reload hooks handed to the {@link CollaborationManager} singleton. */
  readonly #configHooks: CollaborationManagerConfigHooks = {
    resolve: (input) => this.#loadForReload(input),
    applied: (appConfig, presenceStore) => {
      this.#appliedConfig = appConfig;
      this.#presenceStore = presenceStore;
      this.#presenceUrl = redisUrlOf(appConfig);
    },
  };

  constructor(protected app: ApplicationService) {}

  register() {
    // Hand the booted app to `services/main` so its eager population reads the SAME @adonisjs/core
    // copy bin/server booted, never a pnpm-split non-booted one (see services/booted_app.ts).
    setBootedApp(this.app);
    this.#captureRawConfig();
    // The built-in routes read their runtime settings through this resolver, so a configProvider
    // is resolved (and reloads reflect the new engine/path/partykit/resolveUser) instead of reading
    // the raw provider object off app.config.
    setCollaborationAppConfigResolver(async () => (await this.#currentAppConfig()) as never);

    this.app.container.singleton(CollaborationManager, async () => {
      const resolved = await this.#bootConfig();
      this.#appliedConfig = resolved.appConfig;
      const presenceStore = this.#presenceForNext(resolved.appConfig);
      const manager = new CollaborationManager(
        resolved.managerConfig,
        presenceStore,
        this.#configHooks,
      );
      this.#presenceStore = presenceStore;
      this.#presenceUrl = redisUrlOf(resolved.appConfig);
      this.#manager = manager;
      return manager;
    });
  }

  async boot() {
    // Storage and authorize failures otherwise vanish inside socket hooks.
    try {
      const logger = (await this.app.container.make('logger')) as unknown as CollabLogger;
      if (logger && typeof logger.error === 'function') {
        setCollaborationLogger(logger);
      }
    } catch {
      // No logger bound (bare container, some test harnesses): the event
      // stream in src/observability.ts still carries every failure.
    }

    // Resolves config/collaboration.ts (including a configProvider) and runs validation + the
    // schema check (`lucidStorage({ schema })` on a connection without schemas fails boot here
    // rather than on the first document — reads the connection config only, no query is sent).
    const resolved = await this.#bootConfig();
    const config = resolved.appConfig;
    // `lucidStorage({ schema })` on a connection without schemas (SQLite) fails the boot here
    // rather than on the first document. Reads the connection config only; no query is sent.
    await lucidStorageOf(config.storage)?.assertSchemaSupported();

    // Auto-register built-in REST endpoints unless explicitly disabled.
    const routes = config.routes;
    if (routes?.enabled === false) {
      return;
    }

    const router = (await this.app.container.make('router')) as Parameters<
      typeof collaborationRoutes
    >[0];

    const runtimeOptions: Parameters<typeof collaborationRoutes>[1] = {
      // Resolved per request, never here: building the manager during boot
      // would open its Redis connection in every environment, including ace.
      managerFallback: () => this.app.container.make(CollaborationManager),
      // The token endpoint must resolve permissions exactly like the WebSocket
      // handshake does — through the manager, so declared documents' own
      // `authorize` applies and an unmatched document still fails closed.
      authorize: async (ctx, docName) => {
        const manager = await this.app.container.make(CollaborationManager);
        return manager.authorize(ctx, docName);
      },
    };
    if (routes?.prefix !== undefined) runtimeOptions.prefix = routes.prefix;
    if (routes?.middleware !== undefined) runtimeOptions.middleware = routes.middleware;
    if (routes?.resolveUser !== undefined) runtimeOptions.resolveUser = routes.resolveUser;

    collaborationRoutes(router, runtimeOptions);
  }

  async ready() {
    // Attach happens in `ready()` (lifecycle phase 4): Ignitor created the
    // node HTTP server during `start()` (phase 3), so getNodeServer() exists.
    // Outside the web process (ace/console/test/repl) there is no HTTP
    // server — collaboration does not start; the manager stays available.
    const env = this.app.getEnvironment() as string;
    if (env !== 'web') {
      return;
    }

    const config = await this.#currentAppConfig();
    const manager = await this.app.container.make(CollaborationManager);

    if (config.engine === 'partykit') await this.warnOnOutdatedWorker();

    const adonisServer = (await this.app.container.make('server')) as {
      getNodeServer?(): import('node:http').Server | undefined;
    };

    const nodeServer = adonisServer.getNodeServer?.();
    if (!nodeServer) {
      throw new Error(
        '[@adonis-agora/collaboration] getNodeServer() unavailable in ready() — check @adonisjs/http-server version',
      );
    }

    await manager.attach(nodeServer);
  }

  /**
   * Live config reload without a redeploy. Without an argument re-resolves the stored
   * `config/collaboration.ts` source (including a `configProvider`); with one, validates and
   * applies that config. Delegates to the {@link CollaborationManager} singleton, which keeps its
   * instance and keeps the previous config serving if resolution/validation/building throws.
   */
  async reload(nextConfig?: CollaborationAppConfig): Promise<CollaborationAppConfig> {
    const manager = this.#manager ?? (await this.app.container.make(CollaborationManager));
    return manager.reload(nextConfig);
  }

  #captureRawConfig(): void {
    if (this.#rawConfigCaptured) return;
    this.#rawConfig = this.app.config.get<unknown>('collaboration', {});
    this.#rawConfigCaptured = true;
  }

  /** The config source as currently exported by `config/collaboration.ts`. */
  #rawConfigSource(): unknown {
    this.#captureRawConfig();
    return this.app.config.get<unknown>('collaboration', this.#rawConfig);
  }

  /** The app config currently serving: the applied one, else the boot resolution. */
  async #currentAppConfig(): Promise<CollaborationAppConfig> {
    if (this.#appliedConfig) return this.#appliedConfig;
    return (await this.#bootConfig()).appConfig;
  }

  /** Resolve the config source once for boot. */
  #bootConfig(): Promise<ResolvedCollaborationConfig> {
    if (!this.#bootConfigPromise) {
      this.#bootConfigPromise = this.#resolveInput().then(
        (resolved) => {
          this.#appliedConfig = resolved.appConfig;
          return resolved;
        },
        (error) => {
          this.#bootConfigPromise = undefined;
          throw error;
        },
      );
    }
    return this.#bootConfigPromise;
  }

  /**
   * Resolve raw config (plain object or `configProvider`), validate it through `defineConfig` and
   * check what a Lucid storage declares. Does not build any resource.
   */
  async #resolveInput(input?: CollaborationAppConfig): Promise<ResolvedCollaborationConfig> {
    const raw = input !== undefined ? input : this.#rawConfigSource();
    const resolvedRaw = ((await configProvider.resolve<CollaborationAppConfig>(this.app, raw)) ??
      raw) as CollaborationAppConfig | undefined;
    const appConfig = defineConfig(
      (resolvedRaw ?? {}) as CollaborationAppConfigFor<never>,
    ) as CollaborationAppConfig;
    // A Lucid storage with a schema on a connection that cannot have schemas (SQLite) fails
    // before anything is swapped. Reads connection config only; no query is sent.
    await lucidStorageOf(appConfig.storage)?.assertSchemaSupported();
    // What it runs on, for telescope's Architecture page (refined with the app's database/redis
    // config; defineConfig already attached the storage/partykit part).
    describeStackUse(appConfig, collaborationStackUses(appConfig, this.app.config));
    return { appConfig, managerConfig: managerConfigFrom(appConfig) };
  }

  /** Resolve the next config for manager.reload(), refusing boot-only structural changes. */
  async #loadForReload(input?: CollaborationAppConfig): Promise<CollaborationResolvedConfig> {
    const resolved = await this.#resolveInput(input);
    if (this.#appliedConfig) {
      assertReloadable(this.#appliedConfig, resolved.appConfig);
    }
    const presenceStore = this.#presenceForNext(resolved.appConfig);
    return {
      appConfig: resolved.appConfig,
      managerConfig: resolved.managerConfig,
      ...(presenceStore ? { presenceStore } : {}),
    };
  }

  /** Reuse the current presence store when redisUrl did not change; build a new one otherwise. */
  #presenceForNext(appConfig: CollaborationAppConfig): PresenceStore | undefined {
    const url = redisUrlOf(appConfig);
    if (url === this.#presenceUrl) return this.#presenceStore;
    if (!url) return undefined;
    return new RedisPresenceStore(new Redis(url));
  }

  /**
   * The worker is a separate deployment generated once from a template, so a
   * security fix to the template never reaches it by itself. When the
   * generated file sits in the app (the default layout) and predates the
   * current protocol, say so on every boot until it is regenerated.
   */
  private async warnOnOutdatedWorker() {
    const workerPath = this.app.makePath('partykit-worker', 'party.ts');
    if ((await partyKitWorkerStubStatus(workerPath)) !== 'outdated') return;
    try {
      const logger = (await this.app.container.make('logger')) as unknown as {
        warn(message: string): void;
      };
      logger.warn(outdatedPartyKitWorkerMessage('partykit-worker/party.ts'));
    } catch {
      console.warn(outdatedPartyKitWorkerMessage('partykit-worker/party.ts'));
    }
  }

  async shutdown() {
    setCollaborationLogger(undefined);
    setCollaborationAppConfigResolver(undefined);
    try {
      const manager = this.#manager ?? (await this.app.container.make(CollaborationManager));
      await manager.close();
    } catch {
      // nothing built to close
    }
    this.#manager = undefined;
    this.#presenceStore = undefined;
    this.#presenceUrl = undefined;
  }
}

function redisUrlOf(config: CollaborationAppConfig): string | undefined {
  return typeof config.redisUrl === 'string' && config.redisUrl.length > 0
    ? config.redisUrl
    : undefined;
}

/**
 * Boot-only wiring: changing the WS `path` would leave the upgrade listener mounted at the old
 * path, and changing `routes` (enabled/prefix/middleware/resolveUser) would require remounting the
 * REST endpoints the router already committed. Refuse with the previous config kept.
 */
function assertReloadable(previous: CollaborationAppConfig, next: CollaborationAppConfig): void {
  const previousPath = previous.path ?? '/collaboration';
  const nextPath = next.path ?? '/collaboration';
  if (previousPath !== nextPath) {
    throw new Error(
      `[@adonis-agora/collaboration] reload() cannot change path from "${previousPath}" to "${nextPath}" without a restart.`,
    );
  }
  if (routesKey(previous.routes) !== routesKey(next.routes)) {
    throw new Error(
      '[@adonis-agora/collaboration] reload() cannot change routes (enabled/prefix/middleware/resolveUser) without a restart; the REST endpoints are mounted at boot.',
    );
  }
}

/** Effective route wiring as a stable string (functions compared by source, so configProviders can rebuild config objects). */
function routesKey(routes: CollaborationAppConfig['routes']): string {
  return stableStringify({
    enabled: routes?.enabled ?? true,
    prefix: routes?.prefix ?? '/collaboration',
    middleware: routes?.middleware ?? [],
    resolveUser: routes?.resolveUser ?? null,
  });
}

function stableStringify(value: unknown, seen = new WeakSet<object>()): string {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'undefined') return 'undefined';
  if (type === 'function') return `fn:${(value as () => unknown).toString()}`;
  if (type === 'string') return `string:${JSON.stringify(value)}`;
  if (type === 'number') return `number:${String(value)}`;
  if (type === 'boolean') return `boolean:${String(value)}`;
  if (type === 'bigint') return `bigint:${String(value)}`;
  if (type === 'symbol') return `symbol:${String(value)}`;
  if (type === 'object') {
    const object = value as object;
    if (seen.has(object)) return '[circular]';
    seen.add(object);
    try {
      if (Array.isArray(value)) {
        return `[${value.map((item) => stableStringify(item, seen)).join(',')}]`;
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record).sort();
      return `{${keys
        .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key], seen)}`)
        .join(',')}}`;
    } finally {
      seen.delete(object);
    }
  }
  return `${type}:${String(value)}`;
}
