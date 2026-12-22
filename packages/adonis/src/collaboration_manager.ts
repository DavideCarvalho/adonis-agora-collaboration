import { Redis } from 'ioredis';
import { resolveTokenSecret } from './auth/secret.js';
import {
  type CollaborationAppConfig,
  type CollaborationAppConfigFor,
  defineConfig,
  managerConfigFrom,
} from './define_config.js';
import type { CollabDocumentSeed } from './documents.js';
import { documentPatternParams, matchDocumentPattern } from './documents.js';
import type { CollaborationDriver, CompactionResult, SelfHostedDriverOptions } from './driver.js';
import { supportsCompaction, supportsLiveDocuments } from './driver.js';
import { AutomergeDriver } from './drivers/automerge/automerge_driver.js';
import { PartyKitDriver } from './drivers/partykit/partykit_driver.js';
import { resolveStorage } from './drivers/shared.js';
import { YjsDriver } from './drivers/yjs/yjs_driver.js';
import { publishDocumentStored, reportCollaborationWarning } from './observability.js';
import { CommentService } from './services/comment_service.js';
import {
  type PresenceMember,
  PresenceService,
  type PresenceStore,
  RedisPresenceStore,
} from './services/presence_service.js';
import { lucidStorageOf } from './storage/lucid_storage.js';
import { toDateOrNull } from './storage/shared.js';
import type {
  CollabConnectionContext,
  CollabDiffSummary,
  CollaborationConfig,
  CollaborationEngine,
  CollabPermission,
  CollabVersion,
  ListOrder,
  ListPageOptions,
  LiveDocumentResult,
  PruneVersionsOptions,
} from './types.js';

/** What a provider-backed or direct reload hands the manager before any swap. */
export interface CollaborationResolvedConfig {
  /** App-level config as exported by `config/collaboration.ts` (defined/validated). */
  appConfig: CollaborationAppConfig;
  /** Manager-level config derived from {@link appConfig}. */
  managerConfig: CollaborationConfig;
  /** Presence store for the new config; undefined when `redisUrl` is absent. */
  presenceStore?: PresenceStore;
}

/**
 * How a provider-bound manager re-resolves its config and its presence store on
 * {@link CollaborationManager.reload}. A hand-built manager (no provider) reloads a passed config
 * directly.
 */
export interface CollaborationManagerConfigHooks {
  resolve: (input?: CollaborationAppConfig) => Promise<CollaborationResolvedConfig>;
  /** Called only after the next config and its resources were swapped in successfully. */
  applied?: (appConfig: CollaborationAppConfig, presenceStore?: PresenceStore) => void;
}

/**
 * Library facade. Each document resolves to an engine (per-doc via
 * `config.engineFor`, default `config.engine`) and a driver instance per
 * engine is built lazily on first use. Self-hosted drivers attach their
 * WebSocket to the HTTP server the first time a document uses them.
 */
/**
 * A pattern without a `:segment` matches exactly one document — almost never
 * what a `documents` entry means. Say so once, at boot, with the fix.
 */
function warnAboutSingleDocumentPatterns(documents: CollaborationConfig['documents']): void {
  for (const pattern of Object.keys(documents ?? {})) {
    if (documentPatternParams(pattern).length > 0) continue;
    reportCollaborationWarning(
      { pattern },
      `document pattern "${pattern}" has no ":param" segment, so it matches exactly one document ` +
        `named "${pattern}" — not "${pattern}/<id>". If it is a collection, declare ` +
        `"${pattern}/:id" or use defineCollection("${pattern}", …).`,
    );
  }
}

export class CollaborationManager {
  private config: CollaborationConfig;
  private tokenSecretPromise: Promise<string> | undefined;
  private readonly drivers = new Map<CollaborationEngine, CollaborationDriver>();
  private server?: import('node:http').Server;
  comments: CommentService;
  presence?: PresenceService;
  /** The store behind {@link presence}, kept to compare on reload. */
  private presenceStore: PresenceStore | undefined;
  /** Provider-supplied reload hooks (undefined for a hand-built manager). */
  private readonly configHooks: CollaborationManagerConfigHooks | undefined;
  /** Serializes overlapping reloads so an older one cannot replace a newer one. */
  private reloadQueue: Promise<void> = Promise.resolve();

