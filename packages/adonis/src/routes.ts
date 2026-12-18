import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { offsetPage } from '@adonis-agora/filter';
import { PARTYKIT_WORKER_IDENTITY, resolvePartyKitWorkerSecret } from './auth/partykit_keys.js';
import {
  type AuthorizeFn,
  CollabForbiddenError,
  type IssuedToken,
  issueToken,
  verifyCollabToken,
} from './auth/token.js';
import { InvalidColumnFilterError, parseCommentList, parseVersionList } from './http/list_api.js';
import {
  type CollabHttpContext,
  type CollabManagerLike,
  type CollabRoutesRuntime,
  type CollabRouteUser,
  CollabUnauthorizedError,
  type ResolveUserFn,
} from './http/types.js';
import {
  type ContainerLike,
  createRealtimeBroadcaster,
  normalizeRealtime,
  type RealtimeBroadcaster,
  type RealtimeConfig,
  type RealtimePayload,
  type RealtimeResource,
} from './realtime.js';
import type { CollabPermission } from './types.js';

/**
 * Built-in REST endpoints for the collaboration package.
 *
 * Two usage modes:
 *
 * 1. **Automatic (default)** — the service provider registers these routes
 *    during `boot()`, before the router commits. Disable with
 *    `routes: { enabled: false }` in `config/collaboration.ts`.
 *
 * 2. **Manual** — call `collaborationRoutes(router)` inside
 *    `start/routes.ts` and apply any middleware you want. The call is
 *    **synchronous**, so it composes inside a `router.group()`:
 *
 * ```ts
 * import router from '@adonisjs/core/services/router'
 * import { collaborationRoutes } from '@adonis-agora/collaboration'
 *
 * router.group(() => {
 *   collaborationRoutes(router)
 * }).use(middleware.auth())
 * ```
 *
 * Either way the permission rule is the same one the WebSocket handshake
 * runs: without an explicit `authorize` option the routes resolve it from
 * the manager (and therefore from `config/collaboration.ts`), and fall back
 * to denying rather than to skipping the check.
 *
 * docName always travels via query/body (never a path param): document
 * names contain slashes (e.g. `researches/42/writing`).
 */

/** Engine-shaped settings, resolved lazily at request time. */
interface RuntimeSettings {
  engine: string;
  path: string;
  partykit: { roomHost?: string; jwtSecret?: string; workerSecret?: string; party?: string };
}

/** Resolved runtime captured by the handler closures. */
interface Runtime {
  settings(): Promise<RuntimeSettings>;
  manager(): Promise<CollabManagerLike>;
  /**
   * Always present. When the caller supplies none, this resolves the app's
   * rule through the manager; with no rule anywhere it denies. There is no
   * "no authorize" state a handler can accidentally treat as "no check".
   */
  authorize: AuthorizeFn;
  /** Side-channel notification; never throws, so writes always succeed. */
  notify(payload: RealtimePayload): Promise<void>;
}

/** The permission granted when nothing anywhere declares a rule. */
const DENY_ALL: CollabPermission = { canRead: false, canWrite: false, canComment: false };

/** Shape of `config/collaboration.ts` as far as these routes care. */
interface AppConfigShape {
  engine?: string;
  path?: string;
  partykit?: { roomHost?: string; jwtSecret?: string; workerSecret?: string; party?: string };
  authorize?: AuthorizeFn;
  realtime?: RealtimeConfig;
  routes?: { resolveUser?: ResolveUserFn };
}

let cachedAppBroadcaster: Promise<RealtimeBroadcaster | null> | undefined;

async function resolveAppBroadcaster(): Promise<RealtimeBroadcaster | null> {
  if (!cachedAppBroadcaster) {
    cachedAppBroadcaster = (async () => {
      const appConfig = await readAppConfig();
      const normalized = normalizeRealtime(appConfig.realtime);
      if (!normalized.transport) return null;
      let container: ContainerLike | undefined;
      try {
        const app = (await import('@adonisjs/core/services/app')).default as unknown as {
          container?: ContainerLike;
        };
        container = app.container;
      } catch {
        container = undefined;
      }
      return createRealtimeBroadcaster(normalized, container ? { container } : {});
    })().catch(() => null);
  }
  return cachedAppBroadcaster;
}

let cachedAppConfig: AppConfigShape | undefined;

async function readAppConfig(): Promise<AppConfigShape> {
  if (cachedAppConfig) return cachedAppConfig;
  try {
    // Dynamic + optional: unavailable in plain unit tests.
    const app = (await import('@adonisjs/core/services/app')).default as unknown as {
      config: { get(name: string, fallback: unknown): unknown };
    };
    cachedAppConfig = app.config.get('collaboration', {}) as AppConfigShape;
  } catch {
    cachedAppConfig = {};
  }
  return cachedAppConfig;
}

