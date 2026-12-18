/**
 * Realtime side-channel for collaboration metadata (comments, versions, presence).
 *
 * The CRDT document itself keeps syncing over the driver's WebSocket; this
 * channel only carries a value-free notification (`docName` + `resource`) so
 * REST-backed hooks can refresh when something changed.
 *
 * Two optional peers are supported and loaded lazily:
 *
 * - `transmit` — `@adonisjs/transmit` (server-sent events);
 * - `socket` — `@adonisjs/socket` (WebSocket channels).
 *
 * When no transport is configured, the selected peer is unavailable, or a
 * publish fails, the library degrades to HTTP polling and never lets the push
 * failure break a REST write.
 */

import { reportCollaborationWarning } from './observability.js';

export type RealtimeTransport = 'transmit' | 'socket';
export type RealtimeTransportChoice = RealtimeTransport | 'poll';
export type RealtimeResource = 'comments' | 'versions' | 'presence';

/** Value-free notification payload. Never contains comment bodies or document state. */
export interface RealtimePayload {
  docName: string;
  resource: RealtimeResource;
}

export interface RealtimeConfigObject {
  /** Which push transport to use. `'poll'` or `false` disables push updates. */
  transport?: RealtimeTransportChoice | false;
  /** Shared channel name. Default `collaboration`. */
  channel?: string;
  /** Polling interval (ms) announced to clients. Default 30000. */
  intervalMs?: number;
  /** Socket only: middleware applied to the library's channel subscription. */
  middleware?: unknown[];
}

export type RealtimeConfig = boolean | RealtimeTransportChoice | RealtimeConfigObject;

export interface NormalizedRealtime {
  /** `null` means HTTP polling only (no push transport). */
  transport: RealtimeTransport | null;
  channel: string;
  intervalMs: number;
  middleware: unknown[];
}

export const DEFAULT_REALTIME_CHANNEL = 'collaboration';
export const DEFAULT_POLL_INTERVAL_MS = 30_000;
export const REALTIME_CHANGED_EVENT = 'changed';

const SOCKET_PACKAGE = '@adonisjs/socket';
const TRANSMIT_SERVICE = '@adonisjs/transmit/services/main';

/**
 * Normalizes every accepted `realtime` shape:
 *
 * - `undefined` / `false` / `'poll'` → polling (no push transport);
 * - `true` → `'transmit'`;
 * - `'transmit'` / `'socket'` → that peer;
 * - `{ transport, channel, intervalMs, middleware }` → the object's values.
 */
export function normalizeRealtime(config: RealtimeConfig | undefined): NormalizedRealtime {
  const defaults: NormalizedRealtime = {
    transport: null,
    channel: DEFAULT_REALTIME_CHANNEL,
    intervalMs: DEFAULT_POLL_INTERVAL_MS,
    middleware: [],
  };
  if (config === undefined || config === false || config === 'poll') return defaults;
  if (config === true) return { ...defaults, transport: 'transmit' };
  if (typeof config === 'string') {
    return config === 'transmit' || config === 'socket'
      ? { ...defaults, transport: config }
      : defaults;
  }
  if (typeof config === 'object' && config !== null) {
    const transport =
      config.transport === 'transmit' || config.transport === 'socket' ? config.transport : null;
    return {
      transport,
      channel: config.channel || DEFAULT_REALTIME_CHANNEL,
      intervalMs: config.intervalMs ?? DEFAULT_POLL_INTERVAL_MS,
      middleware: config.middleware ?? [],
    };
  }
  return defaults;
}

export interface TransmitServiceLike {
  broadcast(channel: string, payload: RealtimePayload): void;
}

export interface SocketServiceLike {
  to(channel: string): { emit(event: string, data: unknown): unknown };
}

export interface SocketRouterLike {
  register(channel: unknown): void;
  list(): Array<{ pattern: string }>;
}

export type SocketBaseChannel = new (...args: never[]) => object;

export interface SocketRealtimeDeps {
  socket: SocketServiceLike;
  router?: SocketRouterLike;
  BaseChannel?: SocketBaseChannel;
}

export interface ContainerLike {
  hasBinding?(name: string): boolean;
  make(name: string): Promise<unknown>;
}

export interface RealtimeDeps {
  logger?: { warn(message: string): void };
  /** Container used to resolve `socket`, `socket.router` and `@adonisjs/socket`'s `BaseChannel`. */
  container?: ContainerLike;
  /** Override the transmit service loader (tests). */
  loadTransmit?: () => Promise<TransmitServiceLike>;
  /** Override socket resolution (tests). */
  loadSocket?: () => Promise<SocketRealtimeDeps>;
}

export interface RealtimeBroadcaster {
  readonly transport: RealtimeTransport;
  readonly channel: string;
  publish(payload: RealtimePayload): void;
}

function warn(deps: RealtimeDeps, message: string): void {
  const full = `[@adonis-agora/collaboration] ${message}`;
  if (deps.logger?.warn) {
    try {
      deps.logger.warn(full);
      return;
    } catch {
      // A broken logger must not escalate a warning into a failure.
    }
  }
  reportCollaborationWarning({}, message);
}