  constructor(
    config: CollaborationConfig,
    presenceStore?: PresenceStore,
    configHooks?: CollaborationManagerConfigHooks,
  ) {
    this.config = config;
    this.configHooks = configHooks;
    this.presenceStore = presenceStore;
    warnAboutSingleDocumentPatterns(config.documents);
    this.comments = new CommentService(resolveStorage(config.storage));
    if (presenceStore) {
      this.presence = new PresenceService(presenceStore);
    }
    // Default engine is materialized eagerly so `engine` and boot-time attach
    // behave exactly as before.
    this.#driverFor(config.engine ?? 'yjs');
  }

  /**
   * Reload the collaboration configuration in place, keeping this same manager instance (the
   * `@adonis-agora/collaboration/services/main` singleton and anything holding it keep working).
   *
   * - Without arguments: re-resolves `config/collaboration.ts`, including a `configProvider`
   *   from `@adonisjs/core` (a config server / `@adonis-agora/config`). Needs the provider,
   *   which owns the raw source.
   * - With a config: validates and applies that config directly (also accepts a configProvider
   *   when the provider is booted).
   *
   * Validation runs through `defineConfig` and the library's checks before anything is built;
   * storage, presence, comments and the config-dependent drivers are rebuilt before the swap, so
   * a resolution/validation/build failure throws and the previous configuration keeps serving on
   * the same instances. Only affected drivers are rebuilt (an authorize/tokenSecret/documents
   * change keeps the live driver and its sockets); rebuilding a driver closes its previous
   * connections so clients reconnect with the new config. Boot-only wiring (`path` and the
   * provider's `routes`) refuses changes and needs a restart.
   */
  reload(nextConfig?: CollaborationAppConfig): Promise<CollaborationAppConfig> {
    const run = this.reloadQueue.then(
      () => this.#performReload(nextConfig),
      () => this.#performReload(nextConfig),
    );
    this.reloadQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async #resolveReload(nextInput?: CollaborationAppConfig): Promise<CollaborationResolvedConfig> {
    if (this.configHooks) return this.configHooks.resolve(nextInput);
    if (nextInput === undefined) {
      throw new Error(
        '[@adonis-agora/collaboration] reload() without a config needs config/collaboration.ts as a config provider (or the CollaborationProvider booted); pass the next config directly',
      );
    }
    const raw = nextInput as unknown;
    if (
      raw !== null &&
      typeof raw === 'object' &&
      (raw as { type?: unknown }).type === 'provider'
    ) {
      throw new Error(
        '[@adonis-agora/collaboration] reload(configProvider) on a hand-built CollaborationManager needs the CollaborationProvider to resolve it; pass a defined config object',
      );
    }
    const appConfig = defineConfig(
      raw as CollaborationAppConfigFor<never>,
    ) as CollaborationAppConfig;
    await lucidStorageOf(appConfig.storage)?.assertSchemaSupported();
    const managerConfig = managerConfigFrom(appConfig);
    const url = redisUrlOf(managerConfig);
    let presenceStore = this.presenceStore;
    if (url !== redisUrlOf(this.config)) {
      presenceStore = url ? new RedisPresenceStore(new Redis(url)) : undefined;
    }
    return {
      appConfig,
      managerConfig,
      ...(presenceStore ? { presenceStore } : {}),
    };
  }

  async #performReload(nextInput?: CollaborationAppConfig): Promise<CollaborationAppConfig> {
    const resolved = await this.#resolveReload(nextInput);
    const previous = this.config;
    const next = resolved.managerConfig;
    const previousPath = previous.path ?? '/collaboration';
    const nextPath = next.path ?? '/collaboration';

    const engineChanged = (next.engine ?? 'yjs') !== (previous.engine ?? 'yjs');
    const storageChanged = next.storage !== previous.storage;
    const presenceChanged = resolved.presenceStore !== this.presenceStore;
    const debounceChanged = (next.debounce ?? 2000) !== (previous.debounce ?? 2000);
    const reauthorizeChanged =
      (next.reauthorizeEveryMs ?? 30_000) !== (previous.reauthorizeEveryMs ?? 30_000);
    const partykitChanged = !samePartyKit(previous.partykit, next.partykit);

    const nextPresence: PresenceService | undefined = presenceChanged
      ? resolved.presenceStore
        ? new PresenceService(resolved.presenceStore)
        : undefined
      : this.presence;
    const nextComments = storageChanged
      ? new CommentService(resolveStorage(next.storage))
      : this.comments;
    const preparedDrivers = new Map<CollaborationEngine, CollaborationDriver>();