/**
 * Builds the runtime **synchronously** — every value that needs the booted
 * app is read on first request instead of at registration time. That is what
 * lets `collaborationRoutes` stay synchronous and therefore composable inside
 * `router.group()`.
 */
function resolveRuntime(
  options: CollabRoutesRuntime,
  managerFallback?: () => Promise<CollabManagerLike>,
): Runtime {
  const managerFn = (): Promise<CollabManagerLike> => {
    const provided = options.manager;
    if (provided) {
      return typeof provided === 'function'
        ? Promise.resolve(provided())
        : Promise.resolve(provided);
    }
    if (managerFallback) return managerFallback();
    // Default: booted container singleton via services/main.
    return import('./services/main.js').then(
      (module) => module.default.current as unknown as CollabManagerLike,
    );
  };

  const settings = async (): Promise<RuntimeSettings> => {
    const appConfig = await readAppConfig();
    return {
      engine: options.engine ?? appConfig.engine ?? 'yjs',
      path: options.path ?? appConfig.path ?? '/collaboration',
      partykit: options.partykit ?? appConfig.partykit ?? {},
    };
  };

  /**
   * The asymmetry this closes: `authorize` used to be read from `options`
   * only, so manual mode had none — and one code path then denied everything
   * while another skipped the check entirely. There is exactly one resolution
   * order now, and its last step is a denial.
   */
  const authorize: AuthorizeFn =
    options.authorize ??
    (async (ctx, docName) => {
      const manager = await managerFn().catch(() => undefined);
      if (manager && typeof manager.authorize === 'function') {
        return manager.authorize(ctx, docName);
      }
      const appConfig = await readAppConfig();
      if (typeof appConfig.authorize === 'function') {
        return appConfig.authorize(ctx, docName);
      }
      return DENY_ALL;
    });

  const notify = async (payload: RealtimePayload): Promise<void> => {
    try {
      if (options.notify) {
        await options.notify(payload);
        return;
      }
      const manager = await managerFn().catch(() => undefined);
      if (manager && typeof manager.notify === 'function') {
        manager.notify(payload);
        return;
      }
      const broadcaster = await resolveAppBroadcaster();
      broadcaster?.publish(payload);
    } catch {
      // The side channel is best-effort: a push failure never fails a write.
    }
  };

  return { settings, manager: managerFn, authorize, notify };
}

/** Best-effort side-channel notification after a successful mutation. */
async function emitChange(
  runtime: Runtime,
  docName: string,
  resource: RealtimeResource,
): Promise<void> {
  await runtime.notify({ docName, resource });
}

/** Timing-safe comparison for shared secrets. */
export function secretsMatch(received: string | undefined, expected: string | undefined): boolean {
  if (!received || !expected) return false;
  const digest = (value: string) =>
    createHmac('sha256', 'collab-worker-secret').update(value).digest();
  return timingSafeEqual(digest(received), digest(expected));
}

/* ───────────────────────────── permissions ───────────────────────────── */

/**
 * Who may resolve or delete an existing comment.
 *
 * `canComment` is permission to *add* an annotation — it is not permission to
 * silence someone else's. The rule, stated once so it can be tested once:
 *
 *  - the **author** may always resolve or delete their own comment;
 *  - anyone else needs the elevated capability on the document (`canWrite`) —
 *    an editor moderating a thread, not a fellow commenter.
 */
export function canMutateComment(input: {
  comment: { userId?: string | null } | null | undefined;
  userId: string;
  permission: CollabPermission;
}): boolean {
  if (!input.comment) return false;
  if (input.comment.userId != null && String(input.comment.userId) === input.userId) return true;
  return input.permission.canWrite === true;
}

/** Successful guard outcome: who is calling, on what, with which permission. */
interface Allowed {
  user: CollabRouteUser;
  docName: string;
  permission: CollabPermission;
}

/**
 * Resolve the caller and the permission they hold on `docName` — the same
 * `authorize` the WebSocket handshake runs, so a document's rule cannot be
 * bypassed by going through HTTP instead of the socket.
 *
 * Returns a response instead of a permission when the request should stop:
 * `400` without a document, `401` without a user, `403` when the rule denies
 * the capability the route needs.
 */
