# @adonis-agora/collaboration

## 1.2.1

### Patch Changes

- fix(deps): update dependency @automerge/automerge to v3.6.0 ([#287](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/287))

## 1.2.0

### Minor Changes

- [#289](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/289) [`5b78840`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/5b788407051d3903d803cccb1b6d700e7ec874f3) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - With `@adonis-agora/diagnostics` installed, `agora:collaboration:document.stored` is published with `{ docName }` each time new content of a document is saved, so an app can keep a search index or an agent's memory up to date.

## 1.1.4

### Patch Changes

- [#288](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/288) [`e924e6a`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/e924e6ac476fbc7c2a781f82cd65951af0220bf7) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - perf: cut Redis commands for presence (join 6 → 4, list 4 → 2, leave 4 → 2, refresh tick 10 → 4 per document, idle 2.5 → 1.0 billable commands/s for 5 open docs) by using pipelines instead of MULTI/EXEC and batching member writes into one HSET and one ZADD.

## 1.1.3

### Patch Changes

- fix(deps): update dependency ws to v8.23.4 ([#286](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/286))

## 1.1.2

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.11.0 ([#276](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/276))

## 1.1.1

### Patch Changes

- fix(deps): update dependency ws to v8.23.3 ([#277](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/277))

## 1.1.0

### Minor Changes

- [#278](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/278) [`a6f1538`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/a6f1538844985b58f766e517ce06a97ea1ef5a40) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Support `configProvider` resolution and live config reload on the main singleton (`reload(nextConfig?)`), with validation, atomic swap, rollback to the previous config on failure, and boot-only field guards.

## 1.0.1

### Patch Changes

- [#265](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/265) [`e347bfa`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/e347bfa981bf96f407de3f6c9f15c2231d7ff57d) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - chore(deps): refresh dependency versions within patch/minor ranges.

## 1.0.0

### Major Changes

- [#172](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/172) [`abef88a`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/abef88a50cea6c87940c5d0be677e704b8fa3002) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `GET /comments` and `GET /versions` use the `@adonis-agora/filter` list format: `filter[space]`, `sort` (`createdAt`/`-createdAt` for comments, `seq`/`-seq` for versions), 1-based `page` + `size`, answered as `{ data, meta: { total, perPage, currentPage, lastPage, firstPage } }`. An unknown filter field or sort answers `400`. `order` and the flat `space` param are gone. Storages may implement the optional `countVersions` / `countComments`; the manager gains `countVersions({ docName })` and `comments.count(docName, space?)`.
  
  The client's `listComments(config, docName, { space?, sort?, page?, size? })` and `listVersions(config, docName, { sort?, page?, size? })` return `OffsetPage<T>`; `useComments` / `useVersions` take `sort` instead of `order` and return `meta`.

- [`3566224`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/3566224c893898bae7cc05d42ea234b8547e2c32) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Security: on the `partykit` engine, read-only users could edit documents. **Regenerate and redeploy the PartyKit worker** (`node ace collaboration:init --engine=partykit --force`, then `npx partykit deploy`).
  
  - Edge tokens now carry a `canWrite` claim taken from `authorize`. The worker opens the socket read-only unless it is `true`, so a reader's Yjs updates are no longer applied, stored or persisted.
  - The worker's HTTP API (`onRequest`, used for state reads and version restore) only accepts tokens signed with a server key derived from `jwtSecret`. No browser token is signed with that key. Before, any user token could POST an update into the room.
  - The worker → Adonis secret (`x-collab-worker-secret`) is now derived from `jwtSecret` (HKDF), so the JWT signing key no longer travels as a request header. No new env var: remove `COLLAB_WORKER_SECRET` from the worker (`npx partykit secret delete COLLAB_WORKER_SECRET`). The optional `partykit.workerSecret` overrides the derived value.
  - An outdated worker fails loudly. `POST /collaboration/state` answers `403` and driver calls fail with a `401` `PartyKitRoomError`; both messages name the upgrade steps. The provider warns at boot while `partykit-worker/party.ts` predates the current template.
  - The worker's initial load now works. It used to call `GET /collaboration/state` without a user session, get refused, and start every room empty, which Durable Object storage hid. It now authenticates with a one-minute token signed with the worker secret and bound to that document, and gets the stored state (`404` when nothing is stored).
  - `collaboration:init` gains `--force`, which overwrites the generated worker files.

- [#166](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/166) [`80baff1`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/80baff1cc2cc3fd33cad639cc0cd1cca03866a7e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - 1.0. See [Migrating to 1.0](https://davidecarvalho.github.io/agora/docs/collaboration/migrating-to-1.0).
  
  **Breaking changes**
  
  - `@adonis-agora/collaboration-client`: `useComments().create` no longer accepts `authorName`. The author, name included, is the authenticated user (`resolveUser`). Drop the field from the call.
  - `@adonis-agora/collaboration-client`: `createComment(config, input)` no longer accepts `authorName`, for the same reason.
  - `@adonis-agora/collaboration`: `signPartyKitToken` and `verifyPartyKitToken` are removed, from the package root and from `@adonis-agora/collaboration/drivers/partykit`. Use `signCollabToken` and `verifyCollabToken` (same arguments, same result) with `partykit.jwtSecret` as the key.
  - `@adonis-agora/collaboration`: `PARTYKIT_TOKEN_TTL_SECONDS` is removed. Use `COLLAB_TOKEN_TTL_SECONDS` (the same value, 300).
  - Automerge engine: one wire protocol. The whole-document mode and the `sync=changes` / `CHANGES_ACK` handshake are removed (`CHANGES_ACK` is no longer exported from `@adonis-agora/collaboration/drivers/automerge`); the client gets the document once and both sides exchange change chunks. Upgrade `@adonis-agora/collaboration` and `@adonis-agora/collaboration-client` together.
  - `@adonis-agora/collaboration-client`: a pre-issued token's expiry is read from `expiresAt` only; the JWT `exp` is no longer decoded. Pass the `expiresAt` that `issueCollaborationToken` returns.
  - `@adonis-agora/collaboration`: the `appKey` fallback reads `appKey` only as a `Secret` (`new Secret(env.get('APP_KEY'))`); a plain string is ignored.
  - Both packages require Node.js 24 or newer.

### Minor Changes

- [#170](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/170) [`4a9d122`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/4a9d122a1df15a8a4631328b0523419acee873b8) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `lucidStorage({ connection, schema })`: the `collab_documents`, `collab_versions` and `collab_comments` tables live in their own Postgres schema (MySQL: database). Every query names it, so nothing depends on `search_path` and it is safe behind PgBouncer in transaction mode; the first use creates the schema when missing and explains the grant when the role cannot. `collaboration:init --schema` (defaulting to the configured one) publishes migrations that create the schema and the tables in it. A `schema` on a SQLite connection fails the boot. Two processes creating the tables at the same moment no longer fail, and a failed table creation is retried on the next call.

- [#175](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/175) [`c6af23e`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/c6af23e83ee1862c423680ae8f4aa29531cb5349) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `node ace` commands for documents, versions and comments: `collaboration:documents:list|show`, `collaboration:versions:list|create|restore` and `collaboration:comments:list|resolve|delete`. They call the same manager methods as the REST routes, print a table or `--json` (`{ data, meta }` for lists), ask before restore/delete unless `--force`, and record `cli:<os user>` as the version author. A restore refuses while anyone is in presence. New `CollaborationManager.listDocumentDeclarations()` and `describeDocument({ docName })`.

- [#195](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/195) [`70b027d`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/70b027d388a73896ee759b189894a44af32d555e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - createdAt / updatedAt on documents and comments. `CollaborationStorage.loadDocument` may return `createdAt` / `updatedAt` (`Date`, optional, new `StoredCollabDocument` type): Lucid reads the existing `collab_documents.created_at` / `updated_at` columns, the memory storage tracks them and the file storage reports the file times. `describeDocument()` and `collaboration:documents:show` show them (ISO, `null` when unknown). A new comment now starts with `updatedAt` equal to `createdAt` instead of `null` (Lucid already stored it that way), and Lucid stores the comment's own `updatedAt`. No schema change.

- [#166](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/166) [`80baff1`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/80baff1cc2cc3fd33cad639cc0cd1cca03866a7e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Comment and version lists can be paged and sorted from the client, and the client follows a custom route prefix.
  
  - `GET /comments` and `GET /versions` accept `order=desc` (newest first; default `asc`). `ListPageOptions` gains `order`, and `manager.listVersions` / `manager.comments.list` pass it to the storage. A custom `CollaborationStorage` should honour `page.order` in `listVersions` and `listComments`.
  - `useVersions` and `useComments` take `page`, `size` and `order`, and refetch when they change. `listVersions(config, docName, options?)` and `listComments(config, docName, space?, options?)` send them. New `CollabListOptions`, `UseVersionsOptions` and `UseCommentsOptions` types.
  - `CollaborationProvider` takes `prefix` (default `/collaboration`), so a server with `routes.prefix: '/api/collab'` is reachable without a custom `fetchImpl`.

- [#184](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/184) [`857fe80`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/857fe807545e58e8e32691616e052ad30e2dd79e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Storage codecs for encryption at rest: `lucidStorage({ codec })` and `withCodec(storage, codec)` run an async `{ encode, decode }` over document state, version snapshots, comment bodies and comment anchors, with `{ docName, kind, field, versionId?, commentId?, meta? }` to pick a key. The server still works on plaintext in memory. Existing plaintext rows keep loading and are encoded on their next save, or all at once with `node ace collaboration:reencode` (`LucidStorage.reencodeAll`). A value that fails to decode throws a `StorageCodecError`, and the storage then refuses to save that document instead of overwriting it. `CollaborationStorage.loadDocument` may now return `meta`, and `LucidStorage.loadDocument` does.

### Patch Changes

- [`2ce3220`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/2ce3220f5bcc46e2aba191525f0e5e5ac9b4c9d4) Thanks [@github-actions[bot]](https://github.com/github-actions%5Bbot%5D)! - fix(deps): update hocuspocus monorepo to v4.9.0 ([#206](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/206))

- [`a033dd0`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/a033dd0d2ef2c78ab421c0c1658d27dd88f046b1) Thanks [@github-actions[bot]](https://github.com/github-actions%5Bbot%5D)! - fix(deps): update dependency ws to v8.22.2 ([#169](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/169))

- [`e101866`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/e10186657a1d489b293969dd5bb4756094cdc768) Thanks [@github-actions[bot]](https://github.com/github-actions%5Bbot%5D)! - fix(deps): update dependency ioredis to v6.1.0 ([#209](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/209))

- [`b836a73`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/b836a7319ee8966e6b56da3c9e73e06c35e30607) Thanks [@github-actions[bot]](https://github.com/github-actions%5Bbot%5D)! - fix(deps): update dependency @adonis-agora/filter to ^1.0.0-rc ([#186](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/186))

- [`de36494`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/de36494da6c3a290991ef9241af27827a861aa67) Thanks [@github-actions[bot]](https://github.com/github-actions%5Bbot%5D)! - fix(deps): update dependency ws to v8.23.0 ([#182](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/182))

- [#192](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/192) [`566a93d`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/566a93d741559dd4c9b8c2a0783347ccc9a0b25a) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `config/collaboration.ts` describes what it runs on under `Symbol.for('@adonis-agora/stack')`: the Lucid or file-system storage (`documents`), `redisUrl` (`presence`, linked to the matching `config/redis.ts` connection when there is one) and the PartyKit host (`sync`). The provider resolves the default Lucid connection and its client, so telescope's Architecture page shows them with no extra code.

- [#188](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/188) [`5c633cc`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/5c633ccbade3b96e6c963ba62126842ed1e56f81) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Yjs: saving a live document no longer drops changes another process wrote to storage. Every save (the debounced autosave, the save when the last client leaves, `restoreVersion`) first merges the stored state into the live document, then writes the union. Connected clients receive the merged changes. If the stored state can't be read, the save fails and nothing is overwritten. New `getStoredDocumentState({ docName })` reads storage even when this process has the document open.

## 1.0.0-rc.13

### Major Changes

- [`3566224`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/3566224c893898bae7cc05d42ea234b8547e2c32) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Security: on the `partykit` engine, read-only users could edit documents. **Regenerate and redeploy the PartyKit worker** (`node ace collaboration:init --engine=partykit --force`, then `npx partykit deploy`).
  
  - Edge tokens now carry a `canWrite` claim taken from `authorize`. The worker opens the socket read-only unless it is `true`, so a reader's Yjs updates are no longer applied, stored or persisted.
  - The worker's HTTP API (`onRequest`, used for state reads and version restore) only accepts tokens signed with a server key derived from `jwtSecret`. No browser token is signed with that key. Before, any user token could POST an update into the room.
  - The worker → Adonis secret (`x-collab-worker-secret`) is now derived from `jwtSecret` (HKDF), so the JWT signing key no longer travels as a request header. No new env var: remove `COLLAB_WORKER_SECRET` from the worker (`npx partykit secret delete COLLAB_WORKER_SECRET`). The optional `partykit.workerSecret` overrides the derived value.
  - An outdated worker fails loudly. `POST /collaboration/state` answers `403` and driver calls fail with a `401` `PartyKitRoomError`; both messages name the upgrade steps. The provider warns at boot while `partykit-worker/party.ts` predates the current template.
  - The worker's initial load now works. It used to call `GET /collaboration/state` without a user session, get refused, and start every room empty, which Durable Object storage hid. It now authenticates with a one-minute token signed with the worker secret and bound to that document, and gets the stored state (`404` when nothing is stored).
  - `collaboration:init` gains `--force`, which overwrites the generated worker files.

## 1.0.0-rc.12

### Patch Changes

- fix(deps): update dependency ioredis to v6.1.0 ([#209](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/209))

## 1.0.0-rc.11

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.9.0 ([#206](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/206))

## 1.0.0-rc.10

### Minor Changes

- [#195](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/195) [`70b027d`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/70b027d388a73896ee759b189894a44af32d555e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - createdAt / updatedAt on documents and comments. `CollaborationStorage.loadDocument` may return `createdAt` / `updatedAt` (`Date`, optional, new `StoredCollabDocument` type): Lucid reads the existing `collab_documents.created_at` / `updated_at` columns, the memory storage tracks them and the file storage reports the file times. `describeDocument()` and `collaboration:documents:show` show them (ISO, `null` when unknown). A new comment now starts with `updatedAt` equal to `createdAt` instead of `null` (Lucid already stored it that way), and Lucid stores the comment's own `updatedAt`. No schema change.

## 1.0.0-rc.9

### Patch Changes

- [#192](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/192) [`566a93d`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/566a93d741559dd4c9b8c2a0783347ccc9a0b25a) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `config/collaboration.ts` describes what it runs on under `Symbol.for('@adonis-agora/stack')`: the Lucid or file-system storage (`documents`), `redisUrl` (`presence`, linked to the matching `config/redis.ts` connection when there is one) and the PartyKit host (`sync`). The provider resolves the default Lucid connection and its client, so telescope's Architecture page shows them with no extra code.

## 1.0.0-rc.8

### Patch Changes

- fix(deps): update dependency ws to v8.23.0 ([#182](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/182))

## 1.0.0-rc.7

### Patch Changes

- [#188](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/188) [`5c633cc`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/5c633ccbade3b96e6c963ba62126842ed1e56f81) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Yjs: saving a live document no longer drops changes another process wrote to storage. Every save (the debounced autosave, the save when the last client leaves, `restoreVersion`) first merges the stored state into the live document, then writes the union. Connected clients receive the merged changes. If the stored state can't be read, the save fails and nothing is overwritten. New `getStoredDocumentState({ docName })` reads storage even when this process has the document open.

## 1.0.0-rc.6

### Patch Changes

- fix(deps): update dependency @adonis-agora/filter to ^1.0.0-rc ([#186](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/186))

## 1.0.0-rc.5

### Minor Changes

- [#184](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/184) [`857fe80`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/857fe807545e58e8e32691616e052ad30e2dd79e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Storage codecs for encryption at rest: `lucidStorage({ codec })` and `withCodec(storage, codec)` run an async `{ encode, decode }` over document state, version snapshots, comment bodies and comment anchors, with `{ docName, kind, field, versionId?, commentId?, meta? }` to pick a key. The server still works on plaintext in memory. Existing plaintext rows keep loading and are encoded on their next save, or all at once with `node ace collaboration:reencode` (`LucidStorage.reencodeAll`). A value that fails to decode throws a `StorageCodecError`, and the storage then refuses to save that document instead of overwriting it. `CollaborationStorage.loadDocument` may now return `meta`, and `LucidStorage.loadDocument` does.

## 1.0.0-rc.4

### Minor Changes

- [#175](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/175) [`c6af23e`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/c6af23e83ee1862c423680ae8f4aa29531cb5349) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `node ace` commands for documents, versions and comments: `collaboration:documents:list|show`, `collaboration:versions:list|create|restore` and `collaboration:comments:list|resolve|delete`. They call the same manager methods as the REST routes, print a table or `--json` (`{ data, meta }` for lists), ask before restore/delete unless `--force`, and record `cli:<os user>` as the version author. A restore refuses while anyone is in presence. New `CollaborationManager.listDocumentDeclarations()` and `describeDocument({ docName })`.

## 1.0.0-rc.3

### Major Changes

- [#172](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/172) [`abef88a`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/abef88a50cea6c87940c5d0be677e704b8fa3002) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `GET /comments` and `GET /versions` use the `@adonis-agora/filter` list format: `filter[space]`, `sort` (`createdAt`/`-createdAt` for comments, `seq`/`-seq` for versions), 1-based `page` + `size`, answered as `{ data, meta: { total, perPage, currentPage, lastPage, firstPage } }`. An unknown filter field or sort answers `400`. `order` and the flat `space` param are gone. Storages may implement the optional `countVersions` / `countComments`; the manager gains `countVersions({ docName })` and `comments.count(docName, space?)`.
  
  The client's `listComments(config, docName, { space?, sort?, page?, size? })` and `listVersions(config, docName, { sort?, page?, size? })` return `OffsetPage<T>`; `useComments` / `useVersions` take `sort` instead of `order` and return `meta`.

## 1.0.0-rc.2

### Minor Changes

- [#170](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/170) [`4a9d122`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/4a9d122a1df15a8a4631328b0523419acee873b8) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `lucidStorage({ connection, schema })`: the `collab_documents`, `collab_versions` and `collab_comments` tables live in their own Postgres schema (MySQL: database). Every query names it, so nothing depends on `search_path` and it is safe behind PgBouncer in transaction mode; the first use creates the schema when missing and explains the grant when the role cannot. `collaboration:init --schema` (defaulting to the configured one) publishes migrations that create the schema and the tables in it. A `schema` on a SQLite connection fails the boot. Two processes creating the tables at the same moment no longer fail, and a failed table creation is retried on the next call.

## 1.0.0-rc.1

### Patch Changes

- fix(deps): update dependency ws to v8.22.2 ([#169](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/169))

## 1.0.0-rc.0

### Major Changes

- [#166](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/166) [`80baff1`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/80baff1cc2cc3fd33cad639cc0cd1cca03866a7e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - 1.0. See [Migrating to 1.0](https://davidecarvalho.github.io/agora/docs/collaboration/migrating-to-1.0).
  
  **Breaking changes**
  
  - `@adonis-agora/collaboration-client`: `useComments().create` no longer accepts `authorName`. The author, name included, is the authenticated user (`resolveUser`). Drop the field from the call.
  - `@adonis-agora/collaboration-client`: `createComment(config, input)` no longer accepts `authorName`, for the same reason.
  - `@adonis-agora/collaboration`: `signPartyKitToken` and `verifyPartyKitToken` are removed, from the package root and from `@adonis-agora/collaboration/drivers/partykit`. Use `signCollabToken` and `verifyCollabToken` (same arguments, same result) with `partykit.jwtSecret` as the key.
  - `@adonis-agora/collaboration`: `PARTYKIT_TOKEN_TTL_SECONDS` is removed. Use `COLLAB_TOKEN_TTL_SECONDS` (the same value, 300).
  - Automerge engine: one wire protocol. The whole-document mode and the `sync=changes` / `CHANGES_ACK` handshake are removed (`CHANGES_ACK` is no longer exported from `@adonis-agora/collaboration/drivers/automerge`); the client gets the document once and both sides exchange change chunks. Upgrade `@adonis-agora/collaboration` and `@adonis-agora/collaboration-client` together.
  - `@adonis-agora/collaboration-client`: a pre-issued token's expiry is read from `expiresAt` only; the JWT `exp` is no longer decoded. Pass the `expiresAt` that `issueCollaborationToken` returns.
  - `@adonis-agora/collaboration`: the `appKey` fallback reads `appKey` only as a `Secret` (`new Secret(env.get('APP_KEY'))`); a plain string is ignored.
  - Both packages require Node.js 24 or newer.

### Minor Changes

- [#166](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/166) [`80baff1`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/80baff1cc2cc3fd33cad639cc0cd1cca03866a7e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Comment and version lists can be paged and sorted from the client, and the client follows a custom route prefix.
  
  - `GET /comments` and `GET /versions` accept `order=desc` (newest first; default `asc`). `ListPageOptions` gains `order`, and `manager.listVersions` / `manager.comments.list` pass it to the storage. A custom `CollaborationStorage` should honour `page.order` in `listVersions` and `listComments`.
  - `useVersions` and `useComments` take `page`, `size` and `order`, and refetch when they change. `listVersions(config, docName, options?)` and `listComments(config, docName, space?, options?)` send them. New `CollabListOptions`, `UseVersionsOptions` and `UseCommentsOptions` types.
  - `CollaborationProvider` takes `prefix` (default `/collaboration`), so a server with `routes.prefix: '/api/collab'` is reachable without a custom `fetchImpl`.

## 0.20.2

### Patch Changes

- fix(deps): update dependency ws to v8.22.1 ([#152](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/152))

## 0.20.1

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.8.0 ([#144](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/144))

## 0.20.0

### Minor Changes

- [#141](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/141) [`58fcfc0`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/58fcfc0cadb6800f517637f1341eab27c02b1513) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Self-hosted Yjs re-runs `authorize` on open sockets. It used to run only at the handshake, so a user removed from a document kept writing to it until they disconnected. Once a socket's permission is older than the new `reauthorizeEveryMs` option (default 30 s; `0` keeps the old behaviour), the next message is checked before it is applied. Losing `canWrite` makes the socket read-only, losing `canRead` closes it, and an `authorize` that throws makes it read-only until a later check succeeds.
  
  Creating a comment no longer takes `authorName` from the request body: the name, like the `userId`, now comes from the authenticated user. Before, anyone could post a comment under someone else's name. On the client, `authorName` in `useComments().create` is deprecated and ignored.

## 0.19.3

### Patch Changes

- [#140](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/140) [`eee97a3`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/eee97a3d126cf8c180c57843667a25ae32724178) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - perf(presence): send the 20 s presence refresh of every open document in a single Redis pipeline (one write and one round trip per tick) instead of one MULTI/EXEC per document. Each document keeps its own MULTI/EXEC with the same keys, TTLs and failure isolation.

## 0.19.2

### Patch Changes

- [#138](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/138) [`894997d`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/894997d002cd20a9d9fd19107812005c77eb24a1) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Load heavy engine dependencies on first use instead of at import time. `@automerge/automerge` now loads when an automerge driver first opens a document, `@hocuspocus/transformer` (Tiptap + ProseMirror) when a document's text or a diff is first computed, and `@hocuspocus/server` when the yjs driver first attaches to the HTTP server. Importing the package root or its provider drops from ~10.5 MB to ~3.9 MB of heap (and ~100 ms of module evaluation) in every process that never opens a document — ace commands, queue workers, and web pods until the first collaboration request. No API change.

## 0.19.1

### Patch Changes

- [#135](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/135) [`718d1cc`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/718d1cce9bfd30f2c1f3bc77603a9bd6d230915e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Automerge: clients and server exchange change chunks instead of whole documents. `useAutomergeDoc` asks for them with `?sync=changes`; the server acknowledges with a text frame and from then on both sides send only the changes the other lacks. Sockets that do not ask (older clients) keep sending and receiving whole documents, and a new client against an older server keeps sending whole documents, so mixed versions keep working in the same room. The server applies both shapes with `A.loadIncremental` and never forwards a payload that adds nothing.
  
  Automerge rooms are now saved and dropped from memory when their last client leaves, `close()` writes pending saves instead of cancelling them (and no longer hangs while sockets are open), and a document edited without pause is saved at least every 10 seconds.
  
  A socket whose presence join fails, or that closes while the join is in flight, is now taken out of its room (which can then be dropped) and its possibly half-written roster entry is removed, unless the user still has another tab on the document.

- [#135](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/135) [`718d1cc`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/718d1cce9bfd30f2c1f3bc77603a9bd6d230915e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Presence: each roster entry now expires on its own 60-second TTL, and every live instance re-stamps the members it holds every 20 seconds, so the users of a crashed instance drop out even on a document other instances keep busy. The stored member format is unchanged. The Yjs driver no longer scans every open socket on each disconnect, and the Automerge driver no longer scans the room's sockets when one closes: both keep a socket count per user per document.

## 0.19.0

### Minor Changes

- [#114](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/114) [`99f41b1`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/99f41b15149ab818768911b454005d89ac265918) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Drop Node.js 20 and 22: `engines.node` is now `>=24`. Node 20 reached end-of-life on 2026-04-30, and AdonisJS 7, which these packages require as a peer, needs Node 24 or later (`@adonisjs/core` declares `engines.node >=24.0.0`). The supported lines are the ones Node still maintains that AdonisJS 7 accepts: 24 and 26, both tested in CI.

## 0.18.1

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.7.1 ([#109](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/109))

## 0.18.0

### Minor Changes

- [#105](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/105) [`d4a7422`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/d4a742237d1a1ae2196a1cbd24ee4c2829b198e1) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Fix Yjs version restore, stop shipping every snapshot when listing versions, skip rewriting unchanged documents, and add document compaction.
  
  - **`restoreVersion` left the document empty.** It cleared the `default` fragment and re-applied the version's update, but when the version comes from the document's own history (the normal case) its items are already known to the live doc — Yjs treats them as integrated, so nothing came back. The fragment is now copied as new items; other root types keep the previous merge.
  - **`LucidStorage.listVersions` selected every column**, so each listing — and each `createVersion`, which lists to find the next `seq` — pulled every snapshot from the database just to drop it (tens of MB for a long history). It now selects only the metadata.
  - **Unchanged documents are no longer written back.** `beforeUnloadDocument`/`onStoreDocument` rewrote the full state every time the last connection closed, even for a server-side reader that changed nothing. The driver now remembers what storage holds (sha1 of the update, set on load and on every save) and skips identical writes.
  - **New: `compactDocument` / `node ace collaboration:compact --doc=<name>`.** Rewrites a stored Yjs document without its deleted history, verifies it reads back identical, and keeps the old state as a `before compaction` version. Refuses a document that is open in the process or has anyone in presence. Exposed as the optional `CompactingDriver` capability (`supportsCompaction`).

## 0.17.2

### Patch Changes

- fix(deps): update dependency ws to v8.22.0 ([#82](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/82))

## 0.17.1

### Patch Changes

- fix(deps): update dependency yjs to v13.6.33 ([#77](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/77))

## 0.17.0

### Minor Changes

- [#68](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/68) [`38684f1`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/38684f1d67af998d2df2cd91cbdda9c1558625e0) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Fix the built-in routes against a real Adonis app, and the PartyKit driver against a real worker.
  
  - `PATCH`/`DELETE /comments/:id` read the id from `ctx.request.params`, which on Adonis is a
    method: the id was always empty. They now read `ctx.params`.
  - `POST /state` (the PartyKit worker snapshot) persisted `raw() ?? empty`, and Adonis leaves
    `application/octet-stream` unread, so it stored a zero-byte document. It now reads the binary
    body from the request stream and answers 400 to an empty body.
  - `PartyKitDriver` sent no credential to the worker, whose `onRequest` requires one: every state
    read, version snapshot and restore got a 401. Each call now carries a JWT bound to the room,
    signed with `partykit.jwtSecret` (required; a clear error without it).
  - The worker template refused nothing when `COLLAB_JWT_SECRET` was unset — it verified with an
    empty key. It now rejects every token.
  - `CollabHttpContext` and the router contract now match Adonis's own `HttpContext` and `Router`
    (checked at compile time), so apps drop their `as unknown as` casts. **Breaking for custom
    contexts:** route params move from `request.params` to `ctx.params`, `request.body()` is no
    longer generic and `request.raw()` returns `unknown`.
  - Removed unused imports and a dead helper flagged by Biome.

## 0.16.0

### Minor Changes

- [#66](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/66) [`ce73222`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/ce73222746d9063021d7635d59616b6e15869d19) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Add `beginAdmission` and `isEphemeralRoom` to the config (self-hosted Yjs engine), and forward every config key from the provider to the manager
  
  - `beginAdmission(ctx, docName, socketId)` opens a handshake barrier before `authorize` and ends it exactly once: `connected()` when the socket finishes the handshake, `closed()` when it never does (authorize denied or threw, socket dropped mid-handshake, shutdown).
  - `isEphemeralRoom(docName)` marks rooms whose durable state the app owns: they are still loaded through `storage.loadDocument`, but never seeded, stored, flushed on unload, versioned, restored or persisted through `persistDocument`. Throwing from storage for such a room used to make Hocuspocus keep it in memory forever and serve that stale copy to the next socket.
  - The provider no longer builds the manager config from an allowlist, which silently dropped any key it did not list. It forwards the whole app config (minus `routes`, and `redisUrl` becomes `redis`), and the build fails if the app config gains a key the manager config does not have.
  - `YjsDriver.close()` no longer hangs while a socket is still in its handshake: Hocuspocus' `closeConnections` only reaches admitted sockets, and `wss.close` waited for the rest forever. Remaining sockets are now terminated on shutdown.

## 0.15.1

### Patch Changes

- fix(deps): update dependency @automerge/automerge to v3.5.0 ([#60](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/60))

## 0.15.0

### Minor Changes

- 7ebbdb9: **Breaking:** the list pagination shape is now `{ page, size }` instead of `{ limit, offset }`.
  
  Every `@adonis-agora/*` package now pages the same way — the shape `@adonis-agora/filter` already
  used (`FilterInput.page`/`.size`, wire format `?page=1&size=25`). This package matched it
  structurally; it does **not** take a dependency on `@adonis-agora/filter`.
  
  What changed:
  
  - `ListPageOptions` is now `{ page?: number; size?: number }`. `page` is **1-based** (default `1`);
    `size` is the page size (default `50`, capped at `200` — unchanged values). The 0-based SQL offset
    is derived inside each storage as `(page - 1) * size` and no longer appears anywhere on the public
    interface.
  - `COLLAB_LIST_DEFAULT_LIMIT` → `COLLAB_LIST_DEFAULT_SIZE`, `COLLAB_LIST_MAX_LIMIT` →
    `COLLAB_LIST_MAX_SIZE`; `clampLimit`/`clampOffset` → `clampSize`/`clampPage` plus a new
    `resolvePage` that turns a `{ page, size }` request into the `{ size, offset }` a store needs.
  - `CollaborationManager.listVersions({ docName, limit, offset })` → `({ docName, page, size })`.
  - `GET /collaboration/versions` and `GET /collaboration/comments` read `?page=&size=` instead of
    `?limit=&offset=`.
  - `ListPageOptions` is now exported from the package root, as the custom-storage docs already
    assumed.
  
  Unchanged: `page` stays **optional**, and omitting it still returns every row — internal callers
  (the next-`seq` computation, the restore-target lookup) depend on that; only the HTTP routes always
  supply a page.
  
  Migration:
  
  ```ts
  // before — 0-based offset
  await storage.listVersions('docs/1', { limit: 25, offset: 50 })
  await manager.listVersions({ docName: 'docs/1', limit: 25, offset: 50 })
  // GET /collaboration/versions?doc=docs/1&limit=25&offset=50
  
  // after — 1-based page
  await storage.listVersions('docs/1', { page: 3, size: 25 })
  await manager.listVersions({ docName: 'docs/1', page: 3, size: 25 })
  // GET /collaboration/versions?doc=docs/1&page=3&size=25
  ```
  
  The conversion is `page = offset / size + 1` (and `size = limit`). A custom `CollaborationStorage`
  implementation must be updated: `page.limit`/`page.offset` are gone, and it now computes its own
  offset from the 1-based `page.page`.

## 0.14.0

### Minor Changes

- aa33ea1: `GET /collaboration/versions` and `GET /collaboration/comments` no longer return every row.
  
  `LucidStorage.listVersions`/`listComments` had no `LIMIT`, so a long-lived, frequently-versioned
  or frequently-commented document came back as one ever-growing JSON array. Both routes now accept
  `limit`/`offset` query params, clamped server-side to `1..200` (default `50`) the same way
  `@adonis-agora/payments` already clamps its billing lists — an unbounded or negative value from the
  query string can no longer select the whole table.
  
  The bound is a new, optional third argument on `CollaborationStorage.listVersions`/`listComments`
  (`{ limit?, offset? }`). It is opt-in on purpose: omitting it still returns every row, which is what
  the drivers need internally to compute the next version's `seq` and to resolve a restore's target —
  only the HTTP route always supplies one. `InMemoryCollaborationStorage` and `FileSystemStorage` (the
  library's other two storages) implement the same optional bound, so a custom `CollaborationStorage`
  has one contract to satisfy across all three.
  
  Also: `LucidStorage.saveDocument`/`saveComment` ran a `SELECT ... first()` to decide insert-vs-update
  before writing — two round-trips per save, on every debounce flush of every actively-edited document
  (the Yjs driver debounces every 2s). Both now emit a single `insert(...).onConflict(...).merge(...)`,
  the same upsert idiom `saveVersion` already used for its own conflict handling. Behaviour is
  unchanged (a save on an existing row still updates, `created_at` is still preserved); this is a
  round-trip reduction, not a semver-relevant API change on its own.

## 0.13.0

### Minor Changes

- 50016c7: A `load` hook per document, and a public API for the live document.
  
  `documents` entries take a `load({ docName, params })` — the document's **first** content, asked
  for only when the storage has never stored that name, and persisted before the document is served.
  Return the engine's binary state (`Y.encodeStateAsUpdate`, `A.save`), a `Y.Doc` on the Yjs engine,
  or `null` for "nothing to seed"; `params` is typed from the pattern key exactly like `authorize`'s.
  It runs once per document rather than once per connection, a throw is reported and opens the
  document empty instead of failing the handshake, and two connections racing on a new document seed
  it once. Both self-hosted engines have it.
  
  It exists because the alternative is not "the app seeds it": it is "the app seeds it from a request
  it believes precedes the WebSocket". Losing that race is destructive rather than merely wrong — the
  editor mounts against an empty CRDT document, that is what it shows, and the first autosave writes
  the emptiness over the text in the database.
  
  `CollaborationManager` gains `withLiveDocument({ docName, run })`, `hasLiveDocument({ docName })`
  and `getVersionState({ docName, versionId })`. `withLiveDocument` lends the real in-process
  document to a callback — an external change (a Drive webhook, a cron) has to merge into the
  instance people are typing into, and `getDocumentState` only ever hands out a copy — and answers
  `{ live: true, value }` or `{ live: false, reason }`, so a document nobody has open, or one on an
  engine that syncs elsewhere, is an answer instead of an invalid cast. The app that needed this was
  reaching `manager.drivers.get('yjs').liveDoc(name)` through a cast onto two private fields.
  
  Fixes a silent bug in the Yjs driver on the way: `onLoadDocument` returned `{ document }`, the
  Hocuspocus v1 shape, and Hocuspocus 4 applies the hook's result only when it is a `Y.Doc` or a
  `Uint8Array` — so the persisted state was read, handed to a branch that ignored it, and every
  socket got an empty document. Only a test calling the hook directly could still see it "work".
  
  `YjsDriver.liveDoc` and `YjsDriver.versionState` were private; they are now `liveDocument` and
  `getVersionState`, the latter on the `CollaborationDriver` contract (implemented by all three
  drivers). Nothing on `CollaborationManager` changed shape — `getDocumentState`, `getDocumentText`,
  `listVersions` and the rest keep working exactly as before.
- 50016c7: `issueCollaborationToken` and `initialTokens` — the token round-trip in front of the socket, removed.
  
  Opening a document was two serialized requests: `GET /collaboration/token`, and only then the
  WebSocket. Nothing of the text could arrive until both finished — and the first of them went to the
  server that had just rendered the page and already knew the whole answer.
  
  - **Server.** `issueCollaborationToken({ ctx, docName })` (or `{ user, docName }`) issues the
    credential outside the route, for a controller to hand to the page it is rendering. It runs
    `authorize`, resolves the document's engine through the manager and builds `wsUrl` through the
    same function the endpoint calls — a token minted from a controller is byte-for-byte the one the
    route would have issued for that caller. A shortcut that skipped the permission check because it
    was reached from a controller would be a hole, not a shortcut. It throws (`CollabUnauthorizedError`,
    `CollabForbiddenError`) rather than returning a response: in a page controller there is none to
    return, and a render that fails is better than an editor shown to someone who may not read it.
  - **Client.** `<CollaborationProvider initialTokens={{ [docName]: collabToken }}>` and
    `useCollabDoc({ docName, token })`. The transport is built at mount with no HTTP request in front
    of it.
  - **Used once, deliberately.** Reconnects still fetch a fresh token: a credential minted at render
    time is exactly the one that has expired by the time a socket drops, and re-fetching is what
    re-runs `authorize` and makes revocation take effect. A pre-issued token that is malformed or
    already dead is discarded and the session fetches one as it always did — a stale page prop can
    cost the first paint, never the connection.
  - `IssuedToken` (and the `/token` response) gained `expiresAt` for the formats that have an expiry,
    so the client can recognise a dead page prop without opening a socket to find out. The self-hosted
    base64 format still has none: `authorize` re-runs on the handshake, so it is a claim, not a grant
    with a clock.
  
  Nothing changes for an app that passes no token: same request, same order, same behaviour.
- 50016c7: **BREAKING — security.** The self-hosted token is a signed credential now, not an unsigned claim.
  
  `issueToken` used to return `base64(JSON.stringify({ userId }))` for the `yjs` and `automerge`
  engines, and the drivers accepted anything that decoded to an object with a `userId` in it. That is
  not a credential: **a client with no session, no cookie and no login could connect with
  `base64({"userId":"<someone else's id>"})`, be authorized as that person by the app's own
  `authorize` rule, and write into their document.** Verified against the published library, not
  theorised. The token also never expired and could not be revoked, and the WebSocket upgrade runs
  outside the HTTP middleware stack, so no app-side middleware was standing in front of it.
  
  If you run `yjs` or `automerge` with `@adonis-agora/collaboration` ≤ 0.12, treat this as an
  urgent upgrade: any document reachable to an attacker who can guess a user id and a document name
  was readable and writable by them.
  
  **What changed**
  
  - The self-hosted token is an HS256 JWT over `{ userId, docName, user?, iat, exp }`, the same wire
    format the edge already used. The handshake checks the **signature**, the **expiry** (5 minutes,
    `COLLAB_TOKEN_TTL_SECONDS`, matching the edge) and the **document** before `authorize` is
    consulted at all — a token issued for one document does not open another, since the client is the
    one choosing the name it connects to. Signature comparison is constant-time.
  - Both self-hosted drivers verify: `YjsDriver.onAuthenticate` and the `AutomergeDriver` upgrade
    handler (which now answers `4001` for a token that fails verification and `4503` when the server
    has no key).
  - Presence no longer re-decodes the raw token. The Yjs driver publishes the verified identity as the
    connection context and fills the roster from it in `connected`; the old `onConnect` path decoded
    `?token=` a second time, unauthenticated, so a forged name reached the roster even with a checked
    handshake.
  - `verifyPartyKitToken` takes the expected `docName` and enforces it, and the published worker
    template compares the claim against the room it is connecting to. The edge had the same hole: the
    signature was checked, the room was not.
  - `IssuedToken.expiresAt` is now reported for self-hosted tokens too, so a pre-issued page prop can
    be discarded by the client without opening a socket.
  
  **What you have to do**
  
  - Nothing, in a normal AdonisJS app: the signing key is derived from `appKey` (domain-separated), so
    a project with `APP_KEY` set keeps working. Set `tokenSecret` in `config/collaboration.ts` for a
    dedicated key.
  - **If you construct `CollaborationManager` yourself**, pass `tokenSecret` — or run inside a booted
    app so `appKey` is readable. With no key anywhere the library refuses to issue *and* refuses to
    accept tokens (`CollabTokenSecretMissingError`, naming what to set). There is deliberately no flag
    to accept the old format: it would reopen exactly this hole.
  - **If you build a driver directly**, `SelfHostedDriverOptions.tokenSecret` is required.
  - Tokens in the old format stop being accepted. Connected clients reconnect and fetch a new one, so
    the visible cost of upgrading is one reconnect.
  - `parseLegacyToken` is gone. `verifyCollabToken(token, secret, docName)` and
    `verifySelfHostedToken(token, docName, secret?)` replace it; `signCollabToken`,
    `resolveTokenSecret` and `COLLAB_TOKEN_TTL_SECONDS` are exported alongside them.
    `PARTYKIT_TOKEN_TTL_SECONDS` still exists and is the same number.

### Patch Changes

- 50016c7: `defaultResolveUser` answers 401 for a caller the app considers authenticated (authkit).
  
  The resolver exists so that no app has to bolt a global middleware onto a hardcoded `/collaboration`
  prefix: it calls `check()`/`authenticate()` itself and then reads `ctx.auth.user`. But
  `@adonis-agora/authkit` resolves the user **on demand** — `check()` verifies the session and returns
  `true`, and `ctx.auth.user` stays `undefined` forever, because the user only materialises when
  something asks for it. So the routes 401'd, and every app hitting this wrote the same three-line
  `resolveUser` calling `getUserOrFail()` by hand — the same call its own controllers make.
  
  It now asks: after `check()`/`authenticate()`, when `auth.user` is still empty it tries `getUser()`
  (absence reported by returning nothing) and then `getUserOrFail()` (absence reported by throwing).
  Both steps are needed — one auth stack fills `user` as a side effect, another only answers a direct
  question, and the point of this resolver is that no app has to know which one it installed.
  
  Still fails closed, and still never 500s: a throwing `getUserOrFail()` is an absent user and a 401,
  and an id that stringifies to nothing is a 401 too — an "empty" caller must never reach `authorize`,
  where a blank id could match a rule.
  
  A patch: no API changed and no app needs to do anything. A hand-written `resolveUser` keeps working
  and can now be deleted.

## 0.12.0

### Minor Changes

- e911a53: `defineCollection(prefix, declaration?)` and a boot-time warning for patterns without a `:segment`.
  
  A `documents` pattern only matches many documents when it has a `:segment` — a bare `'whiteboards'`
  matches exactly one document named `whiteboards`, and `whiteboards/42` falls through to the globals.
  That rule lived only inside the matcher, and getting it wrong was silent.
  
  - `...defineCollection('whiteboards', { engine, authorize })` declares `'whiteboards/:id'` with
    `params.id` typed, so the common shape cannot be written without the `:id`. The prefix is the
    literal part of the name; a `:param` or a leading/trailing `/` throws.
  - `CollaborationManager` warns once at boot for every declared pattern that has no `:segment`,
    naming the pattern and the fix (`logger.warn` when the installed logger has one, else
    `console.warn`). `CollabLogger` gains an optional `warn`.
  - `documentPatternParams(pattern)` and `reportCollaborationWarning` are exported.

## 0.11.0

### Minor Changes

- 20626af: Infer `authorize` params from the document pattern key.
  
  `defineConfig` is now generic over the keys of `documents`: the entry under
  `'whiteboards/:boardId'` receives `params: { boardId: string }`, and `params.id` there is a compile
  error instead of an `undefined` at runtime. A plain object literal is all an entry needs — the
  `defineDocument<{ id: string }>()` type parameter was redundant when it matched the key and silently
  wrong when it did not.
  
  `defineDocument` stays as an identity helper for declarations that live away from their key; an
  explicit `P` that contradicts the key it is attached to is now rejected at the config.
  `DocumentParams<Pattern>`, `CollabDocuments<Pattern>` and `CollaborationAppConfigFor<Pattern>` are
  exported for callers that want the shapes on their own.

## 0.10.1

### Patch Changes

- 1ac1a30: The Yjs WebSocket never reached Hocuspocus: `attach()` opened sockets nobody listened to

  `@hocuspocus/server` 4 does not listen on the socket it is given. `handleConnection` takes a
  `WebSocketLike` — `send`, `close`, `readyState`, no events — and returns a `ClientConnection`
  that the integrator has to feed with `handleMessage` and `handleClose`, which is exactly what
  the package's own `Server` does through its crossws hooks. The Yjs driver called
  `handleConnection` and dropped the return value.

  What that looked like from outside: the upgrade succeeded, the client reported `connected`, sent
  Auth + SyncStep1 + Awareness, and nothing ever came back — with a valid token or a bogus one.
  The server never ran `onAuthenticate`, never loaded a document, never stored one; a
  `createVersion` from the REST side found no live document and snapshotted an empty one. An app
  that "worked" this way for weeks had an empty `collab_documents` table and a history made of
  2-byte versions, while every editor opened blank on top of the text the app had saved elsewhere.

  `attach()` now wires the three hooks. A new test drives the real path — node HTTP server, the
  driver's upgrade handler, the same `HocuspocusProvider` a browser uses — and checks that the
  client syncs, that what it types reaches the live document and the storage, that a version is
  no longer 2 bytes, and that a bad token gets the socket closed instead of left hanging. Socket
  errors are reported through `reportCollaborationError` under the new `transport` scope.

- 88c3e5e: Say what ships out of the box, and stop forcing Excalidraw on apps that never render it

  `@excalidraw/excalidraw` was declared a **required** peer while `react` was marked optional —
  backwards on both counts. `ExcalidrawBoard` reaches for Excalidraw through a dynamic
  `await import()`, so an app that never renders a board never loads it; meanwhile `DocSession` and
  the REST client are framework-free, which is why `react` is optional and correctly so. Excalidraw
  is now optional too, and an app using this package for Tiptap or plain text installs neither.

  The docs index gained **What works out of the box** — the four sync engines and where each one's
  socket lives, the three editors with the peer each needs (and why rich text deliberately has no
  adapter), the three storages, and what presence costs. `docs_compile.spec.ts` fails when a shipped
  engine or storage is missing from that table, and parses every page with the compiler the docs site
  uses underneath — an unparseable page took the site's build down once, from a repo that had not
  changed.

## 0.10.0

### Minor Changes

- b44c00e: `useAutomergeDoc` reconnects, and two parameters the routes discard are gone

  **The Automerge hook opened one socket and never rebuilt it.** `ws.onclose` set `status` to
  `'disconnected'` and that was the end of it — the effect's deps (`docName`, `config`,
  `WebSocketImpl`) are all stable, so nothing ever ran again. Meanwhile `change()` went on mutating
  the local document and never sending it: a user typing into a document that had stopped syncing,
  with no state on the hook that could have told them.

  It now reconnects on the same terms as the Yjs `DocSession`, sharing its vocabulary rather than
  growing a second one — `MAX_RECONNECT_ATTEMPTS`, `isPermanentFailure` and the exhausted-budget error
  are now exported from `session.ts` and used by both. A fresh token per attempt, backoff from 1s
  capped at 15s, five attempts, reset by a connection that opens, and an exhausted budget that keeps
  the last real failure as its `cause`. A **permanent** failure is not retried at all: a `4000` /
  `4001` / `4003` close, or a document the server routes to another engine.

  **Changes made while disconnected are not dropped.** The protocol exchanges whole documents, so the
  local doc is its own outbox: the change is applied locally, counted, and the whole saved document is
  written the moment a socket is open again. Two new fields on the result make that visible —
  `pendingChanges` (local changes not yet written to the socket) and `synced` (the server's state has
  been merged on the _current_ connection, the Automerge counterpart of the Yjs flag). Disabling the
  editor on a disconnect is no longer the honest thing to do; showing `pendingChanges` is.

  **Breaking, small:** `userId` is gone from three client signatures, because the routes already
  ignored it in favour of the authenticated caller — `createVersion(config, docName, label)`,
  `createComment(config, input)` and `useComments().create({ space, anchor, body, authorName? })`. It
  was dead on the wire while reading as if it decided who the author was. Drop the argument; nothing
  else changes.

  **`CommentService.get(docName, commentId)`** is new. Authorizing a comment PATCH or DELETE resolved
  its one comment by listing the document's entire thread and filtering — correct, and O(n) in the
  comments, so the check got slower the longer the discussion got. `CollaborationStorage` gains an
  optional `getComment`, implemented by `LucidStorage` as an indexed single-row query; storages
  without it fall back to the old scan, now behind one call.

- b44c00e: Fix route registration, authorize in manual mode, comment permissions, restore semantics, presence wiring and failure visibility.

  **Route registration phase (behaviour change).** The provider registered the built-in REST routes in
  `ready()`, which runs _after_ `Server.boot()` has called `router.commit()` — the router drains its
  pending list there and refuses everything later, so the auto-registered `/collaboration/*` endpoints
  were silently orphaned and answered `404` in a served build while looking perfectly configured.
  Registration moved to `boot()`. The WebSocket attach stays in `ready()`, where it belongs: the node
  HTTP server does not exist before `start()`. A test now drives the real lifecycle order and pins
  both directions.

  **`authorize` in manual mode (behaviour change, security).** `resolveRuntime` read `authorize` only
  from the options, and only the provider passed it — so `collaborationRoutes(router)` called from
  `start/routes.ts` had none, and the absent variable failed in opposite directions in the same file:
  `guard()` fell to its deny literal (`403` for everyone on `/comments`, `/versions`, `/state`) while
  `issueToken` skipped the check entirely (`if (authorize) {…}`), handing any authenticated caller a
  token for any document. Now there is one resolution order — the explicit option, else the manager's
  rule (declared document → global `authorize` → deny), else the app config, else deny — and
  `issueToken` **throws `CollabForbiddenError` when it has no rule** instead of minting. Manual
  registration enforces exactly what the provider and the WebSocket handshake enforce.

  **`collaborationRoutes` is synchronous (API change).** It was `async` only to `await import()` the
  app config, and a `RouteGroup` closes as soon as its callback returns — so it could not be wrapped in
  `router.group(() => …)` and every consuming app wrote a global middleware matched against a
  hardcoded `/collaboration` prefix, which silently stopped protecting anything when `routes.prefix`
  changed. Config is now resolved lazily at request time and the function returns `void`; an existing
  `await collaborationRoutes(...)` still works. `defaultResolveUser` also calls `ctx.auth.check()`
  (or `authenticate()`) before reading `ctx.auth.user`, so a lazily-resolving auth stack produces a
  caller instead of a blanket `401`.

  **Comment mutations are author-or-elevated (behaviour change, security).** `PATCH`/`DELETE
/comments/:id` checked only the document-level `canComment` and then called
  `comments.resolve/remove`, which never look at `userId` — anyone who could comment could resolve or
  delete anyone else's thread. The rule is now explicit and exported as `canMutateComment`: the author
  may always mutate their own comment, anyone else needs `canWrite` on the document. An unknown
  comment id answers `404`.

  **`restoreVersion` honours its contract (behaviour change).** Both drivers did `void restoredBy` and
  overwrote the document without recording what they replaced, in the one operation of a version
  history that most needs to be undoable. A restore now writes the pre-restore state to the history
  first, as a version labelled `restored from #<seq>` attributed to `restoredBy`, and a bad
  `versionId` still fails before anything is written.

  **Presence is actually wired.** The provider built a `RedisPresenceStore` from `redisUrl` and the
  manager wrapped it in a `PresenceService`, but `#buildDriver` never passed `presence` into the driver
  options — the drivers' join/leave were dead code and `listPresence()` returned `[]` forever. It is
  forwarded now, and the driver's bookkeeping is keyed by **socket** instead of by document: the old
  `Map<docName, userId>` held one slot per document, so a second editor overwrote the first and either
  disconnect evicted both. A user with two tabs leaves the roster only when the last one closes. The
  Automerge driver feeds presence too.

  **Storage and authorize failures are visible, and denial is distinct from error.** The library took no
  logger and emitted no events; `onStoreDocument`/`beforeUnloadDocument` called `saveDocument` bare
  inside hooks that swallow throws, and a throw from `authorize` escaped `onAuthenticate` as a generic
  handshake failure — so an outage and a denial looked identical to the client, and an app-side
  database error inside the rule became an unbounded reconnect storm. New: `onCollaborationError`,
  `collaborationEvents`, `setCollaborationLogger` (the provider installs the Adonis logger when it can
  resolve one), and `CollabAuthorizationError`, thrown when the rule could not be evaluated, alongside
  `CollabForbiddenError` for an actual denial.

  **Document names are type-checkable.** `defineConfig` is generic, so the literal keys of `documents`
  survive instead of being widened to `string`, and the new `InferCollabDocumentNames<typeof config>`
  derives the union of declared patterns (`CollabDocumentNameFor` resolves one into a concrete name
  shape). The Assembler codegen hook only ever indexed `app/collaboration/documents`, which apps that
  declare documents inline in `config/collaboration.ts` never create; that limitation is now stated in
  the hook and the docs point at the config route.

  **Also:** `AutomergeDriver.close()` no longer hangs forever on a driver that was never attached
  (`this.wss?.close(cb)` never runs `cb` when there is no server). Docs corrected where they asserted
  the broken behaviour: `authorize` is evaluated **once per connection**, not "on every relevant
  permission change" — revoking access does not drop an open socket; the versions `POST` body has no
  `userId`; and the routes, presence and manual-mode pages describe what the code does.

## 0.9.1

### Patch Changes

- Fixes three bugs that broke the WebSocket collaboration path:

  **`@adonis-agora/collaboration`**

  - `yjs_driver.ts`: hook `beforeUnloadDocument` persists the Y.Doc to storage before `unloadDocument` destroys it. Without this, F5 on a doc without a pending debounce save loses all edits — Hocuspocus only fires `onStoreDocument` if a debounce was queued, otherwise it calls `unloadDocument` and silently destroys the in-memory Y.Doc.

  **`@adonis-agora/collaboration-client`**

  - `session.ts`: circuit breaker after 5 reconnect attempts. Without this, a failed `/collaboration/token` (e.g. missing DB table, broken auth) sends the client into an infinite retry loop, and each attempt fires Y.Doc updates that the Tiptap `Collaboration` extension listens to — React error #185 (`Maximum update depth exceeded`).
  - `use_collab_doc.ts`: `session.destroy()` in the `useEffect` cleanup. Without this, the Hocuspocus Provider queues callbacks (requestIdleCallback, setTimeout) that access the Y.Doc/Awareness after the component remounts (React 18 StrictMode, navigation) — `Cannot read properties of undefined (reading 'startTime')`, which also leads to React error #185.

## 0.9.0

### Minor Changes

- 16b8f4e: Add version retention to the library instead of the docs: `pruneVersions` on the storage SPI, `collaboration:prune` on the CLI.

  **The API.** `CollaborationStorage` gains
  `pruneVersions({ keep, docName?, dryRun? }): Promise<number>` — delete all but the `keep` most
  recent versions and return how many went. `keep` is counted **per document**, so a document
  versioned every minute never evicts the history of one versioned twice a year; `docName` narrows
  the run to one document and `dryRun` counts without deleting. `keep: 0` deletes every version,
  while a negative, fractional or `NaN` `keep` throws instead of silently wiping the history the
  caller meant to keep. Implemented in all three built-in storages, and exposed on the manager as
  `collaboration.current.pruneVersions({ keep })` for scheduling it from code.

  **The command.** `node ace collaboration:prune --keep=20 [--doc=<name>] [--dry-run]` prints how
  many versions it removed. The docs previously told you to run a hand-written
  `DELETE FROM collab_versions` for this; they no longer do.

  **Fixes found by running the Lucid storage against a real Postgres** (a new
  `pnpm test:integration` suite boots a throwaway container and runs the _published_ migrations):

  - `LucidStorage` could not insert anything through a real Lucid connection. `db.connection().from(table)`
    returns the SELECT builder, which has no `insert()` — so saving a document, a version or a comment
    threw `insert is not a function`. The three insert paths now use `.table(...)`, which is the insert
    builder on both Lucid and knex.
  - The lazy `CREATE TABLE IF NOT EXISTS` bootstrap crashed on any app that had run the published
    migrations: knex skips the table but still emits its `CREATE INDEX`, which fails with
    `relation "collab_comments_doc_name_space_index" already exists`. Existing tables are now left
    alone.

  **Custom storages** must implement `pruneVersions` — the custom-storage guide documents the
  per-document contract, including the worked example.

### Patch Changes

- 0a8550a: **fix(lucid): lazy resolve db facade to avoid boot-time race**

  The static `import dbFacade from '@adonisjs/lucid/services/db'` evaluated the
  module before the Lucid provider had registered the facade, so `dbFacade` was
  `undefined` and every `LucidStorage` operation crashed with
  `Cannot read properties of undefined (reading 'connection')`.

  Replaced the static import with a dynamic `import()` inside `knex()`, cached
  in a static field. The first call to any storage method (e.g. `saveDocument`,
  `loadDocument`) resolves the facade lazily — by then the app is fully booted
  and the facade is available.

  The constructor still accepts an optional `db` argument for tests that provide
  a mocked or real connection directly.

## 0.8.0

### Minor Changes

- 4f4a622: Enforce the document permissions, fix the wiring that made declared documents a no-op, and rewrite the docs.

  **Permissions are now enforced, not just reported.** `canWrite: false` makes the sync connection
  read-only (Hocuspocus connection config on Yjs, dropped inbound messages on Automerge) — the client
  still receives every edit, its own are ignored. The built-in REST routes resolve the caller and
  check the matching permission before touching anything: `canRead` to read comments, versions and
  state; `canWrite` to create or restore a version; `canComment` to write a comment. A comment is
  attributed to the authenticated user, and a `userId` in the request body is ignored.

  Apps mounting these routes without auth middleware will now get `401` instead of unauthenticated
  access — set `routes.middleware`.

  **Fixes:**

  - `config.documents` was never forwarded from the provider to the manager, so every `defineDocument`
    declaration was silently ignored — per-document `engine` and `authorize` never applied. The REST
    token endpoint also used only the global `authorize`, which bypassed per-document rules entirely
    on the edge engines.
  - The published migrations created a different schema from the one `LucidStorage` queries
    (`document_name` vs `doc_name`, no `state` column), so running them broke every read.
  - `LucidStorage` discarded version snapshots and `loadVersionSnapshot` returned the current
    document, making `restoreVersion` and `diffVersions` silent no-ops.
  - `lucidStorage()` defaulted to a hard-coded connection name; it now falls back to the app's default
    connection.

  **Client:** `useAwareness` also returns the `awareness` channel, which is what Tiptap's
  `CollaborationCursor` needs to publish the local caret.

### Patch Changes

- d6e162e: **fix(yjs): seed persisted documents via `onLoadDocument`**

  The YjsDriver wired `onStoreDocument` (persist) but never `onLoadDocument`. Without
  that hook Hocuspocus creates an **empty in-memory Y.Doc on every connection**, so a
  previously saved document always came back blank to clients (and got overwritten on
  the next save). A whiteboard/text doc that was saved would reopen vazio/empty on reload.

  `onLoadDocument` now loads the stored state via the configured storage and seeds the
  doc before serving it (no-op when nothing was persisted yet). Added a regression test
  (`yjs_driver_persist.spec.ts`) covering both paths.

## 0.2.0

### Minor Changes

- badb9f7: New `partykit` engine: edge sync via Cloudflare Workers + Durable Objects. Includes `PartyKitDriver` (HTTP client of the worker's onRequest API), HS256 JWT helpers (`signPartyKitToken`/`verifyPartyKitToken`), worker template published by the new `collaboration:init` command, and `config.partykit.{roomHost,jwtSecret,party,fetchTimeoutMs}`.

  New ace commands: `collaboration:init` (base directories, migrations, PartyKit worker scaffold) and `make:collab-document <name>` (shared per-document types with spaces + anchor kinds). Commands are registered automatically by `configure` via the new `./commands` export.

  Built-in REST endpoints (token, comments CRUD, versions, binary state) are now registered automatically by the provider under `/collaboration`. Set `routes.enabled = false` to take manual control with the new `collaborationRoutes(router, options)` export — supports custom prefix, middleware/guards and a pluggable `resolveUser`. The binary state POST is protected by a shared worker secret.

  AdonisJS v7 codegen integration: an Assembler `init` hook generates `.adonisjs/collaboration/documents.ts`, a typed registry (`CollabDocumentName`, `CollabDocumentDefinition`) refreshed by `node ace codegen` / dev server / build.

  Refactor — seams made real:

  - Comments now flow through a single seam: `manager.comments`. Drivers no longer accept, store or delegate comment operations (12 pass-through methods removed). This also fixes a latent bug where manager and drivers held separate in-memory storage instances when none was configured.
  - New `auth/token` module (`issueToken`, `parseLegacyToken`, `buildWsUrl`, `signPartyKitToken`, `verifyPartyKitToken`) replaces six scattered token implementations; the REST `/token` endpoint now enforces `config.authorize` (403 on denial) — previously it was bypassed off the WS path.
  - Drivers take narrow dependency objects (`SelfHostedDriverOptions`, `PartyKitDriverOptions`) instead of the whole `CollaborationConfig`.
  - Removed dead `PresenceService` (+ ioredis dependency) and the duplicated REST controller/routes stubs — manual mode uses `collaborationRoutes()` directly.

  New engines and client surfaces:

  - `partyserver` engine: client transport (`PartyServerCollabTransport`) for the self-hosted Cloudflare Workers stack via `y-partyserver/provider`; token issuance treats it like the partykit edge engine.
  - Automerge on the client: new `useAutomergeDoc(docName)` hook speaking the server driver's binary protocol directly (initial full save, debounced local saves, CRDT merge) — intentionally outside the Y.Doc-centric hooks, since Automerge docs cannot back Tiptap/awareness.

## 0.1.1

### Patch Changes

- 30b5ec1: Initial release — CRDT collaboration for AdonisJS (Yjs/Hocuspocus + Automerge drivers), LucidStorage, generic anchored comments (CommentAnchor), Redis presence.