    try {
      if (previousPath !== nextPath) {
        throw new Error(
          `[@adonis-agora/collaboration] reload() cannot change path from "${previousPath}" to "${nextPath}" without a restart.`,
        );
      }
      for (const engine of this.drivers.keys()) {
        const selfHosted = engine === 'yjs' || engine === 'automerge';
        const edge = engine === 'partykit' || engine === 'partyserver';
        const rebuild =
          engineChanged ||
          (selfHosted
            ? storageChanged || presenceChanged || debounceChanged || reauthorizeChanged
            : edge
              ? storageChanged || partykitChanged
              : storageChanged ||
                presenceChanged ||
                debounceChanged ||
                reauthorizeChanged ||
                partykitChanged);
        if (rebuild) {
          preparedDrivers.set(engine, this.#buildDriver(engine, next, nextPresence));
        }
      }
    } catch (error) {
      // A prepared presence store is not owned by the manager until the swap.
      if (presenceChanged && resolved.presenceStore) {
        await resolved.presenceStore.close().catch(() => undefined);
      }
      throw error;
    }

    // Synchronous, atomic swap of the next state.
    this.config = next;
    const oldPresence = this.presence;
    if (nextPresence) this.presence = nextPresence;
    else delete this.presence;
    this.presenceStore = resolved.presenceStore;
    this.comments = nextComments;
    // A new tokenSecret must be resolved on the next handshake/issue.
    this.tokenSecretPromise = undefined;

    const oldDrivers: CollaborationDriver[] = [];
    for (const [engine, driver] of preparedDrivers) {
      const old = this.drivers.get(engine);
      if (old) oldDrivers.push(old);
      this.drivers.set(engine, driver);
    }
    warnAboutSingleDocumentPatterns(next.documents);

    this.configHooks?.applied?.(resolved.appConfig, resolved.presenceStore);

    // Post-swap cleanup and transport re-attach. Failures are reported, not allowed to undo a
    // successful config swap.
    for (const driver of oldDrivers) {
      await driver.close().catch((error: unknown) => {
        reportCollaborationWarning(
          { err: error },
          'closing the previous driver after reload failed',
        );
      });
    }
    if (this.server) {
      for (const driver of preparedDrivers.values()) {
        await driver.attach(this.server).catch((error: unknown) => {
          reportCollaborationWarning(
            { err: error },
            'attaching a reloaded driver to the HTTP server failed',
          );
        });
      }
    }
    if (presenceChanged && oldPresence && oldPresence !== nextPresence) {
      await oldPresence.close().catch((error: unknown) => {
        reportCollaborationWarning(
          { err: error },
          'closing the previous presence store after reload failed',
        );
      });
    }

    return resolved.appConfig;
  }

  /** Engine a document belongs to (per-doc resolver, else default). */
  async engineFor({ docName }: { docName: string }): Promise<CollaborationEngine> {
    if (this.config.engineFor) return this.config.engineFor(docName);
    const declared = this.#documentFor(docName);
    if (declared?.declaration.engine) return declared.declaration.engine;
    return this.config.engine ?? 'yjs';
  }

