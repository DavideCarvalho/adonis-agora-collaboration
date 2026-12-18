/**
 * Client side-channel for REST-backed collaboration metadata (comments,
 * versions, presence).
 *
 * The transport is injected structurally — `@adonisjs/transmit-client` and
 * `@adonisjs/socket/client` are never imported by this package. When no push
 * client is configured (or a subscribe call fails) the helper falls back to
 * HTTP polling; `realtime: false` turns automatic refreshes off entirely.
 */

import { useEffect, useRef } from 'react';

export type CollabRealtimeTransport = 'transmit' | 'socket';
/** Shared transport vocabulary with the server package. */
export type RealtimeTransport = CollabRealtimeTransport;
/** Shared resource vocabulary with the server package. */
export type RealtimeResource = 'comments' | 'versions' | 'presence';

export interface TransmitSubscriptionLike {
  create(): Promise<unknown> | unknown;
  onMessage(handler: (message: unknown) => void): (() => void) | undefined;
  delete(): Promise<unknown> | undefined;
}

export interface TransmitLike {
  subscription(channel: string): TransmitSubscriptionLike;
}

export interface SocketChannelLike {
  listen(event: string, handler: (data: unknown) => void): unknown;
  subscribe(): Promise<unknown> | unknown;
  unsubscribe?(): Promise<unknown> | unknown;
  stopListening?(event: string, handler?: (data: unknown) => void): unknown;
}

export interface SocketLike {
  channel(name: string): SocketChannelLike;
  connect?(): Promise<unknown> | unknown;
  disconnect?(): void;
  onStateChange?(handler: (state: string) => void): (() => void) | undefined;
}

export interface CollabTransmitRealtimeConfig {
  transport: 'transmit';
  transmit: TransmitLike;
  channel?: string | undefined;
  intervalMs?: number | undefined;
}

export interface CollabSocketRealtimeConfig {
  transport: 'socket';
  socket: SocketLike;
  channel?: string | undefined;
  intervalMs?: number | undefined;
}

export interface CollabPollRealtimeConfig {
  transport?: 'poll' | undefined;
  channel?: string | undefined;
  intervalMs?: number | undefined;
}

/** `realtime` prop of `<CollaborationProvider>`; `false` disables polling too. */
export type CollaborationClientRealtime =
  | CollabTransmitRealtimeConfig
  | CollabSocketRealtimeConfig
  | CollabPollRealtimeConfig;

export type CollabRealtimeResource = 'comments' | 'versions' | 'presence';

export interface CollabRealtimePayload {
  docName: string;
  resource: CollabRealtimeResource;
}

export const DEFAULT_COLLAB_REALTIME_CHANNEL = 'collaboration';
export const DEFAULT_COLLAB_POLL_INTERVAL_MS = 30_000;
export const COLLAB_REALTIME_CHANGED_EVENT = 'changed';

export interface NormalizedClientRealtime {
  mode: 'off' | 'poll' | 'transmit' | 'socket';
  transmit?: TransmitLike | undefined;
  socket?: SocketLike | undefined;
  channel: string;
  intervalMs: number;
}

export function normalizeClientRealtime(
  config: CollaborationClientRealtime | false | undefined,
): NormalizedClientRealtime {
  const defaults: NormalizedClientRealtime = {
    mode: 'poll',
    channel: DEFAULT_COLLAB_REALTIME_CHANNEL,
    intervalMs: DEFAULT_COLLAB_POLL_INTERVAL_MS,
  };
  if (config === false) return { ...defaults, mode: 'off' };
  if (config === undefined) return defaults;
  if (typeof config !== 'object' || config === null) return defaults;

  const channel = config.channel || DEFAULT_COLLAB_REALTIME_CHANNEL;
  const intervalMs = config.intervalMs ?? DEFAULT_COLLAB_POLL_INTERVAL_MS;
  if (config.transport === 'transmit') {
    if (!config.transmit) return { ...defaults, channel, intervalMs, mode: 'poll' };
    return { mode: 'transmit', transmit: config.transmit, channel, intervalMs };
  }
  if (config.transport === 'socket') {
    if (!config.socket) return { ...defaults, channel, intervalMs, mode: 'poll' };
    return { mode: 'socket', socket: config.socket, channel, intervalMs };
  }
  return { ...defaults, channel, intervalMs, mode: 'poll' };
}

