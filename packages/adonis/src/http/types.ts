import type { AuthorizeFn } from '../auth/token.js';
import type { RealtimePayload } from '../realtime.js';
import type { CollabPermission } from '../types.js';

/**
 * Minimal HttpContext contract consumed by the built-in route handlers.
 * Intentionally structural — keeps the package decoupled from the full
 * @adonisjs/core/http surface across versions.
 */
export interface CollabHttpContext {
  /** Route params (`/comments/:id`). On Adonis they live here; `request.params` is a method. */
  params?: Record<string, unknown>;
  request: {
    qs(): Record<string, unknown>;
    body(): Record<string, unknown>;
    /**
     * The buffered body. Adonis returns a `string | null` and only for types its body parser
     * reads — never `application/octet-stream` — so binary routes read `request` instead.
     */
    raw(): unknown;
    /** The underlying Node request, unread when no body parser claimed the content type. */
    request?: AsyncIterable<unknown> & { readableEnded?: boolean };
    header(name: string): string | undefined;
  };
  response: {
    status(code: number): { json(payload: unknown): unknown };
    json(payload: unknown): unknown;
    send(payload: unknown): unknown;
    noContent(): unknown;
    header(name: string, value: string): unknown;
  };
  /**
   * Present when @adonisjs/auth (or a compatible stack) is installed.
   *
   * `user` is only populated once the guard actually ran, so the default
   * resolver calls `check()` (or `authenticate()`) itself before reading it —
   * and then falls back to `getUser()`/`getUserOrFail()`, because a guard may
   * resolve the user on demand and never populate `user` at all (authkit).
   */
  auth?: {
    user?: unknown;
    isAuthenticated?: boolean;
    check?(): Promise<boolean>;
    authenticate?(): Promise<unknown>;
    /** On-demand resolution; absence is reported by returning nothing. */
    getUser?(): unknown;
    /** On-demand resolution; absence is reported by throwing. */
    getUserOrFail?(): unknown;
  };
}

/** Authenticated user resolved by the token endpoint. */
export interface CollabRouteUser {
  id: string;
  name?: string | null;
}

/** User resolver — pluggable via config or manual route mode. */
export type ResolveUserFn = (
  ctx: CollabHttpContext,
) => Promise<CollabRouteUser | null> | CollabRouteUser | null;

/** Internal error signaling a 401 without leaking details. */
export class CollabUnauthorizedError extends Error {
  constructor(message = 'unauthenticated') {
    super(message);
    this.name = 'CollabUnauthorizedError';
  }
}

/**
 * CollaborationManager surface consumed by the built-in routes.
 * Structural: accepts the real manager and test fakes alike.
 */
export interface CollabManagerLike {
  /** Per-document engine resolution (used by the token endpoint). */
  engineFor?(options: { docName: string }): Promise<string>;
  /**
   * The app's permission rule, resolved exactly as the WebSocket handshake
   * resolves it (declared document first, then the global rule, then deny).
   * The routes fall back to this when no explicit `authorize` option is
   * given — which is what makes manual registration enforce the same rule
   * the provider does.
   */
  authorize?(
    ctx: { userId: string; user?: { name?: string; avatarUrl?: string | null } },
    docName: string,
  ): Promise<CollabPermission>;
  /**
   * The key this app signs collaboration tokens with — the same one the
   * WebSocket handshake verifies against.
   *
   * Asked of the manager for the same reason `authorize` is: both ends of the
   * credential have to resolve it identically, and a route that resolved it
   * on its own would eventually sign with a key the driver does not accept —
   * which shows up as every handshake failing, with nothing in the logs
   * naming the cause.
   */
  tokenSecret?(): Promise<string>;
  /**
   * Optional side-channel notification hook. The real manager publishes on the
   * configured realtime transport when one is installed; fakes may omit it.
   */
  notify?(payload: RealtimePayload): boolean | undefined;
  getDocumentState(options: { docName: string }): Promise<Uint8Array>;
  createVersion(options: {
    docName: string;
    createdBy: string | null;
    label?: string | null;
  }): Promise<unknown>;
  listVersions(options: {
    docName: string;
    page?: number;
    size?: number;
    order?: 'asc' | 'desc';
  }): Promise<unknown[]>;
  /** Sets (or clears, with `null`) a version's label; `null` when not found. */
  renameVersion?(options: {
    docName: string;
    versionId: string;
    label: string | null;
  }): Promise<unknown>;
  /** How many versions the document has — the `total` of a version listing. */
  countVersions(options: { docName: string }): Promise<number>;
  restoreVersion(options: {
    docName: string;
    versionId: string;
    restoredBy: string | null;
  }): Promise<void>;
  persistDocument?(options: { docName: string; state: Uint8Array }): Promise<void>;
  /** What storage holds for the document (empty when nothing is stored). */
  getStoredDocumentState?(options: { docName: string }): Promise<Uint8Array>;
  comments: {
    list(
      docName: string,
      space?: string,
      page?: { page?: number; size?: number; order?: 'asc' | 'desc' },
    ): Promise<unknown[]>;
    /** How many comments the document has (in `space`, when given). */
    count(docName: string, space?: string): Promise<number>;
    get(docName: string, commentId: string): Promise<unknown>;
    create(docName: string, comment: Record<string, unknown>): Promise<unknown>;
    resolve(docName: string, commentId: string, resolved: boolean): Promise<unknown>;
    remove(docName: string, commentId: string): Promise<boolean>;
  };
}

/**
 * Runtime pieces resolved once and captured by the route handlers.
 * The provider fills these from config; manual mode may omit any and the
 * lib falls back to reading `config/collaboration.ts` at request time.
 */
export interface CollabRoutesRuntime {
  prefix?: string;
  middleware?: unknown[];
  resolveUser?: ResolveUserFn;
  /** Enforced on token issue — the permission seam must hold on REST too. */
  authorize?: AuthorizeFn;
  /** Manager accessor; defaults to the booted container singleton. */
  manager?: CollabManagerLike | (() => Promise<CollabManagerLike> | CollabManagerLike);
  /**
   * Optional side-channel notifier. The provider wires this from config;
   * manual mode falls back to `manager.notify` and then to lazily building
   * the broadcaster from `config/collaboration.ts` and the app container.
   */
  notify?: (payload: RealtimePayload) => void | Promise<void>;
  engine?: string;
  /** WS path of the embedded Hocuspocus server (default '/collaboration'). */
  path?: string;
  partykit?: { roomHost?: string; jwtSecret?: string; workerSecret?: string; party?: string };
}
