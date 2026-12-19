import type { CollabDocumentDeclaration, DocumentParams } from './documents.js';
import type { ResolveUserFn } from './http/types.js';
import { collaborationStackUses, describeStackUse } from './stack.js';
import type { CollaborationConfig, CollaborationEngine, PartyKitConfig } from './types.js';

const ENGINES: readonly CollaborationEngine[] = ['yjs', 'automerge', 'partykit', 'partyserver'];

/**
 * Shape of the `config/collaboration.ts` published by the stub — the
 * "app-friendly" version of {@link CollaborationConfig} (redisUrl as a
 * string, optional storage).
 */
export type CollaborationAppConfig = {
  engine?: CollaborationConfig['engine'];
  engineFor?: CollaborationConfig['engineFor'];
  documents?: CollaborationConfig['documents'];
  path?: string;
  redisUrl?: string;
  debounce?: number;
  /**
   * Self-hosted `yjs` engine only: how old a socket's permission may get before
   * `authorize` runs again (ms, default 30000; 0 = handshake only).
   */
  reauthorizeEveryMs?: CollaborationConfig['reauthorizeEveryMs'];
  /**
   * Signing key for collaboration tokens. Defaults to a key derived from the
   * app's `appKey` — set this only for a dedicated secret.
   */
  tokenSecret?: string;
  authorize?: CollaborationConfig['authorize'];
  beginAdmission?: CollaborationConfig['beginAdmission'];
  isEphemeralRoom?: CollaborationConfig['isEphemeralRoom'];
  /** Omitted = in-memory (dev only). Production passes a persistent storage. */
  storage?: CollaborationConfig['storage'];
  /** Required when engine = 'partykit' (edge sync). */
  partykit?: PartyKitConfig;
  /**
   * Built-in REST endpoints. Registered automatically by the provider
   * unless `enabled: false` — then call `collaborationRoutes(router)`
   * inside `start/routes.ts` and apply your own middleware.
   */
  routes?: {
    /** Default: true. */
    enabled?: boolean;
    /** Default: '/collaboration'. */
    prefix?: string;
    /** Middleware applied to the whole route group (manual mode too). */
    middleware?: unknown[];
    /** Resolves the authenticated user for the token endpoint. */
    resolveUser?: ResolveUserFn;
  };
};

/**
 * `config.documents` keyed by the declared patterns, each entry typed by the
 * `:params` of its own key — `'researches/:id/writing'` gets
 * `authorize(ctx, { params: { id: string } })`.
 */
export type CollabDocuments<Pattern extends string> = {
  [P in Pattern]: CollabDocumentDeclaration<DocumentParams<P>>;
};

/**
 * {@link CollaborationAppConfig} with `documents` narrowed to the declared
 * patterns — what {@link defineConfig} accepts and returns.
 */
export type CollaborationAppConfigFor<Pattern extends string> = Omit<
  CollaborationAppConfig,
  'documents'
> & {
  documents?: CollabDocuments<Pattern>;
};

/**
 * Type-safe config helper used in the app's `config/collaboration.ts` —
 * same pattern as @adonisjs/*'s `defineConfig`.
 *
 * Generic over the **keys of `documents`** so they survive as literals (see
 * {@link InferCollabDocumentNames}) and so each entry's `authorize` receives
 * `params` typed from its own pattern: the key `'whiteboards/:boardId'` makes
 * `params.boardId` a `string` and `params.id` a compile error. No type
 * parameter on the entry, nothing to keep in sync with the key.
 */
export function defineConfig<Pattern extends string = never>(
  config: CollaborationAppConfigFor<Pattern>,
): CollaborationAppConfigFor<Pattern> {
  assertCollaborationConfig(config);
  // What it runs on, for telescope's Architecture page. The provider refines it at register, once
  // the app's config names the default Lucid connection and the Redis connections.
  return describeStackUse(config, collaborationStackUses(config));
}