interface HubEntry {
  onMessage: (data: unknown) => void;
  onFallback: () => void;
}

/* ─────────────────────────── transmit hub ─────────────────────────── */

const transmitHubs = new WeakMap<TransmitLike, Map<string, TransmitHub>>();

class TransmitHub {
  readonly entries = new Set<HubEntry>();
  #subscription: TransmitSubscriptionLike | undefined;
  #stopMessage: (() => void) | undefined;
  #disposed = new WeakSet<object>();
  #generation = 0;
  #state: 'idle' | 'starting' | 'active' = 'idle';

  constructor(
    private readonly transmit: TransmitLike,
    private readonly channel: string,
  ) {}

  add(entry: HubEntry): void {
    this.entries.add(entry);
    if (this.#state === 'idle') this.#start();
  }

  remove(entry: HubEntry): void {
    this.entries.delete(entry);
    if (this.entries.size === 0) this.#stop();
  }

  #start(): void {
    this.#state = 'starting';
    const generation = ++this.#generation;
    let subscription: TransmitSubscriptionLike;
    try {
      subscription = this.transmit.subscription(this.channel);
    } catch {
      this.#fail(generation);
      return;
    }
    this.#subscription = subscription;

    void Promise.resolve()
      .then(() => subscription.create())
      .then(() => {
        if (generation !== this.#generation || this.entries.size === 0) {
          this.#disposeSubscription(subscription);
          return;
        }
        try {
          const stop = subscription.onMessage((message) => {
            if (generation !== this.#generation) return;
            for (const entry of [...this.entries]) entry.onMessage(message);
          });
          if (typeof stop === 'function') this.#stopMessage = stop;
        } catch {
          this.#fail(generation);
          return;
        }
        if (generation !== this.#generation || this.entries.size === 0) {
          this.#disposeSubscription(subscription);
          return;
        }
        this.#state = 'active';
      })
      .catch(() => {
        if (generation !== this.#generation) return;
        this.#fail(generation);
      });
  }

  #disposeSubscription(subscription: TransmitSubscriptionLike): void {
    if (this.#disposed.has(subscription)) return;
    this.#disposed.add(subscription);
    try {
      void Promise.resolve(subscription.delete()).catch(() => {});
    } catch {
      // ignore cleanup failure
    }
  }

  #fail(generation: number): void {
    if (generation !== this.#generation) return;
    this.#state = 'idle';
    const subscription = this.#subscription;
    this.#subscription = undefined;
    this.#stopMessage = undefined;
    if (subscription) this.#disposeSubscription(subscription);
    for (const entry of [...this.entries]) entry.onFallback();
  }

  #stop(): void {
    this.#generation++;
    this.#state = 'idle';
    const subscription = this.#subscription;
    this.#subscription = undefined;
    try {
      this.#stopMessage?.();
    } catch {
      // ignore cleanup failure
    }
    this.#stopMessage = undefined;
    if (subscription) this.#disposeSubscription(subscription);
  }
}

function acquireTransmitHub(transmit: TransmitLike, channel: string, entry: HubEntry): () => void {
  let channels = transmitHubs.get(transmit);
  if (!channels) {
    channels = new Map();
    transmitHubs.set(transmit, channels);
  }
  let hub = channels.get(channel);
  if (!hub) {
    hub = new TransmitHub(transmit, channel);
    channels.set(channel, hub);
  }
  const activeHub = hub;
  activeHub.add(entry);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeHub.remove(entry);
    if (activeHub.entries.size === 0 && channels.get(channel) === activeHub) {
      channels.delete(channel);
    }
  };
}

/* ──────────────────────────── socket hub ──────────────────────────── */

const socketHubs = new WeakMap<SocketLike, Map<string, SocketHub>>();

class SocketHub {
  readonly entries = new Set<HubEntry>();
  #channel: SocketChannelLike | undefined;
  #handler: ((data: unknown) => void) | undefined;
  #generation = 0;
  #state: 'idle' | 'starting' | 'active' = 'idle';

  constructor(
    private readonly socket: SocketLike,
    private readonly channelName: string,
    private readonly eventName: string,
  ) {}

