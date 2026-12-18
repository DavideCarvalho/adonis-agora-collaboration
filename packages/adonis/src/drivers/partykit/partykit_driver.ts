import * as Y from 'yjs';
import { partyKitServerKey } from '../../auth/partykit_keys.js';
import { signCollabToken } from '../../auth/token.js';
import type { CollaborationDriver, PartyKitDriverOptions } from '../../driver.js';
import { countVersionsIn, renameVersionIn } from '../../storage/shared.js';
import type {
  CollabDiffSummary,
  CollaborationStorage,
  CollabVersion,
  ListPageOptions,
} from '../../types.js';
import { createVersionMetadata, seqVersions } from '../../versioning.js';
import { loadTiptapTransformer } from '../lazy_deps.js';
import { lineDiff, resolveStorage, tiptapJsonToText } from '../shared.js';

/**
 * PartyKit driver (edge sync).
 *
 * Unlike the Yjs/Automerge drivers, the transport is NOT attached to the
 * Adonis HTTP server: PartyKit runs as a standalone Worker (Cloudflare
 * Durable Objects) on its own origin and browsers connect to it directly.
 * This driver is the worker's HTTP client — `attach()` is an intentional
 * no-op.
 *
 * Responsibilities:
 *  - `getDocumentState`/`getDocumentText`: GET the worker's `onRequest`;
 *  - `restoreVersion`: POST the binary update to the live doc (edge broadcast);
 *  - version control + comments: stay in Adonis (injected storage),
 *    fetching the current room state over HTTP before snapshotting.
 *
 * The worker template (`stubs/partykit/worker/`) is published by
 * `collaboration:init --engine=partykit`.
 */

/** Identity the driver signs its own worker calls with (not a user of the app). */
export const PARTYKIT_SERVER_IDENTITY = 'adonis-server';

/**
 * Hint appended to a 401 from the worker. The usual cause is not a bad secret
 * but a worker deployed from an older template: since the read-only fix the
 * driver signs with a key derived from `jwtSecret`, which an old worker does
 * not know about.
 */
const OUTDATED_WORKER_HINT =
  ' — the worker rejected the server credential. Either COLLAB_JWT_SECRET on the worker differs from ' +
  'config.partykit.jwtSecret, or the worker was generated from an older template: regenerate it with ' +
  '`node ace collaboration:init --engine=partykit` (overwrite partykit-worker/party.ts) and run `npx partykit deploy`.';

/** Typed error for non-2xx worker responses. */
export class PartyKitRoomError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
    public readonly docName: string,
  ) {
    super(
      `PartyKit room "${docName}" responded ${status}: ${body}${status === 401 ? OUTDATED_WORKER_HINT : ''}`,
    );
    this.name = 'PartyKitRoomError';
  }
}

export class PartyKitDriver implements CollaborationDriver {
  readonly engine = 'partykit';

  private readonly options: PartyKitDriverOptions;
  private readonly storage: CollaborationStorage;

  constructor(options: PartyKitDriverOptions) {
    this.options = options;
    this.storage = resolveStorage(options.storage);
  }

  /** Validates the partykit config (throws a clear message when absent). */
  private partyConfig() {
    const pk = this.options.partykit;
    if (!pk?.roomHost) {
      throw new Error(
        "[@adonis-agora/collaboration] engine 'partykit' requires config.partykit.roomHost " +
          '(the deployment host, e.g. my-app.partykit.dev)',
      );
    }
    return pk;
  }