/**
 * Runtime checks shared by `defineConfig` and `reload()`. Types already reject most of these in
 * TypeScript, but `config/collaboration.ts` may be fed by a config server / `@adonis-agora/config`
 * (plain JSON at runtime), so a wrong value has to fail before anything is built or swapped.
 */
export function assertCollaborationConfig(
  config: unknown,
): asserts config is CollaborationAppConfig {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(
      '[@adonis-agora/collaboration] config/collaboration.ts must export a config object (or a configProvider resolving to one)',
    );
  }
  const c = config as CollaborationAppConfig;
  if (c.engine !== undefined && !ENGINES.includes(c.engine)) {
    throw new Error(
      `[@adonis-agora/collaboration] invalid engine ${JSON.stringify(c.engine)} — expected one of ${ENGINES.join(', ')}`,
    );
  }
  if (c.engineFor !== undefined && typeof c.engineFor !== 'function') {
    throw new Error('[@adonis-agora/collaboration] engineFor must be a function');
  }
  if (c.authorize !== undefined && typeof c.authorize !== 'function') {
    throw new Error('[@adonis-agora/collaboration] authorize must be a function');
  }
  if (c.beginAdmission !== undefined && typeof c.beginAdmission !== 'function') {
    throw new Error('[@adonis-agora/collaboration] beginAdmission must be a function');
  }
  if (c.isEphemeralRoom !== undefined && typeof c.isEphemeralRoom !== 'function') {
    throw new Error('[@adonis-agora/collaboration] isEphemeralRoom must be a function');
  }
  if (c.path !== undefined && (typeof c.path !== 'string' || !c.path.startsWith('/'))) {
    throw new Error(
      `[@adonis-agora/collaboration] path must be a string starting with "/" (got ${JSON.stringify(c.path)})`,
    );
  }
  if (
    c.debounce !== undefined &&
    (typeof c.debounce !== 'number' || !Number.isFinite(c.debounce) || c.debounce < 0)
  ) {
    throw new Error(
      `[@adonis-agora/collaboration] debounce must be a non-negative finite number (got ${JSON.stringify(c.debounce)})`,
    );
  }
  if (
    c.reauthorizeEveryMs !== undefined &&
    (typeof c.reauthorizeEveryMs !== 'number' ||
      !Number.isFinite(c.reauthorizeEveryMs) ||
      c.reauthorizeEveryMs < 0)
  ) {
    throw new Error(
      `[@adonis-agora/collaboration] reauthorizeEveryMs must be a non-negative finite number (got ${JSON.stringify(c.reauthorizeEveryMs)})`,
    );
  }
  if (c.tokenSecret !== undefined && typeof c.tokenSecret !== 'string') {
    throw new Error('[@adonis-agora/collaboration] tokenSecret must be a string');
  }
  if (c.redisUrl !== undefined && typeof c.redisUrl !== 'string') {
    throw new Error('[@adonis-agora/collaboration] redisUrl must be a string');
  }
  if (c.partykit !== undefined) {
    if (c.partykit === null || typeof c.partykit !== 'object' || Array.isArray(c.partykit)) {
      throw new Error('[@adonis-agora/collaboration] partykit must be an object');
    }
    if (c.partykit.roomHost !== undefined && typeof c.partykit.roomHost !== 'string') {
      throw new Error('[@adonis-agora/collaboration] partykit.roomHost must be a string');
    }
    if (c.partykit.party !== undefined && typeof c.partykit.party !== 'string') {
      throw new Error('[@adonis-agora/collaboration] partykit.party must be a string');
    }
    if (c.partykit.jwtSecret !== undefined && typeof c.partykit.jwtSecret !== 'string') {
      throw new Error('[@adonis-agora/collaboration] partykit.jwtSecret must be a string');
    }
    if (c.partykit.workerSecret !== undefined && typeof c.partykit.workerSecret !== 'string') {
      throw new Error('[@adonis-agora/collaboration] partykit.workerSecret must be a string');
    }
    if (
      c.partykit.fetchTimeoutMs !== undefined &&
      (typeof c.partykit.fetchTimeoutMs !== 'number' || !Number.isFinite(c.partykit.fetchTimeoutMs))
    ) {
      throw new Error('[@adonis-agora/collaboration] partykit.fetchTimeoutMs must be a number');
    }
  }
  const engine = c.engine ?? 'yjs';
  if (
    (engine === 'partykit' || engine === 'partyserver') &&
    (!c.partykit || typeof c.partykit.roomHost !== 'string' || c.partykit.roomHost.length === 0)
  ) {
    throw new Error(
      `[@adonis-agora/collaboration] engine "${engine}" requires partykit.roomHost (the deployment host, e.g. my-app.partykit.dev)`,
    );
  }
  if (c.routes !== undefined) {
    if (c.routes === null || typeof c.routes !== 'object' || Array.isArray(c.routes)) {
      throw new Error('[@adonis-agora/collaboration] routes must be an object');
    }
    if (c.routes.enabled !== undefined && typeof c.routes.enabled !== 'boolean') {
      throw new Error('[@adonis-agora/collaboration] routes.enabled must be a boolean');
    }
    if (c.routes.prefix !== undefined && typeof c.routes.prefix !== 'string') {
      throw new Error('[@adonis-agora/collaboration] routes.prefix must be a string');
    }
    if (c.routes.middleware !== undefined && !Array.isArray(c.routes.middleware)) {
      throw new Error('[@adonis-agora/collaboration] routes.middleware must be an array');
    }
    if (c.routes.resolveUser !== undefined && typeof c.routes.resolveUser !== 'function') {
      throw new Error('[@adonis-agora/collaboration] routes.resolveUser must be a function');
    }
  }
}