  /** Documento declarado que casa com o docName (pattern match). */
  #documentFor(docName: string): {
    pattern: string;
    declaration: import('./documents.js').CollabDocumentDeclaration;
    params: Record<string, string>;
  } | null {
    if (!this.config.documents) return null;
    for (const [pattern, declaration] of Object.entries(this.config.documents)) {
      const params = matchDocumentPattern(pattern, docName);
      if (params) return { pattern, declaration, params };
    }
    return null;
  }

  /**
   * Resolved authorization for a document: the declared document's own
   * `authorize` when one matches, else the global `authorize`, else deny.
   *
   * Public because the permission seam has to hold on both paths — the
   * WebSocket handshake AND the REST token endpoint issue credentials, and
   * both must resolve the rule the same way.
   */
  async authorize(ctx: CollabConnectionContext, docName: string): Promise<CollabPermission> {
    const declared = this.#documentFor(docName);
    if (declared?.declaration.authorize) {
      return declared.declaration.authorize(ctx, { docName, params: declared.params as never });
    }
    if (this.config.authorize) return this.config.authorize(ctx, docName);
    return { canRead: false, canWrite: false, canComment: false };
  }

  /**
   * Initial content for a document nothing has stored yet: the matched
   * declaration's `load`, or nothing.
   *
   * Resolved here, next to `authorize`, because both answers come from the
   * same declaration and the same pattern match — a driver that had to find
   * the declaration itself would be a second matcher to keep in step with the
   * first. Private: the drivers ask, at the one moment the answer is usable.
   */
  async #seedFor(docName: string): Promise<CollabDocumentSeed> {
    const declared = this.#documentFor(docName);
    if (!declared?.declaration.load) return undefined;
    return declared.declaration.load({ docName, params: declared.params as never });
  }

  get engine(): string {
    return this.config.engine ?? 'yjs';
  }

  /**
   * The key that signs and verifies this app's collaboration tokens.
   *
   * Public for the same reason `authorize` is: the credential has two ends —
   * the REST route that issues it and the WebSocket handshake that checks it
   * — and they must resolve it identically. The routes ask the manager rather
   * than repeating the resolution order, so `tokenSecret` in
   * `config/collaboration.ts` (or on this constructor) applies to both, and
   * neither can silently fall back to a different key.
   *
   * Memoized on the promise rather than the value, so two documents opening
   * at once share one read of the app config instead of racing it.
   */
  tokenSecret(): Promise<string> {
    if (!this.tokenSecretPromise) {
      const resolving = resolveTokenSecret(this.config.tokenSecret);
      this.tokenSecretPromise = resolving;
      // The failure is never memoized — a manager built before the app
      // finished booting has no app key to read yet, and remembering that as
      // "there is no key" would outlive the condition that caused it. The
      // handler also keeps the rejection from surfacing as unhandled; every
      // caller still sees it through the promise this returns.
      void resolving.catch(() => {
        this.tokenSecretPromise = undefined;
      });
    }
    return this.tokenSecretPromise;
  }

  #buildDriver(
    engine: CollaborationEngine,
    config: CollaborationConfig = this.config,
    presence: PresenceService | undefined = this.presence,
  ): CollaborationDriver {
    const storage = config.storage;
    if (engine === 'partykit' || engine === 'partyserver') {
      return new PartyKitDriver({
        ...(storage ? { storage } : {}),
        partykit: config.partykit!,
      });
    }
    const shared: SelfHostedDriverOptions = {
      authorize: (ctx, docName) => this.authorize(ctx, docName),
      // Read the manager's current config at call time: reloading
      // beginAdmission/isEphemeralRoom/authorize/documents must reach the
      // already-built driver without dropping its live sockets.
      beginAdmission: (ctx, docName, socketId) => {
        const hook = this.config.beginAdmission;
        return hook ? hook(ctx, docName, socketId) : Promise.resolve(undefined);
      },
      isEphemeralRoom: (docName) => this.config.isEphemeralRoom?.(docName) ?? false,
      // Deferred, not resolved here: the default key is the app's `appKey`,
      // and drivers are built before the app is necessarily booted. Passing
      // the same accessor the token route uses is what keeps the two ends of
      // the credential on one source — sign with one key and verify with
      // another and every handshake fails with nothing to point at.
      tokenSecret: () => this.tokenSecret(),
      seedDocument: (docName) => this.#seedFor(docName),
      ...(storage ? { storage } : {}),
      // Without this the presence store the provider builds from `redisUrl`
      // is never reached: the drivers' join/leave both guard on
      // `options.presence`, so `listPresence()` answered [] forever.
      ...(presence ? { presence } : {}),
      ...(config.path !== undefined ? { path: config.path } : {}),
      ...(config.debounce !== undefined ? { debounce: config.debounce } : {}),
      ...(config.reauthorizeEveryMs !== undefined
        ? { reauthorizeEveryMs: config.reauthorizeEveryMs }
        : {}),
    };
    return engine === 'automerge' ? new AutomergeDriver(shared) : new YjsDriver(shared);
  }

  async #driverFor(docName: string): Promise<CollaborationDriver> {
    const engine = await this.engineFor({ docName });
    return this.#driverByEngine(engine);
  }

  async #driverByEngine(engine: CollaborationEngine): Promise<CollaborationDriver> {
    let driver = this.drivers.get(engine);
    if (!driver) {
      driver = this.#buildDriver(engine);
      this.drivers.set(engine, driver);
      // Late-joined self-hosted drivers still mount their WS on the running
      // server; the upgrade handler is simply registered now.
      if (this.server && (engine === 'yjs' || engine === 'automerge')) {
        await driver.attach(this.server);
      }
    }
    return driver;
  }

  /** Attaches the WebSocket(s) to the Adonis HTTP server. No-op on edge. */
  async attach(server: import('node:http').Server): Promise<void> {
    this.server = server;
    // Only self-hosted engines expose a WS to mount at boot.
    for (const engine of ['yjs', 'automerge'] as const) {
      if (this.drivers.has(engine)) {
        await this.drivers.get(engine)!.attach(server);
      }
    }
  }

  getDocumentState({ docName }: { docName: string }): Promise<Uint8Array> {
    return this.#driverFor(docName).then((driver) => driver.getDocumentState(docName));
  }

  /**
   * What storage holds for the document — never the live copy this process
   * may have open, which is what `getDocumentState` prefers.
   *
   * The question a process asks when another one changed the document: an
   * instance with the editor open reads this to catch up with a write made
   * elsewhere (apply it to the live document; Yjs updates are idempotent).
   * Empty when nothing is stored.
   */
  async getStoredDocumentState({ docName }: { docName: string }): Promise<Uint8Array> {
    const driver = await this.#driverFor(docName);
    if (driver.getStoredDocumentState) return driver.getStoredDocumentState(docName);
    const stored = this.config.storage ? await this.config.storage.loadDocument(docName) : null;
    return stored?.state ?? new Uint8Array();
  }

  getDocumentText({ docName }: { docName: string }): Promise<string> {
    return this.#driverFor(docName).then((driver) => driver.getDocumentText(docName));
  }

  /**
   * Runs `run` against the **live** document — the in-process CRDT instance
   * the connected clients are syncing with — and says whether there was one.
   *
   * `getDocumentState` answers with a copy, which is enough to export a
   * document and not enough to change one: an external edit (a Drive webhook,
   * a cron) has to land in the instance people are typing into, or it either
   * loses the keystrokes since the last flush or is lost by them. So this is
   * scoped rather than a getter — the document is only borrowed for the
   * duration of `run`, and a caller cannot stash a `Y.Doc` that Hocuspocus
   * will unload out from under it.
   *
   * The callback gets the engine's real document, deliberately. The manager
   * is engine-agnostic everywhere it routes; here it hands over the one thing
   * a wrapper could not replace (`transact()` that fans out to clients), and
   * keeps its agnosticism by *asking* whether the engine has such a document
   * instead of assuming it: a PartyKit document lives on the edge and comes
   * back `{ live: false, reason: 'engine-has-no-live-document' }` with the
   * callback never run, not a cast that explodes.
   *
   * @example
   * const result = await collaboration.current.withLiveDocument({
   *   docName,
   *   run: (doc) => {
   *     doc.transact(() => applyExternalChange(doc))
   *     return doc.getXmlFragment('default').toString()
   *   },
   * })
   * if (!result.live) await mergeIntoStorageInstead()
   */
  async withLiveDocument<T>({
    docName,
    run,
  }: {
    docName: string;
    run: (document: import('yjs').Doc) => T | Promise<T>;
  }): Promise<LiveDocumentResult<T>> {
    const driver = await this.#driverFor(docName);
    if (!supportsLiveDocuments(driver)) {
      return { live: false, reason: 'engine-has-no-live-document' };
    }
    const document = driver.liveDocument(docName);
    if (!document) return { live: false, reason: 'not-loaded' };
    return { live: true, value: await run(document) };
  }

  /**
   * Whether this process is holding the document open right now.
   *
   * The cheap question on its own, for callers deciding *where* to write
   * before they know what to write. It is a snapshot of a live fact — the
   * last client can disconnect a millisecond later — so anything that then
   * touches the document should go through {@link withLiveDocument} and read
   * its `live` flag rather than trusting this answer.
   */
  async hasLiveDocument({ docName }: { docName: string }): Promise<boolean> {
    const driver = await this.#driverFor(docName);
    return supportsLiveDocuments(driver) && driver.liveDocument(docName) !== undefined;
  }

  createVersion({
    docName,
    createdBy,
    label = null,
  }: {
    docName: string;
    createdBy: string | null;
    label?: string | null;
  }): Promise<CollabVersion> {
    return this.#driverFor(docName).then((driver) =>
      driver.createVersion(docName, createdBy, label),
    );
  }

  listVersions({
    docName,
    page,
    size,
    order,
  }: {
    docName: string;
    /** 1-based page number — see {@link ListPageOptions}. */
    page?: number;
    size?: number;
    /** `'desc'` lists newest first — see {@link ListPageOptions.order}. */
    order?: ListOrder;
  }): Promise<CollabVersion[]> {
    // Omitting the page entirely (rather than `{ page: undefined, size: undefined }`)
    // matters: the storage treats an absent page as "every version", which is what a
    // caller with no pagination opinion (a driver computing the next `seq`) needs.
    let options: ListPageOptions | undefined;
    if (page !== undefined || size !== undefined || order !== undefined) {
      options = {};
      if (page !== undefined) options.page = page;
      if (size !== undefined) options.size = size;
      if (order !== undefined) options.order = order;
    }
    return this.#driverFor(docName).then((driver) => driver.listVersions(docName, options));
  }

  /** How many versions the document has — the `total` next to a page of {@link listVersions}. */
  async countVersions({ docName }: { docName: string }): Promise<number> {
    const driver = await this.#driverFor(docName);
    if (driver.countVersions) return driver.countVersions(docName);
    return (await driver.listVersions(docName)).length;
  }

  /**
   * Binary state stored for one version — `getDocumentState` for a point in
   * the history. Extracting the text of a version, diffing it against
   * something the library does not know about, exporting it: all of that
   * needs the bytes, and `listVersions` only hands out metadata.
   */
  getVersionState({
    docName,
    versionId,
  }: {
    docName: string;
    versionId: string;
  }): Promise<Uint8Array> {
    return this.#driverFor(docName).then((driver) => driver.getVersionState(docName, versionId));
  }

  restoreVersion({
    docName,
    versionId,
    restoredBy,
  }: {
    docName: string;
    versionId: string;
    restoredBy: string | null;
  }): Promise<void> {
    return this.#driverFor(docName).then((driver) =>
      driver.restoreVersion(docName, versionId, restoredBy),
    );
  }

  diffVersions({
    docName,
    aId,
    bId,
  }: {
    docName: string;
    aId: string;
    bId: string;
  }): Promise<CollabDiffSummary> {
    return this.#driverFor(docName).then((driver) => driver.diffVersions(docName, aId, bId));
  }

  /** Persists an external snapshot (e.g. PartyKit worker post-debounce). */
  async persistDocument({ docName, state }: { docName: string; state: Uint8Array }): Promise<void> {
    if (this.config.isEphemeralRoom?.(docName)) {
      throw new Error('Ephemeral rooms cannot persist through collaboration storage');
    }
    if (!this.config.storage) {
      throw new Error(
        'persistDocument requires a storage backend — configure storage in config/collaboration.ts',
      );
    }
    await this.config.storage.saveDocument(docName, state);
    publishDocumentStored(docName);
  }

  /**
   * Rewrites a stored document without its deleted history — see
   * `YjsDriver.compactDocument` for what it does and when it refuses. Same as
   * `node ace collaboration:compact --doc=<name>`.
   */
  async compactDocument({
    docName,
    dryRun,
  }: {
    docName: string;
    dryRun?: boolean;
  }): Promise<CompactionResult> {
    const driver = await this.#driverFor(docName);
    if (!supportsCompaction(driver)) {
      throw new Error(
        `[@adonis-agora/collaboration] the '${driver.engine}' engine does not support compaction`,
      );
    }
    return driver.compactDocument(docName, dryRun ? { dryRun } : {});
  }

  /**
   * Deletes all but the `keep` most recent versions of each document, and
   * returns how many were removed. `keep` is per document — a busy document
   * never evicts another one's history.
   *
   * Meant for a scheduled job; `node ace collaboration:prune` is the same
   * call from the CLI.
   */
  async pruneVersions({ keep, docName, dryRun }: PruneVersionsOptions): Promise<number> {
    if (!this.config.storage) {
      throw new Error(
        '[@adonis-agora/collaboration] pruneVersions requires a storage backend — configure storage in config/collaboration.ts',
      );
    }
    return this.config.storage.pruneVersions({
      keep,
      ...(docName !== undefined ? { docName } : {}),
      ...(dryRun !== undefined ? { dryRun } : {}),
    });
  }

  /** Online members of a document (across all instances, when Redis set). */
  async listPresence({ docName }: { docName: string }): Promise<PresenceMember[]> {
    return this.presence?.list(docName) ?? [];
  }

  /**
   * The `documents` declared in `config/collaboration.ts`: each pattern, its
   * `:params`, the engine it declares (or the default) and which hooks it
   * declares. What `node ace collaboration:documents:list` prints.
   *
   * `engineFor` in the config overrides the declared engine per document name,
   * so with it set `engine` here is only what the declaration says;
   * {@link describeDocument} resolves the engine a document really runs on.
   */
  listDocumentDeclarations(): DocumentDeclarationInfo[] {
    const fallback = this.config.engine ?? 'yjs';
    return Object.entries(this.config.documents ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([pattern, declaration]) => ({
        pattern,
        params: documentPatternParams(pattern),
        engine: declaration.engine ?? fallback,
        authorize: typeof declaration.authorize === 'function',
        load: typeof declaration.load === 'function',
      }));
  }

  /**
   * What is known about one document without opening it: the declaration it
   * matches, its engine, the stored size, how many versions and comments it
   * has and who is in presence. Reads storage directly, so it never seeds or
   * loads the document the way `getDocumentState` can. What
   * `node ace collaboration:documents:show` prints.
   */
  async describeDocument({ docName }: { docName: string }): Promise<DocumentDescription> {
    const declared = this.#documentFor(docName);
    const [engine, stored, versions, comments, presence, live] = await Promise.all([
      this.engineFor({ docName }),
      this.config.storage ? this.config.storage.loadDocument(docName) : Promise.resolve(null),
      this.countVersions({ docName }),
      this.comments.count(docName),
      this.listPresence({ docName }),
      this.hasLiveDocument({ docName }),
    ]);
    return {
      docName,
      pattern: declared?.pattern ?? null,
      params: declared?.params ?? {},
      engine,
      storage: this.config.storage ? 'configured' : 'memory',
      storedBytes: stored ? stored.state.byteLength : null,
      createdAt: isoOrNull(stored?.createdAt),
      updatedAt: isoOrNull(stored?.updatedAt),
      versions,
      comments,
      presence: presence.length,
      liveHere: live,
    };
  }

  async close(): Promise<void> {
    await Promise.all([...this.drivers.values()].map((driver) => driver.close()));
    await this.presence?.close();
  }
}