  add(entry: HubEntry): void {
    this.entries.add(entry);
    if (this.#state === 'idle') this.#start();
  }

  remove(entry: HubEntry): void {
    this.entries.delete(entry);
    if (this.entries.size === 0) this.#stop();
  }

  #start(): void {
    this.#state = 'starting';
    const generation = ++this.#generation;
    void Promise.resolve()
      .then(() => this.socket.connect?.())
      .then(() => {
        if (generation !== this.#generation || this.entries.size === 0) return;
        const channel = this.socket.channel(this.channelName);
        this.#channel = channel;
        const handler = (data: unknown) => {
          if (generation !== this.#generation) return;
          for (const entry of [...this.entries]) entry.onMessage(data);
        };
        this.#handler = handler;
        channel.listen(this.eventName, handler);
        return channel.subscribe();
      })
      .then(() => {
        if (generation !== this.#generation || this.entries.size === 0) {
          this.#disposeChannel();
          return;
        }
        this.#state = 'active';
      })
      .catch(() => {
        if (generation !== this.#generation) return;
        this.#disposeChannel();
        this.#fail(generation);
      });
  }

  #disposeChannel(): void {
    const channel = this.#channel;
    const handler = this.#handler;
    this.#channel = undefined;
    this.#handler = undefined;
    if (!channel) return;
    if (handler) {
      try {
        channel.stopListening?.(this.eventName, handler);
      } catch {
        // ignore cleanup failure
      }
    }
    try {
      void Promise.resolve(channel.unsubscribe?.()).catch(() => {});
    } catch {
      // ignore cleanup failure
    }
  }

  #fail(generation: number): void {
    if (generation !== this.#generation) return;
    this.#state = 'idle';
    for (const entry of [...this.entries]) entry.onFallback();
  }

  #stop(): void {
    this.#generation++;
    this.#state = 'idle';
    this.#disposeChannel();
  }
}

function acquireSocketHub(
  socket: SocketLike,
  channelName: string,
  eventName: string,
  entry: HubEntry,
): () => void {
  let channels = socketHubs.get(socket);
  if (!channels) {
    channels = new Map();
    socketHubs.set(socket, channels);
  }
  let hub = channels.get(channelName);
  if (!hub) {
    hub = new SocketHub(socket, channelName, eventName);
    channels.set(channelName, hub);
  }
  const activeHub = hub;
  activeHub.add(entry);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeHub.remove(entry);
    if (activeHub.entries.size === 0 && channels.get(channelName) === activeHub) {
      channels.delete(channelName);
    }
  };
}

/* ────────────────────────── realtime helper ───────────────────────── */

export interface CollabRealtimeOptions {
  docName: string;
  resource: CollabRealtimeResource | CollabRealtimeResource[];
  onChange: (payload: CollabRealtimePayload) => void;
  /** Provider-level injected realtime config. Omitted means HTTP polling. */
  realtime?: CollaborationClientRealtime | false | undefined;
  /** Channel override; defaults to config.channel or `collaboration`. */
  channel?: string | undefined;
  /** Polling/fallback interval override (ms); default 30000. */
  intervalMs?: number | undefined;
  /** Whether polling (and its fallback) is allowed. Default true; false disables polling. */
  poll?: boolean | undefined;
  /** False disables both push and polling. */
  enabled?: boolean | undefined;
}

function parsePayload(data: unknown): { docName?: unknown; resource?: unknown } | null {
  let value = data;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  return value as { docName?: unknown; resource?: unknown };
}

/**
 * Subscribes to side-channel notifications for one document/resource pair.
 * Returns an unsubscribe function. Push transport failures degrade to the
 * polling timer (unless `poll: false`), and subscriptions are shared by
 * reference count across components using the same transport and channel.
 */