async function guard(
  ctx: CollabHttpContext,
  runtime: Runtime,
  userResolver: NonNullable<CollabRoutesRuntime['resolveUser']>,
  docName: string | undefined,
  capability: 'canRead' | 'canWrite' | 'canComment',
): Promise<Allowed | { denied: unknown }> {
  if (!docName) {
    return { denied: ctx.response.status(400).json({ error: 'a document name is required' }) };
  }

  let user: CollabRouteUser | null;
  try {
    user = await userResolver(ctx);
  } catch (error) {
    if (error instanceof CollabUnauthorizedError) {
      return { denied: ctx.response.status(401).json({ error: error.message }) };
    }
    throw error;
  }
  if (!user) {
    return { denied: ctx.response.status(401).json({ error: 'unauthenticated' }) };
  }

  const permission = await runtime.authorize(
    { userId: user.id, ...(user.name ? { user: { name: user.name } } : {}) },
    docName,
  );

  if (!permission[capability]) {
    return {
      denied: ctx.response
        .status(403)
        .json({ error: `no ${capability} access to document "${docName}"` }),
    };
  }

  return { user, docName, permission };
}

function isDenied(result: object): result is { denied: unknown } {
  return 'denied' in result;
}

/* ───────────────────────────── handlers ───────────────────────────── */

/**
 * The whole of what issuing a credential means here: the document's engine
 * (per-document, via the manager), the browser-facing ws URL, and `authorize`
 * enforced before anything is signed.
 *
 * Extracted so the HTTP route and {@link issueCollaborationToken} cannot
 * drift: a token minted outside the route has to be the same token, checked
 * the same way, or the pre-issued path becomes a way around the permission
 * seam.
 */
async function issueFor(
  runtime: Runtime,
  user: CollabRouteUser,
  docName: string,
): Promise<IssuedToken> {
  const settings = await runtime.settings();
  const manager = await runtime.manager();
  const engine = manager.engineFor ? await manager.engineFor({ docName }) : settings.engine;

  // Asked of the manager, not resolved here: the manager is what the driver's
  // handshake verifies against, and a second resolution order living in the
  // routes is how an app ends up signing with one key and checking with
  // another. A manager with no opinion (a test double) leaves it undefined and
  // `issueToken` falls back to the same config/appKey lookup the driver does.
  //
  // Skipped for the edge engine, which signs with `partykit.jwtSecret`: asking
  // for a key it will not use would fail a partykit-only deployment that never
  // configured one.
  const selfHostedSecret =
    engine === 'partykit' || engine === 'partyserver' || !manager.tokenSecret
      ? undefined
      : await manager.tokenSecret();

  return issueToken(
    {
      engine,
      path: settings.path,
      partykit: settings.partykit,
      ...(selfHostedSecret ? { tokenSecret: selfHostedSecret } : {}),
    },
    user,
    docName,
    runtime.authorize,
  );
}

async function handleToken(
  ctx: CollabHttpContext,
  runtime: Runtime,
  userResolver: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const docName = ctx.request.qs().doc;
  if (!docName || typeof docName !== 'string') {
    return ctx.response.status(400).json({ error: 'query param "doc" is required' });
  }

  let user: CollabRouteUser | null;
  try {
    user = await userResolver(ctx);
  } catch (error) {
    if (error instanceof CollabUnauthorizedError) {
      return ctx.response.status(401).json({ error: error.message });
    }
    throw error;
  }
  if (!user) {
    return ctx.response.status(401).json({ error: 'unauthenticated' });
  }

  try {
    return await issueFor(runtime, user, docName);
  } catch (error) {
    if (error instanceof CollabForbiddenError) {
      return ctx.response.status(403).json({ error: error.message });
    }
    throw error;
  }
}

async function handleListComments(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const qs = ctx.request.qs();
  const allowed = await guard(ctx, runtime, resolveUser, qs.doc as string | undefined, 'canRead');
  if (isDenied(allowed)) return allowed.denied;

  let list: Awaited<ReturnType<typeof parseCommentList>>;
  try {
    list = await parseCommentList(qs);
  } catch (error) {
    return badListRequest(ctx, error);
  }
  const { space, page, size, order } = list;
  const manager = await runtime.manager();
  const [rows, total] = await Promise.all([
    manager.comments.list(allowed.docName, space, { page, size, order }),
    manager.comments.count(allowed.docName, space),
  ]);
  return offsetPage(rows, { total, page, size });
}

/** A refused filter or sort is the caller's mistake: `400`, never a silently wider list. */
function badListRequest(ctx: CollabHttpContext, error: unknown): unknown {
  if (error instanceof InvalidColumnFilterError) {
    return ctx.response.status(400).json({ error: error.message });
  }
  throw error;
}