function warnOnce(deps: RealtimeDeps, message: string): () => void {
  let warned = false;
  return () => {
    if (warned) return;
    warned = true;
    warn(deps, message);
  };
}

/** Loads `@adonisjs/transmit`'s singleton service. Fails when the package is not installed. */
export async function loadTransmitService(): Promise<TransmitServiceLike> {
  type TransmitModule = { default?: TransmitServiceLike } & Partial<TransmitServiceLike>;
  let module: TransmitModule;
  try {
    module = (await import(TRANSMIT_SERVICE)) as TransmitModule;
  } catch {
    throw new Error('@adonisjs/transmit is not installed or configured');
  }
  if (module.default && typeof module.default.broadcast === 'function') return module.default;
  if (typeof module.broadcast === 'function') return module as TransmitServiceLike;
  throw new Error('@adonisjs/transmit service is not configured');
}

/**
 * Registers the collaboration channel class in a socket channel router, unless a channel with the
 * same pattern is already registered (e.g. an app's generated channel or a second runtime). The
 * class directly extends `@adonisjs/socket`'s `BaseChannel`, which the router requires.
 */
export function ensureSocketChannel(
  router: SocketRouterLike,
  BaseChannel: SocketBaseChannel,
  channelPattern: string,
  middleware: unknown[] = [],
): boolean {
  let existing: Array<{ pattern: string }> = [];
  try {
    existing = router.list?.() ?? [];
  } catch {
    existing = [];
  }
  if (existing.some((channel) => channel.pattern === channelPattern)) return false;

  class CollaborationRealtimeChannel extends BaseChannel {
    static pattern = channelPattern;
    static middlewares = middleware;
  }
  Object.defineProperty(CollaborationRealtimeChannel, 'name', {
    value: 'CollaborationRealtimeChannel',
  });
  router.register(CollaborationRealtimeChannel);
  return true;
}

async function loadSocketFromContainer(container: ContainerLike): Promise<SocketRealtimeDeps> {
  if (
    typeof container.hasBinding === 'function' &&
    (!container.hasBinding('socket') || !container.hasBinding('socket.router'))
  ) {
    throw new Error('@adonisjs/socket is not installed or its provider is not registered');
  }
  const socket = (await container.make('socket')) as SocketServiceLike;
  const router = (await container.make('socket.router')) as SocketRouterLike;
  let module: { BaseChannel?: SocketBaseChannel };
  try {
    module = (await import(SOCKET_PACKAGE)) as { BaseChannel?: SocketBaseChannel };
  } catch {
    throw new Error('@adonisjs/socket is not installed or configured');
  }
  if (typeof module.BaseChannel !== 'function') {
    throw new Error('@adonisjs/socket does not export BaseChannel');
  }
  return { socket, router, BaseChannel: module.BaseChannel };
}

function payloadOf(payload: RealtimePayload): RealtimePayload {
  return { docName: payload.docName, resource: payload.resource };
}

/**
 * Builds a broadcaster for the configured transport. Returns `null` for polling, and warns once
 * (through `deps.logger` or the package warning sink) and returns `null` when the selected peer is
 * unavailable, so callers can keep polling without crashing.
 */
export async function createRealtimeBroadcaster(
  normalized: NormalizedRealtime,
  deps: RealtimeDeps = {},
): Promise<RealtimeBroadcaster | null> {
  const { transport, channel } = normalized;
  if (!transport) return null;
  try {
    if (transport === 'transmit') {
      const service = await (deps.loadTransmit ?? loadTransmitService)();
      const publishWarn = warnOnce(
        deps,
        `realtime transport "transmit" failed to publish; writes continue without push`,
      );
      return {
        transport,
        channel,
        publish(payload) {
          try {
            service.broadcast(channel, payloadOf(payload));
          } catch {
            publishWarn();
          }
        },
      };
    }

    const socketDeps = deps.loadSocket
      ? await deps.loadSocket()
      : deps.container
        ? await loadSocketFromContainer(deps.container)
        : (() => {
            throw new Error('@adonisjs/socket is not installed or its provider is not registered');
          })();
    if (socketDeps.router && socketDeps.BaseChannel) {
      ensureSocketChannel(
        socketDeps.router,
        socketDeps.BaseChannel,
        channel,
        normalized.middleware,
      );
    }
    const { socket } = socketDeps;
    if (!socket || typeof socket.to !== 'function') {
      throw new Error('@adonisjs/socket service is not configured');
    }
    const publishWarn = warnOnce(
      deps,
      `realtime transport "socket" failed to publish; writes continue without push`,
    );
    return {
      transport,
      channel,
      publish(payload) {
        try {
          socket.to(channel).emit(REALTIME_CHANGED_EVENT, payloadOf(payload));
        } catch {
          publishWarn();
        }
      },
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    warn(
      deps,
      `realtime transport "${transport}" is unavailable (${reason}); falling back to polling`,
    );
    return null;
  }
}