export function createCollabRealtime(options: CollabRealtimeOptions): () => void {
  if (options.enabled === false) return () => {};
  const normalized = normalizeClientRealtime(options.realtime);
  if (normalized.mode === 'off') return () => {};

  const resources: CollabRealtimeResource[] = Array.isArray(options.resource)
    ? options.resource
    : [options.resource];
  const channel = options.channel || normalized.channel;
  const intervalMs = options.intervalMs ?? normalized.intervalMs;
  const pollAllowed = options.poll !== false;

  let stopped = false;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let releasePush: (() => void) | undefined;

  const matches = (data: unknown): CollabRealtimePayload | null => {
    const payload = parsePayload(data);
    if (!payload) return null;
    if (payload.docName !== options.docName) return null;
    if (typeof payload.resource !== 'string') return null;
    if (!resources.includes(payload.resource as CollabRealtimeResource)) return null;
    return { docName: options.docName, resource: payload.resource as CollabRealtimeResource };
  };

  const emit = (payload: CollabRealtimePayload): void => {
    if (stopped) return;
    try {
      options.onChange(payload);
    } catch {
      // A subscriber callback must not break the transport loop.
    }
  };

  const stopPolling = (): void => {
    if (!pollTimer) return;
    clearInterval(pollTimer);
    pollTimer = undefined;
  };

  const startPolling = (): void => {
    if (stopped || !pollAllowed || pollTimer || intervalMs <= 0) return;
    pollTimer = setInterval(() => {
      emit({ docName: options.docName, resource: resources[0] ?? 'comments' });
    }, intervalMs);
  };

  const onMessage = (data: unknown): void => {
    const payload = matches(data);
    if (payload) emit(payload);
  };

  if (normalized.mode === 'transmit' && normalized.transmit) {
    releasePush = acquireTransmitHub(normalized.transmit, channel, {
      onMessage,
      onFallback: startPolling,
    });
  } else if (normalized.mode === 'socket' && normalized.socket) {
    releasePush = acquireSocketHub(normalized.socket, channel, COLLAB_REALTIME_CHANGED_EVENT, {
      onMessage,
      onFallback: startPolling,
    });
  } else {
    startPolling();
  }

  return () => {
    if (stopped) return;
    stopped = true;
    stopPolling();
    releasePush?.();
    releasePush = undefined;
  };
}

export interface UseCollabRealtimeOptions {
  docName: string;
  resource: CollabRealtimeResource | CollabRealtimeResource[];
  onChange: (payload: CollabRealtimePayload) => void;
  realtime?: CollaborationClientRealtime | false | undefined;
  channel?: string | undefined;
  intervalMs?: number | undefined;
  poll?: boolean | undefined;
  enabled?: boolean | undefined;
}

/** React binding for {@link createCollabRealtime}; cleans up on unmount. */
export function useCollabRealtime(options: UseCollabRealtimeOptions): void {
  const onChangeRef = useRef(options.onChange);
  onChangeRef.current = options.onChange;

  const { docName, resource, realtime, poll, enabled } = options;
  const mode =
    realtime === false ? 'off' : realtime === undefined ? 'poll' : (realtime.transport ?? 'poll');
  const transmit =
    realtime && typeof realtime === 'object' && realtime.transport === 'transmit'
      ? realtime.transmit
      : undefined;
  const socket =
    realtime && typeof realtime === 'object' && realtime.transport === 'socket'
      ? realtime.socket
      : undefined;
  const configChannel = realtime && typeof realtime === 'object' ? realtime.channel : undefined;
  const configInterval = realtime && typeof realtime === 'object' ? realtime.intervalMs : undefined;
  const channel = options.channel ?? configChannel;
  const intervalMs = options.intervalMs ?? configInterval;
  const resourceKey = Array.isArray(resource) ? resource.join(',') : resource;

  useEffect(() => {
    if (enabled === false || mode === 'off') return;
    const resources = resourceKey.split(',') as CollabRealtimeResource[];
    const realtimeConfig: CollaborationClientRealtime | false =
      mode === 'transmit' && transmit
        ? {
            transport: 'transmit',
            transmit,
            ...(channel !== undefined ? { channel } : {}),
            ...(intervalMs !== undefined ? { intervalMs } : {}),
          }
        : mode === 'socket' && socket
          ? {
              transport: 'socket',
              socket,
              ...(channel !== undefined ? { channel } : {}),
              ...(intervalMs !== undefined ? { intervalMs } : {}),
            }
          : {
              transport: 'poll',
              ...(channel !== undefined ? { channel } : {}),
              ...(intervalMs !== undefined ? { intervalMs } : {}),
            };
    return createCollabRealtime({
      docName,
      resource: resources,
      realtime: realtimeConfig,
      ...(intervalMs !== undefined ? { intervalMs } : {}),
      ...(poll !== undefined ? { poll } : {}),
      ...(enabled !== undefined ? { enabled } : {}),
      onChange: (payload) => onChangeRef.current(payload),
    });
  }, [enabled, docName, poll, mode, transmit, socket, channel, intervalMs, resourceKey]);
}