async function handleCreateComment(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const body = ctx.request.body() as {
    docName: string;
    space: string;
    anchor: unknown;
    body: string;
  };
  const allowed = await guard(ctx, runtime, resolveUser, body.docName, 'canComment');
  if (isDenied(allowed)) return allowed.denied;

  const manager = await runtime.manager();
  const created = await manager.comments.create(allowed.docName, {
    space: body.space,
    anchor: body.anchor,
    body: body.body,
    // The author is who the request authenticated as, never who it claims to
    // be: a body-supplied userId — or name — would let anyone comment as
    // anyone. `authorName` in the body is ignored for the same reason.
    userId: allowed.user.id,
    authorName: allowed.user.name ?? null,
  });
  await emitChange(runtime, allowed.docName, 'comments');
  return created;
}

/**
 * Loads the comment being mutated and checks {@link canMutateComment}.
 * Returns the response to send when the mutation must not happen.
 */
async function guardCommentMutation(
  ctx: CollabHttpContext,
  manager: CollabManagerLike,
  allowed: Allowed,
  commentId: string,
): Promise<{ denied: unknown } | { ok: true }> {
  // One comment, not the document's whole comment list: this runs on every
  // PATCH and DELETE, and scanning every comment to authorize one of them made
  // the check grow with the discussion.
  const comment = (await manager.comments.get(allowed.docName, commentId)) as
    | { id?: string; userId?: string | null }
    | null
    | undefined;

  if (!comment) {
    return { denied: ctx.response.status(404).json({ error: 'comment not found' }) };
  }
  if (!canMutateComment({ comment, userId: allowed.user.id, permission: allowed.permission })) {
    const error = 'only the comment author, or someone who can write the document, may do that';
    return { denied: ctx.response.status(403).json({ error }) };
  }
  return { ok: true };
}

async function handleResolveComment(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const doc = ctx.request.qs().doc as string | undefined;
  const commentId = String(ctx.params?.id ?? '');
  const resolved = Boolean((ctx.request.body() as { resolved?: boolean }).resolved ?? true);
  const allowed = await guard(ctx, runtime, resolveUser, doc, 'canComment');
  if (isDenied(allowed)) return allowed.denied;

  const manager = await runtime.manager();
  const mutation = await guardCommentMutation(ctx, manager, allowed, commentId);
  if (isDenied(mutation)) return mutation.denied;

  const comment = await manager.comments.resolve(allowed.docName, commentId, resolved);
  await emitChange(runtime, allowed.docName, 'comments');
  return comment;
}

async function handleDeleteComment(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const doc = ctx.request.qs().doc as string | undefined;
  const commentId = String(ctx.params?.id ?? '');
  const allowed = await guard(ctx, runtime, resolveUser, doc, 'canComment');
  if (isDenied(allowed)) return allowed.denied;

  const manager = await runtime.manager();
  const mutation = await guardCommentMutation(ctx, manager, allowed, commentId);
  if (isDenied(mutation)) return mutation.denied;

  const deleted = await manager.comments.remove(allowed.docName, commentId);
  await emitChange(runtime, allowed.docName, 'comments');
  return { deleted };
}

async function handleListVersions(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const qs = ctx.request.qs();
  const allowed = await guard(ctx, runtime, resolveUser, qs.doc as string | undefined, 'canRead');
  if (isDenied(allowed)) return allowed.denied;

  let list: Awaited<ReturnType<typeof parseVersionList>>;
  try {
    list = await parseVersionList(qs);
  } catch (error) {
    return badListRequest(ctx, error);
  }
  const { page, size, order } = list;
  const manager = await runtime.manager();
  const [rows, total] = await Promise.all([
    manager.listVersions({ docName: allowed.docName, page, size, order }),
    manager.countVersions({ docName: allowed.docName }),
  ]);
  return offsetPage(rows, { total, page, size });
}

async function handleCreateVersion(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const body = ctx.request.body() as { docName: string; label?: string };
  const allowed = await guard(ctx, runtime, resolveUser, body.docName, 'canWrite');
  if (isDenied(allowed)) return allowed.denied;

  const manager = await runtime.manager();
  const version = await manager.createVersion({
    docName: allowed.docName,
    createdBy: allowed.user.id,
    label: body.label ?? null,
  });
  await emitChange(runtime, allowed.docName, 'versions');
  return version;
}