/**
 * App-config keys the manager does not take: `routes` is consumed by the provider's boot (HTTP
 * route mounting), and `redisUrl` becomes the manager's `redis.url`. Every other key is forwarded.
 */
type AppOnlyConfigKey = 'routes' | 'redisUrl';

/**
 * Fails the build when the app config gains a key the manager config does not have and nobody
 * decided what to do with it.
 */
type UnforwardedConfigKey = Exclude<
  keyof CollaborationAppConfig,
  keyof CollaborationConfig | AppOnlyConfigKey
>;
const everyAppConfigKeyIsForwarded: [UnforwardedConfigKey] extends [never] ? true : never = true;
void everyAppConfigKeyIsForwarded;

/**
 * The manager config built from `config/collaboration.ts` (or from a direct `reload(config)`).
 * Drops the provider-only `routes` and translates `redisUrl` into the manager's `redis`.
 */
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

/**
 * The union of document-name patterns declared in `config/collaboration.ts`.
 *
 * ```ts
 * // types/collaboration.ts
 * import type { InferCollabDocumentNames } from '@adonis-agora/collaboration'
 * import collaborationConfig from '#config/collaboration'
 *
 * export type CollabDocumentName = InferCollabDocumentNames<typeof collaborationConfig>
 * //   → 'researches/:id/writing' | 'whiteboards/:id'
 * ```
 *
 * The patterns keep their `:param` segments — they are the declaration, not a
 * resolved name. Build a concrete name from one with
 * {@link CollabDocumentNameFor} when you want the parameters checked too.
 */
export type InferCollabDocumentNames<T> = T extends { documents?: infer D }
  ? Extract<keyof NonNullable<D>, string>
  : never;

/**
 * A declared pattern with its `:params` replaced by strings — so
 * `'researches/:id/writing'` accepts `` `researches/${string}/writing` `` and
 * rejects a typo'd `'research/42/writing'`.
 */
export type CollabDocumentNameFor<Pattern extends string> =
  Pattern extends `${infer Head}/:${infer Rest}`
    ? Rest extends `${string}/${infer Tail}`
      ? `${Head}/${string}/${CollabDocumentNameFor<Tail>}`
      : `${Head}/${string}`
    : Pattern;