  /** Room HTTP endpoint URL on the worker. */
  private roomUrl(docName: string): string {
    const pk = this.partyConfig();
    const host = pk.roomHost.replace(/^https?:\/\//, '');
    const scheme = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
    return `${scheme}://${host}/parties/${pk.party ?? 'main'}/${encodeURIComponent(docName)}`;
  }

  /**
   * Authenticated HTTP call to the worker's `onRequest`.
   *
   * The worker answers 401 to anything without a JWT bound to the room and
   * signed with the **server key** — derived from `jwtSecret`, but not equal
   * to it (see `auth/partykit_keys.ts`). Browser tokens are signed with
   * `jwtSecret` itself, so no user's token — whatever its `userId` — can call
   * the worker's HTTP API and push an update into a room.
   */
  private async roomRequest(
    docName: string,
    init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: Uint8Array },
  ): Promise<Response> {
    const pk = this.partyConfig();
    if (!pk.jwtSecret) {
      throw new Error(
        "[@adonis-agora/collaboration] engine 'partykit' requires config.partykit.jwtSecret " +
          '(the same COLLAB_JWT_SECRET the worker verifies with) to call the worker',
      );
    }
    const token = signCollabToken(
      { userId: PARTYKIT_SERVER_IDENTITY, docName },
      partyKitServerKey(pk.jwtSecret),
    );
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), pk.fetchTimeoutMs ?? 10_000);
    try {
      const requestInit: RequestInit = {
        method: init.method,
        headers: { ...init.headers, authorization: `Bearer ${token}` },
        signal: controller.signal,
      };
      if (init.body) {
        requestInit.body = init.body as unknown as NonNullable<RequestInit['body']>;
      }
      return await fetch(this.roomUrl(docName), requestInit);
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Intentional no-op: the WebSocket lives in the PartyKit worker, not the
   * Node server. Kept on the interface for provider lifecycle compatibility
   * (which calls attach during ready()).
   */
  async attach(_server: import('node:http').Server): Promise<void> {
    void _server;
  }

  async getDocumentState(docName: string): Promise<Uint8Array> {
    const response = await this.roomRequest(docName, {
      method: 'GET',
      headers: { 'x-collab-return': 'update' },
    });
    if (!response.ok) {
      throw new PartyKitRoomError(response.status, await response.text(), docName);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async getDocumentText(docName: string): Promise<string> {
    const response = await this.roomRequest(docName, {
      method: 'GET',
      headers: { 'x-collab-return': 'text' },
    });
    if (!response.ok) {
      throw new PartyKitRoomError(response.status, await response.text(), docName);
    }
    return response.text();
  }

  async createVersion(
    docName: string,
    createdBy: string | null,
    label: string | null,
  ): Promise<CollabVersion> {
    // Snapshots the current edge room state into the local storage.
    const state = await this.getDocumentState(docName);
    const existing = await this.storage.listVersions(docName);
    const version = createVersionMetadata(createdBy, label, seqVersions(existing));
    await this.storage.saveVersion(docName, version, state);
    return version;
  }

  async listVersions(docName: string, page?: ListPageOptions): Promise<CollabVersion[]> {
    return this.storage.listVersions(docName, page);
  }

  renameVersion(
    docName: string,
    versionId: string,
    label: string | null,
  ): Promise<CollabVersion | null> {
    return renameVersionIn(this.storage, docName, versionId, label);
  }

  countVersions(docName: string): Promise<number> {
    return countVersionsIn(this.storage, docName);
  }

  async restoreVersion(
    docName: string,
    versionId: string,
    restoredBy: string | null,
  ): Promise<void> {
    void restoredBy;
    const snapshot = await this.getVersionState(docName, versionId);

    // POSTs the full snapshot: the worker applies the update to the live
    // doc (idempotent CRDT merge) and the protocol fans out to clients.
    const response = await this.roomRequest(docName, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: snapshot,
    });
    if (!response.ok) {
      throw new PartyKitRoomError(response.status, await response.text(), docName);
    }
    await this.storage.saveDocument(docName, snapshot);
  }

  /**
   * Binary state stored for a version. Local storage answers it, not the
   * worker: the edge room only holds the present, the history is Adonis's.
   */
  async getVersionState(docName: string, versionId: string): Promise<Uint8Array> {
    const persisted = await this.storage.loadVersionSnapshot(docName, versionId);
    if (!persisted) throw new Error(`Version ${versionId} not found`);
    return persisted;
  }

  async diffVersions(docName: string, aId: string, bId: string): Promise<CollabDiffSummary> {
    const [aBytes, bBytes] = await Promise.all([
      this.getVersionState(docName, aId),
      this.getVersionState(docName, bId),
    ]);
    const TiptapTransformer = await loadTiptapTransformer();

    const textOf = (bytes: Uint8Array): string => {
      try {
        const doc = new Y.Doc();
        Y.applyUpdate(doc, bytes);
        const json = TiptapTransformer.fromYdoc(doc) as unknown as Record<string, unknown>;
        const defaultDoc = (json as { default?: Record<string, unknown> }).default ?? json;
        return tiptapJsonToText(defaultDoc);
      } catch {
        return '';
      }
    };

    return lineDiff(textOf(aBytes), textOf(bBytes));
  }

  async close(): Promise<void> {
    // No local resources: no WS server, timers or open connections.
  }
}