async function handleRenameVersion(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const doc = ctx.request.qs().doc as string | undefined;
  const versionId = String(ctx.params?.id ?? '');
  const allowed = await guard(ctx, runtime, resolveUser, doc, 'canWrite');
  if (isDenied(allowed)) return allowed.denied;

  const rawLabel = (ctx.request.body() as { label?: unknown }).label;
  if (rawLabel !== null && rawLabel !== undefined && typeof rawLabel !== 'string') {
    return ctx.response.status(400).json({ error: 'label must be a string or null' });
  }
  const label = typeof rawLabel === 'string' && rawLabel.trim() !== '' ? rawLabel.trim() : null;

  const manager = await runtime.manager();
  if (!manager.renameVersion) {
    return ctx.response.status(501).json({ error: 'renaming versions is not supported' });
  }
  const version = await manager.renameVersion({
    docName: allowed.docName,
    versionId,
    label,
  });
  if (!version) {
    return ctx.response.status(404).json({ error: 'version not found' });
  }
  await emitChange(runtime, allowed.docName, 'versions');
  return version;
}

async function handleRestoreVersion(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const body = ctx.request.body() as { docName: string; versionId: string };
  const allowed = await guard(ctx, runtime, resolveUser, body.docName, 'canWrite');
  if (isDenied(allowed)) return allowed.denied;

  const manager = await runtime.manager();
  await manager.restoreVersion({
    docName: allowed.docName,
    versionId: body.versionId,
    restoredBy: allowed.user.id,
  });
  await emitChange(runtime, allowed.docName, 'versions');
  return ctx.response.noContent();
}

async function handleGetState(
  ctx: CollabHttpContext,
  runtime: Runtime,
  resolveUser: NonNullable<CollabRoutesRuntime['resolveUser']>,
): Promise<unknown> {
  const doc = ctx.request.qs().doc as string | undefined;
  // The PartyKit worker loading a room it just woke up for. A separate,
  // machine-only branch: it is taken only when the request carries a worker
  // credential, and that credential is a token signed with the worker secret
  // and bound to this one document — never something a browser holds.
  if (ctx.request.header('x-collab-worker-secret') || isWorkerBearer(ctx)) {
    return handleWorkerLoad(ctx, runtime, doc);
  }
  const allowed = await guard(ctx, runtime, resolveUser, doc, 'canRead');
  if (isDenied(allowed)) return allowed.denied;

  const manager = await runtime.manager();
  const state = await manager.getDocumentState({ docName: allowed.docName });
  ctx.response.header('content-type', 'application/octet-stream');
  return ctx.response.send(Buffer.from(state));
}

/** Message for a worker generated from a template older than the current protocol. */
const OUTDATED_WORKER_ERROR =
  'outdated PartyKit worker: it sent the JWT signing key (COLLAB_JWT_SECRET) as its worker secret. ' +
  'Regenerate the worker with `node ace collaboration:init --engine=partykit --force`, remove the old ' +
  'COLLAB_WORKER_SECRET (`npx partykit secret delete COLLAB_WORKER_SECRET` — it is now derived ' +
  'from COLLAB_JWT_SECRET) and run `npx partykit deploy`. If you set partykit.workerSecret explicitly, ' +
  'it must differ from partykit.jwtSecret.';

function bearer(ctx: CollabHttpContext): string | undefined {
  return ctx.request.header('authorization')?.replace(/^Bearer /, '') || undefined;
}

/** Cheap pre-check: the bearer's payload claims the worker identity. Verified later. */
function isWorkerBearer(ctx: CollabHttpContext): boolean {
  const body = bearer(ctx)?.split('.')[1];
  if (!body) return false;
  try {
    return (
      JSON.parse(Buffer.from(body, 'base64url').toString()).userId === PARTYKIT_WORKER_IDENTITY
    );
  } catch {
    return false;
  }
}

/**
 * `GET /state` for the PartyKit worker: what storage holds for the room.
 *
 * Storage, not `getDocumentState`: on the edge engine that would ask the
 * worker — the very caller — for the state it is trying to load.
 */
