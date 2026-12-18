import type { ApplicationService } from '@adonisjs/core/types';
import { Redis } from 'ioredis';
import { CollaborationManager } from '../src/collaboration_manager.js';
import type { CollaborationAppConfig } from '../src/define_config.js';
import {
  outdatedPartyKitWorkerMessage,
  partyKitWorkerStubStatus,
} from '../src/drivers/partykit/worker_stub.js';
import { type CollabLogger, setCollaborationLogger } from '../src/observability.js';
import {
  type ContainerLike,
  createRealtimeBroadcaster,
  normalizeRealtime,
  type RealtimeBroadcaster,
  type RealtimePayload,
} from '../src/realtime.js';
import { collaborationRoutes } from '../src/routes.js';
import { setBootedApp } from '../src/services/booted_app.js';
import { RedisPresenceStore } from '../src/services/presence_service.js';
import { collaborationStackUses, describeStackUse } from '../src/stack.js';
import { lucidStorageOf } from '../src/storage/lucid_storage.js';
import type { CollaborationConfig } from '../src/types.js';

/**
 * Wires `@adonis-agora/collaboration` into the AdonisJS application:
 *
 * - `register()` hands the booted app to `services/main` and binds the
 *   `CollaborationManager` singleton from `config/collaboration.ts`;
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
  private config?: CollaborationAppConfig;
  private broadcaster: RealtimeBroadcaster | null = null;

  constructor(protected app: ApplicationService) {}

  register() {
    // Hand the booted app to `services/main` so its eager population reads the SAME @adonisjs/core
    // copy bin/server booted, never a pnpm-split non-booted one (see services/booted_app.ts).
    setBootedApp(this.app);

    const config = this.app.config.get<CollaborationAppConfig>('collaboration');
    this.config = config;
    // What it runs on, with the app's defaults resolved, for telescope's Architecture page.
    if (config) describeStackUse(config, collaborationStackUses(config, this.app.config));

    this.app.container.singleton(CollaborationManager, () => {
      const presenceStore =
        config.redisUrl && config.redisUrl.length > 0
          ? new RedisPresenceStore(new Redis(config.redisUrl))
          : undefined;

      const manager = new CollaborationManager(managerConfigFrom(config), presenceStore);
      manager.setRealtimeBroadcaster(this.broadcaster);
      return manager;
    });
  }

  /**
   * Builds the configured side-channel broadcaster once, before the routes
   * commit. Socket mode registers the library's own channel class here; when
   * the optional peer or its container binding is missing, the broadcaster
   * warns once and returns null so clients keep polling and REST keeps
   * working.
   */
  async #setupRealtime(): Promise<void> {
    const normalized = normalizeRealtime(this.config?.realtime);
    if (!normalized.transport) return;
    const env = (this.app.getEnvironment?.() as string | undefined) ?? 'web';
    if (env === 'console' || env === 'repl') return;
    this.broadcaster = await createRealtimeBroadcaster(normalized, {
      container: this.app.container as unknown as ContainerLike,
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

    // `lucidStorage({ schema })` on a connection without schemas (SQLite)
    // fails the boot here rather than on the first document. Reads the
    // connection config only; no query is sent.
    await lucidStorageOf(this.config?.storage)?.assertSchemaSupported();

    // Side channel is independent of the REST routes: manual mode still gets
    // the broadcaster through the manager / app config.
    await this.#setupRealtime();

    // Auto-register built-in REST endpoints unless explicitly disabled.
    const routes = this.config?.routes;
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
      notify: (payload: RealtimePayload) => {
        this.broadcaster?.publish(payload);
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

    const manager = await this.app.container.make(CollaborationManager);

    if (this.config?.engine === 'partykit') await this.warnOnOutdatedWorker();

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
    this.broadcaster = null;
    const manager = await this.app.container.make(CollaborationManager);
    await manager.close();
  }
}

/**
 * App-config keys the manager does not take: `routes` is consumed by `boot()`,
 * and `redisUrl` becomes the manager's `redis`. Every other key is forwarded.
 */
type AppOnlyConfigKey = 'routes' | 'redisUrl';

/**
 * Fails the build when the app config gains a key the manager config does not
 * have and nobody decided what to do with it. This used to be an allowlist, and
 * `beginAdmission` / `isEphemeralRoom` were added to both configs but not to the
 * list: declared in `config/collaboration.ts`, accepted by the manager, and
 * silently dropped in between — the app never admitted nor classified a room.
 */
type UnforwardedConfigKey = Exclude<
  keyof CollaborationAppConfig,
  keyof CollaborationConfig | AppOnlyConfigKey
>;
const everyAppConfigKeyIsForwarded: [UnforwardedConfigKey] extends [never] ? true : never = true;
void everyAppConfigKeyIsForwarded;

/** The manager config the provider builds from `config/collaboration.ts`. */
export function managerConfigFrom(config: CollaborationAppConfig): CollaborationConfig {
  const { routes: _routes, redisUrl, ...rest } = config;
  // Absent and explicitly `undefined` mean the same thing here, and the
  // manager's optional keys do not accept an explicit `undefined`.
  const forwarded = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== undefined),
  ) as Partial<CollaborationConfig>;
  return {
    ...forwarded,
    engine: config.engine ?? 'yjs',
    path: config.path ?? '/collaboration',
    debounce: config.debounce ?? 2000,
    // Absent tokenSecret means "derive from appKey" — the manager resolves it,
    // and it must be the manager doing so, because the token route asks it for
    // the same key.
    ...(redisUrl ? { redis: { url: redisUrl } } : {}),
  };
}
