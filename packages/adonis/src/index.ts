// Root-level export so `node ace configure @adonis-agora/collaboration`
// finds the hook without hitting the ./configure subpath.
export { configure } from '../configure.js';
export {
  derivePartyKitKey,
  PARTYKIT_HKDF_SALT,
  PARTYKIT_SERVER_KEY_LABEL,
  PARTYKIT_WORKER_SECRET_LABEL,
  partyKitServerKey,
  resolvePartyKitWorkerSecret,
} from './auth/partykit_keys.js';
export {
  type CollabTokenSecret,
  CollabTokenSecretMissingError,
  resolveTokenSecret,
} from './auth/secret.js';
export {
  type AuthorizeFn,
  buildWsUrl,
  COLLAB_TOKEN_TTL_SECONDS,
  CollabAuthorizationError,
  CollabForbiddenError,
  type CollabTokenPayload,
  type IssuedToken,
  issueToken,
  signCollabToken,
  type TokenIssuerConfig,
  tokenContext,
  verifyCollabToken,
  verifySelfHostedToken,
} from './auth/token.js';
export {
  CollaborationManager,
  type DocumentDeclarationInfo,
  type DocumentDescription,
} from './collaboration_manager.js';
export {
  type CollabDocumentNameFor,
  type CollabDocuments,
  type CollaborationAppConfig,
  type CollaborationAppConfigFor,
  defineConfig,
  type InferCollabDocumentNames,
} from './define_config.js';
export type {
  CollabDocumentDeclaration,
  CollabDocumentSeed,
  CollectionPattern,
  DocumentParams,
} from './documents.js';
export {
  defineCollection,
  defineDocument,
  documentPatternParams,
  matchDocumentPattern,
} from './documents.js';
export type {
  CollaborationDriver,
  CompactingDriver,
  CompactionResult,
  LiveDocumentDriver,
  PartyKitDriverOptions,
  SelfHostedDriverOptions,
} from './driver.js';
export { supportsCompaction, supportsLiveDocuments } from './driver.js';
export { AutomergeDriver } from './drivers/automerge/automerge_driver.js';
export {
  PartyKitDriver,
  PartyKitRoomError,
} from './drivers/partykit/partykit_driver.js';
export { YjsDriver } from './drivers/yjs/yjs_driver.js';
export type {
  CollabHttpContext,
  CollabManagerLike,
  CollabRoutesRuntime,
  CollabRouteUser,
  ResolveUserFn,
} from './http/types.js';
export { CollabUnauthorizedError } from './http/types.js';
export {
  COLLAB_ERROR_EVENT,
  type CollabErrorEvent,
  type CollabLogger,
  collaborationEvents,
  onCollaborationError,
  reportCollaborationError,
  reportCollaborationWarning,
  setCollaborationLogger,
} from './observability.js';
export {
  type ContainerLike,
  createRealtimeBroadcaster,
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_REALTIME_CHANNEL,
  ensureSocketChannel,
  loadTransmitService,
  type NormalizedRealtime,
  normalizeRealtime,
  REALTIME_CHANGED_EVENT,
  type RealtimeBroadcaster,
  type RealtimeConfig,
  type RealtimeConfigObject,
  type RealtimeDeps,
  type RealtimePayload,
  type RealtimeResource,
  type RealtimeTransport,
  type RealtimeTransportChoice,
  type SocketBaseChannel,
  type SocketRealtimeDeps,
  type SocketRouterLike,
  type SocketServiceLike,
  type TransmitServiceLike,
} from './realtime.js';
export {
  canMutateComment,
  collaborationRoutes,
  defaultResolveUser,
  type IssueCollaborationTokenInput,
  type IssueCollaborationTokenOptions,
  issueCollaborationToken,
  secretsMatch,
} from './routes.js';
export {
  type PresenceMember,
  PresenceService,
  type PresenceStore,
  RedisPresenceStore,
} from './services/presence_service.js';
export {
  CodecStorage,
  ENCODED_ANCHOR_KEY,
  isBinaryEnvelope,
  isEncodedAnchor,
  isTextEnvelope,
  type StorageCodec,
  type StorageCodecContext,
  StorageCodecError,
  type StorageCodecErrorCode,
  type StorageCodecField,
  type StorageCodecKind,
  type StorageCodecValue,
  withCodec,
} from './storage/codec.js';
export { FileSystemStorage } from './storage/file_system_storage.js';
export { InMemoryCollaborationStorage } from './storage/in_memory_storage.js';
export type {
  LucidStorageOptions,
  ReencodeOptions,
  ReencodeResult,
} from './storage/lucid_storage.js';
export { LucidStorage, lucidStorage, lucidStorageOf } from './storage/lucid_storage.js';
export type {
  CollabComment,
  CollabConnectionContext,
  CollabDiffSummary,
  CollaborationAdmission,
  CollaborationConfig,
  CollaborationEngine,
  CollaborationStorage,
  CollabPermission,
  CollabVersion,
  CommentAnchor,
  ListOrder,
  ListPageOptions,
  LiveDocumentAbsence,
  LiveDocumentResult,
  PartyKitConfig,
  PruneVersionsOptions,
  StoredCollabDocument,
} from './types.js';