async function handleWorkerLoad(
  ctx: CollabHttpContext,
  runtime: Runtime,
  doc: string | undefined,
): Promise<unknown> {
  if (!doc) {
    return ctx.response.status(400).json({ error: 'query param "doc" is required' });
  }
  const { partykit } = await runtime.settings();
  if (secretsMatch(ctx.request.header('x-collab-worker-secret'), partykit.jwtSecret)) {
    return ctx.response.status(403).json({ error: OUTDATED_WORKER_ERROR });
  }
  const workerSecret = resolvePartyKitWorkerSecret(partykit);
  const token = bearer(ctx);
  const claims = workerSecret && token ? verifyCollabToken(token, workerSecret, doc) : null;
  if (!claims || claims.userId !== PARTYKIT_WORKER_IDENTITY) {
    return ctx.response.status(403).json({
      error:
        'invalid worker credential for this document. Check that COLLAB_JWT_SECRET on the worker equals ' +
        'config.partykit.jwtSecret (and COLLAB_WORKER_SECRET equals partykit.workerSecret, if you set one). ' +
        'A worker generated from an older template must be regenerated: ' +
        '`node ace collaboration:init --engine=partykit --force`, then `npx partykit deploy`.',
    });
  }

  const manager = await runtime.manager();
  if (!manager.getStoredDocumentState) {
    return ctx.response.status(501).json({
      error: 'loading worker snapshots requires a storage-backed CollaborationManager',
    });
  }
  const state = await manager.getStoredDocumentState({ docName: doc });
  // Nothing stored yet: the worker starts the room empty.
  if (state.byteLength === 0) return ctx.response.status(404).json({ error: 'no stored state' });
  ctx.response.header('content-type', 'application/octet-stream');
  return ctx.response.send(Buffer.from(state));
}

async function handleSaveState(ctx: CollabHttpContext, runtime: Runtime): Promise<unknown> {
  const doc = String(ctx.request.qs().doc ?? '');
  if (!doc) {
    return ctx.response.status(400).json({ error: 'query param "doc" is required' });
  }
  const { partykit } = await runtime.settings();
  const received = ctx.request.header('x-collab-worker-secret');
  // An older worker template sent the JWT signing key itself as this header.
  // Refused — that key must not travel — but loudly, with the fix, rather
  // than as a bare 403 that looks like a typo in a secret.
  if (secretsMatch(received, partykit.jwtSecret)) {
    return ctx.response.status(403).json({ error: OUTDATED_WORKER_ERROR });
  }
  if (!secretsMatch(received, resolvePartyKitWorkerSecret(partykit))) {
    return ctx.response.status(403).json({ error: 'invalid worker secret' });
  }

  const manager = await runtime.manager();
  if (!manager.persistDocument) {
    return ctx.response.status(501).json({
      error: 'persisting worker snapshots requires a configured storage backend',
    });
  }
  const state = await binaryBody(ctx);
  // A Yjs update is never zero bytes; persisting one would overwrite the stored document.
  if (!state || state.byteLength === 0) {
    return ctx.response.status(400).json({ error: 'a binary Yjs state body is required' });
  }
  await manager.persistDocument({ docName: doc, state });
  return ctx.response.noContent();
}

/**
 * The worker posts `application/octet-stream`, which Adonis's body parser leaves unread, so
 * `raw()` is `null` there and the bytes are still on the Node stream. `raw()` is used when a
 * host (or a test) already buffered them as binary; a string is never trusted, since it was
 * decoded as text and binary does not survive that.
 */