function isoOrNull(value: unknown): string | null {
  return toDateOrNull(value)?.toISOString() ?? null;
}

function redisUrlOf(config: { redis?: { url: string } | undefined }): string | undefined {
  const url = config.redis?.url;
  return typeof url === 'string' && url.length > 0 ? url : undefined;
}

/** Whether two partykit configs are effectively equal (a configProvider rebuilds objects each time). */
function samePartyKit(
  a: CollaborationConfig['partykit'],
  b: CollaborationConfig['partykit'],
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    (a.roomHost ?? undefined) === (b.roomHost ?? undefined) &&
    (a.party ?? 'main') === (b.party ?? 'main') &&
    (a.jwtSecret ?? undefined) === (b.jwtSecret ?? undefined) &&
    (a.workerSecret ?? undefined) === (b.workerSecret ?? undefined) &&
    (a.fetchTimeoutMs ?? 10_000) === (b.fetchTimeoutMs ?? 10_000)
  );
}

/** One entry of {@link CollaborationManager.listDocumentDeclarations}. */
export interface DocumentDeclarationInfo {
  pattern: string;
  /** The `:param` names of the pattern, in order. */
  params: string[];
  engine: CollaborationEngine;
  /** Whether the declaration has its own `authorize` (else the global one applies). */
  authorize: boolean;
  /** Whether the declaration seeds new documents with `load`. */
  load: boolean;
}

/** What {@link CollaborationManager.describeDocument} returns. */
export interface DocumentDescription {
  docName: string;
  /** The declared pattern it matches, or `null`. */
  pattern: string | null;
  params: Record<string, string>;
  engine: CollaborationEngine;
  /** `'memory'`: no storage configured, so only this process's memory is read. */
  storage: 'configured' | 'memory';
  /** Bytes of the stored state, `null` when nothing is stored. */
  storedBytes: number | null;
  /** When the document was first stored (ISO 8601), `null` when unknown or nothing is stored. */
  createdAt: string | null;
  /** When the document was last stored (ISO 8601), `null` when unknown or nothing is stored. */
  updatedAt: string | null;
  versions: number;
  comments: number;
  /** People in presence (across instances when `redisUrl` is set). */
  presence: number;
  /** Whether THIS process holds the document open. */
  liveHere: boolean;
}

export type { CollaborationConfig, CollaborationDriver };
export { AutomergeDriver, PartyKitDriver, YjsDriver };