async function binaryBody(ctx: CollabHttpContext): Promise<Uint8Array | null> {
  const raw = ctx.request.raw();
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (raw instanceof Uint8Array) return raw;
  const stream = ctx.request.request;
  if (!stream || stream.readableEnded) return null;
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    // A text chunk means something upstream decoded the stream: the bytes are already gone.
    if (!(chunk instanceof Uint8Array)) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/* ───────────────────────────── registration ───────────────────────────── */

/** Minimal structural contract satisfied by the Adonis Router. */
export interface CollabRouteGroupContract {
  prefix(prefix: string): this;
  // `any[]`, not `unknown[]`: Adonis takes `OneOrMore<MiddlewareFn | ParsedNamedMiddleware>`,
  // which no `unknown[]` parameter accepts, and the app's own middleware is passed through as is.
  // biome-ignore lint/suspicious/noExplicitAny: must accept the host router's middleware type
  middleware(middleware: any[]): this;
}

export interface CollaborationRouterContract {
  group(callback: () => void): CollabRouteGroupContract;
  get(pattern: string, handler: unknown): unknown;
  post(pattern: string, handler: unknown): unknown;
  patch(pattern: string, handler: unknown): unknown;
  delete(pattern: string, handler: unknown): unknown;
}

/**
 * Registers every collaboration REST endpoint under an optional prefix
 * (default `/collaboration`).
 *
 * **Synchronous on purpose.** `RouteGroup` closes as soon as its callback
 * returns, so anything registered after an `await` lands outside the group —
 * which made it impossible to wrap these routes in an app's own middleware.
 * Everything that needs the booted app is resolved at request time instead.
 */
export function collaborationRoutes(
  router: CollaborationRouterContract,
  options: CollabRoutesRuntime & { managerFallback?: () => Promise<CollabManagerLike> } = {},
): void {
  const runtime = resolveRuntime(options, options.managerFallback);
  const resolveUser = options.resolveUser ?? defaultResolveUser;

  router
    .group(() => {
      registerRoute(router, 'get', '/token', (ctx) => handleToken(ctx, runtime, resolveUser));

      registerRoute(router, 'get', '/comments', (ctx) =>
        handleListComments(ctx, runtime, resolveUser),
      );
      registerRoute(router, 'post', '/comments', (ctx) =>
        handleCreateComment(ctx, runtime, resolveUser),
      );
      registerRoute(router, 'patch', '/comments/:id', (ctx) =>
        handleResolveComment(ctx, runtime, resolveUser),
      );
      registerRoute(router, 'delete', '/comments/:id', (ctx) =>
        handleDeleteComment(ctx, runtime, resolveUser),
      );

      registerRoute(router, 'get', '/versions', (ctx) =>
        handleListVersions(ctx, runtime, resolveUser),
      );
      registerRoute(router, 'post', '/versions', (ctx) =>
        handleCreateVersion(ctx, runtime, resolveUser),
      );
      registerRoute(router, 'patch', '/versions/:id', (ctx) =>
        handleRenameVersion(ctx, runtime, resolveUser),
      );
      registerRoute(router, 'post', '/versions/restore', (ctx) =>
        handleRestoreVersion(ctx, runtime, resolveUser),
      );

      registerRoute(router, 'get', '/state', (ctx) => handleGetState(ctx, runtime, resolveUser));
      registerRoute(router, 'post', '/state', (ctx) => handleSaveState(ctx, runtime));
    })
    .prefix(options.prefix ?? '/collaboration')
    .middleware([...(options.middleware ?? [])]);
}

type HttpMethod = 'get' | 'post' | 'patch' | 'delete';

/** Minimal structural registration — keeps the Adonis Router out of our types. */
function registerRoute(
  router: CollaborationRouterContract,
  method: HttpMethod,
  pattern: string,
  handler: (ctx: CollabHttpContext) => Promise<unknown>,
): void {
  router[method](pattern, handler);
}

/**
 * Auth stacks that never populate `ctx.auth.user`.
 *
 * `@adonis-agora/authkit` resolves the user **on demand**: `check()` verifies
 * the session and returns `true`, but the user itself only materialises when
 * something asks for it — `getUserOrFail()`, which is what the app's own
 * controllers call. Reading `auth.user` after `check()` therefore finds
 * `undefined`, and this resolver answered 401 for a caller the app considered
 * perfectly authenticated. Every app hitting it wrote the same three-line
 * `resolveUser` by hand.
 *
 * `getUser()` is tried first because it reports absence by returning nothing;
 * `getUserOrFail()` reports it by throwing, and a throw here is still just an
 * absent user — never a 500.
 */
async function resolveUserOnDemand(auth: {
  getUser?(): unknown;
  getUserOrFail?(): unknown;
}): Promise<unknown> {
  for (const method of ['getUser', 'getUserOrFail'] as const) {
    const resolver = auth[method];
    if (typeof resolver !== 'function') continue;
    try {
      const resolved = await resolver.call(auth);
      if (resolved) return resolved;
    } catch {
      // Absent user, reported as 401 by the caller.
    }
  }
  return undefined;
}

/**
 * Default auth resolution.
 *
 * Reads `ctx.auth.user` — but *authenticates first* when the auth stack has
 * not run yet. With a lazily-resolving guard `ctx.auth.user` is simply
 * `undefined` until something calls `check()`/`authenticate()`, which is why
 * every app ended up bolting a global middleware onto a hardcoded
 * `/collaboration` prefix. Here `check()` is preferred because it reports
 * failure by returning `false` instead of throwing.
 *
 * Then, when `auth.user` is *still* empty, it asks the guard for the user
 * instead of assuming the guard would have left it lying around — see
 * {@link resolveUserOnDemand}. Both steps are needed: one auth stack fills
 * `user` as a side effect of `check()`, another only answers a direct
 * question, and this resolver exists precisely so no app has to know which
 * one it installed.
 *
 * Still fails closed. No user is a 401, an id that stringifies to nothing is
 * a 401 (an "empty" user must never reach `authorize`, where a blank id could
 * match a rule), and no path out of here is a 500.
 */
export const defaultResolveUser: NonNullable<CollabRoutesRuntime['resolveUser']> = async (ctx) => {
  const auth = ctx.auth as
    | {
        user?: unknown;
        isAuthenticated?: boolean;
        check?(): Promise<boolean>;
        authenticate?(): Promise<unknown>;
        getUser?(): unknown;
        getUserOrFail?(): unknown;
      }
    | undefined;

  if (auth && !auth.user) {
    try {
      if (typeof auth.check === 'function') {
        await auth.check();
      } else if (typeof auth.authenticate === 'function') {
        await auth.authenticate();
      }
    } catch {
      // A failed authentication is an absent user — reported as 401 below,
      // never as a 500.
    }
  }

  let user = auth?.user as { id?: unknown; name?: unknown } | undefined;
  if (auth && !user) {
    user = (await resolveUserOnDemand(auth)) as { id?: unknown; name?: unknown } | undefined;
  }

  const id = user?.id === undefined || user?.id === null ? '' : String(user.id).trim();
  if (!user || !id) {
    throw new CollabUnauthorizedError(
      'no authenticated user on context — protect these routes with your auth middleware or provide routes.resolveUser in config/collaboration.ts',
    );
  }
  return { id, name: (user.name as string | undefined) ?? null };
};

/* ──────────────────────── pre-issued tokens ──────────────────────── */

/** Who the credential is for, and on which document. */
export interface IssueCollaborationTokenInput {
  docName: string;
  /**
   * The caller, when the app already resolved it (a controller that has
   * `auth.user` in hand). Takes precedence over `ctx`.
   */
  user?: CollabRouteUser;
  /**
   * The request, when the lib should resolve the caller — with the same
   * resolver the routes use: `routes.resolveUser` from
   * `config/collaboration.ts`, else {@link defaultResolveUser}.
   */
  ctx?: CollabHttpContext;
}

/** Runtime overrides; every one of them defaults exactly as the routes do. */
export type IssueCollaborationTokenOptions = Omit<CollabRoutesRuntime, 'prefix' | 'middleware'> & {
  managerFallback?: () => Promise<CollabManagerLike>;
};

/**
 * Issues a document credential **outside** the token route.
 *
 * The problem it removes: `GET /collaboration/token` and the WebSocket are
 * serialized. The browser cannot open the socket until the token comes back,
 * so the first byte of the document is two round-trips away — and one of them
 * is an HTTP request to the same server that just rendered the page and
 * already knew everything the answer needed.
 *
 * Call this while rendering, hand the result to the page, and the client
 * opens the socket on mount:
 *
 * ```ts
 * // app/controllers/writing_controller.ts
 * import { issueCollaborationToken } from '@adonis-agora/collaboration'
 *
 * const docName = `researches/${research.id}/writing`
 * const collabToken = await issueCollaborationToken({ ctx, docName })
 * return ctx.inertia.render('writing', { docName, collabToken })
 * ```
 *
 * ```tsx
 * <CollaborationProvider initialTokens={{ [docName]: collabToken }}>
 * ```
 *
 * **It is the same token, checked the same way.** Engine resolution, `wsUrl`
 * and `authorize` all come from {@link issueFor} — the function the route
 * calls. A door that skipped the permission check because it was opened from
 * a controller instead of a request would not be a shortcut, it would be a
 * hole.
 *
 * Throws rather than returning a response, because there is no response here
 * to return: {@link CollabUnauthorizedError} with no caller,
 * {@link CollabForbiddenError} when `authorize` denies `canRead`. Let both
 * bubble in a page controller and the page fails to render, which is the
 * honest outcome — an editor rendered for someone who may not read the
 * document is worse than an error.
 *
 * The result carries `engine` and `wsUrl` alongside the token: a bare token
 * string is not enough for the client to build a transport, and asking it to
 * fetch the missing halves would put back the round-trip this removes.
 */
export async function issueCollaborationToken(
  input: IssueCollaborationTokenInput,
  options: IssueCollaborationTokenOptions = {},
): Promise<IssuedToken> {
  const { docName } = input;
  if (!docName || typeof docName !== 'string') {
    throw new TypeError('issueCollaborationToken: "docName" is required');
  }
  if (!input.user && !input.ctx) {
    throw new TypeError('issueCollaborationToken: pass either "user" or "ctx"');
  }

  const runtime = resolveRuntime(options, options.managerFallback);

  let user: CollabRouteUser | null = input.user ?? null;
  if (!user && input.ctx) {
    const appConfig = await readAppConfig();
    const resolveUser = options.resolveUser ?? appConfig.routes?.resolveUser ?? defaultResolveUser;
    // A resolver that throws CollabUnauthorizedError already says the right
    // thing; anything else is a genuine failure and stays a failure.
    user = (await resolveUser(input.ctx)) ?? null;
  }
  if (!user) {
    throw new CollabUnauthorizedError();
  }

  return issueFor(runtime, user, docName);
}
