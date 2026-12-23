# @adonis-agora/collaboration-client

## 1.0.3

### Patch Changes

- fix(deps): update dependency @automerge/automerge to v3.6.0 ([#287](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/287))

## 1.0.2

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.11.0 ([#276](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/276))

## 1.0.1

### Patch Changes

- [#265](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/265) [`e347bfa`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/e347bfa981bf96f407de3f6c9f15c2231d7ff57d) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - chore(deps): refresh dependency versions within patch/minor ranges.

## 1.0.0

### Major Changes

- [#172](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/172) [`abef88a`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/abef88a50cea6c87940c5d0be677e704b8fa3002) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `GET /comments` and `GET /versions` use the `@adonis-agora/filter` list format: `filter[space]`, `sort` (`createdAt`/`-createdAt` for comments, `seq`/`-seq` for versions), 1-based `page` + `size`, answered as `{ data, meta: { total, perPage, currentPage, lastPage, firstPage } }`. An unknown filter field or sort answers `400`. `order` and the flat `space` param are gone. Storages may implement the optional `countVersions` / `countComments`; the manager gains `countVersions({ docName })` and `comments.count(docName, space?)`.
  
  The client's `listComments(config, docName, { space?, sort?, page?, size? })` and `listVersions(config, docName, { sort?, page?, size? })` return `OffsetPage<T>`; `useComments` / `useVersions` take `sort` instead of `order` and return `meta`.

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

### Patch Changes

- [#189](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/189) [`670498e`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/670498e2015c3d9b09cad227fc48613c0f97bc8b) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `useAwareness` no longer re-renders when a remote cursor moves and the connection status is unchanged.

- [`2ce3220`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/2ce3220f5bcc46e2aba191525f0e5e5ac9b4c9d4) Thanks [@github-actions[bot]](https://github.com/github-actions%5Bbot%5D)! - fix(deps): update hocuspocus monorepo to v4.9.0 ([#206](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/206))

## 1.0.0-rc.3

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.9.0 ([#206](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/206))

## 1.0.0-rc.2

### Patch Changes

- [#189](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/189) [`670498e`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/670498e2015c3d9b09cad227fc48613c0f97bc8b) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `useAwareness` no longer re-renders when a remote cursor moves and the connection status is unchanged.

## 1.0.0-rc.1

### Major Changes

- [#172](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/172) [`abef88a`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/abef88a50cea6c87940c5d0be677e704b8fa3002) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - `GET /comments` and `GET /versions` use the `@adonis-agora/filter` list format: `filter[space]`, `sort` (`createdAt`/`-createdAt` for comments, `seq`/`-seq` for versions), 1-based `page` + `size`, answered as `{ data, meta: { total, perPage, currentPage, lastPage, firstPage } }`. An unknown filter field or sort answers `400`. `order` and the flat `space` param are gone. Storages may implement the optional `countVersions` / `countComments`; the manager gains `countVersions({ docName })` and `comments.count(docName, space?)`.
  
  The client's `listComments(config, docName, { space?, sort?, page?, size? })` and `listVersions(config, docName, { sort?, page?, size? })` return `OffsetPage<T>`; `useComments` / `useVersions` take `sort` instead of `order` and return `meta`.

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

## 0.10.4

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.8.0 ([#144](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/144))

## 0.10.3

### Patch Changes

- [#141](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/141) [`58fcfc0`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/58fcfc0cadb6800f517637f1341eab27c02b1513) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Self-hosted Yjs re-runs `authorize` on open sockets. It used to run only at the handshake, so a user removed from a document kept writing to it until they disconnected. Once a socket's permission is older than the new `reauthorizeEveryMs` option (default 30 s; `0` keeps the old behaviour), the next message is checked before it is applied. Losing `canWrite` makes the socket read-only, losing `canRead` closes it, and an `authorize` that throws makes it read-only until a later check succeeds.
  
  Creating a comment no longer takes `authorName` from the request body: the name, like the `userId`, now comes from the authenticated user. Before, anyone could post a comment under someone else's name. On the client, `authorName` in `useComments().create` is deprecated and ignored.

## 0.10.2

### Patch Changes

- [#137](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/137) [`75da6c4`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/75da6c480a759a043fb66ae2167f9a4f56ec9f78) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - perf: `useAwareness` (and `useCollabEditor`, which uses it) keeps the same `peers` array when an awareness change does not alter any peer's `clientId`, `userId`, `name` or `avatarUrl`. Remote cursor and selection moves fire awareness `change` on every keystroke; they no longer re-render the component that renders the peer list.

## 0.10.1

### Patch Changes

- [#135](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/135) [`718d1cc`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/718d1cce9bfd30f2c1f3bc77603a9bd6d230915e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Automerge: clients and server exchange change chunks instead of whole documents. `useAutomergeDoc` asks for them with `?sync=changes`; the server acknowledges with a text frame and from then on both sides send only the changes the other lacks. Sockets that do not ask (older clients) keep sending and receiving whole documents, and a new client against an older server keeps sending whole documents, so mixed versions keep working in the same room. The server applies both shapes with `A.loadIncremental` and never forwards a payload that adds nothing.
  
  Automerge rooms are now saved and dropped from memory when their last client leaves, `close()` writes pending saves instead of cancelling them (and no longer hangs while sockets are open), and a document edited without pause is saved at least every 10 seconds.
  
  A socket whose presence join fails, or that closes while the join is in flight, is now taken out of its room (which can then be dropped) and its possibly half-written roster entry is removed, unless the user still has another tab on the document.

## 0.10.0

### Minor Changes

- [#114](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/114) [`99f41b1`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/99f41b15149ab818768911b454005d89ac265918) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Drop Node.js 20 and 22: `engines.node` is now `>=24`. Node 20 reached end-of-life on 2026-04-30, and AdonisJS 7, which these packages require as a peer, needs Node 24 or later (`@adonisjs/core` declares `engines.node >=24.0.0`). The supported lines are the ones Node still maintains that AdonisJS 7 accepts: 24 and 26, both tested in CI.

## 0.9.2

### Patch Changes

- fix(deps): update hocuspocus monorepo to v4.7.1 ([#109](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/109))

## 0.9.1

### Patch Changes

- fix(deps): update dependency yjs to v13.6.33 ([#77](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/77))

## 0.9.0

### Minor Changes

- [#70](https://github.com/DavideCarvalho/adonis-agora-collaboration/pull/70) [`0bd3a4f`](https://github.com/DavideCarvalho/adonis-agora-collaboration/commit/0bd3a4f7aadc6ff5071f8f445d8e59e120b105d8) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Upstream two changes the Entre Textos app carried as a local patch.
  
  - `DocSession.pause()` / `resume()`: latches the transport closed while keeping the `Y.Doc`, so
    no remount, `retain()`, subscriber or reconnect timer reopens it until `resume()` — which
    reconnects only when a consumer is still mounted. `stop()` alone is undone by the next mount.
  - **Breaking:** `useAutomergeDoc` moves off the root entry to
    `@adonis-agora/collaboration-client/automerge`. Re-exported from the root, Automerge's WASM was
    loaded eagerly by every Yjs-only app during hydration.

## 0.8.3

### Patch Changes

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

## 0.8.2

### Patch Changes

- fix(deps): update dependency @automerge/automerge to v3.5.0 ([#60](https://github.com/DavideCarvalho/adonis-agora-collaboration/issues/60))

## 0.8.1

### Patch Changes

- 9ac2e62: Describe when `preIssuedTokenExpiry` can return `undefined` in terms of what the issuer reports today

## 0.8.0

### Minor Changes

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

## 0.7.1

### Patch Changes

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

## 0.7.0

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

- b44c00e: Fix the session lifecycle, Excalidraw erase, awareness, and SSR; add a `synced` signal.

  **Session lifecycle (behaviour change).** `useCollabDoc` used to call `session.destroy()` in its
  effect cleanup while the provider's map kept the destroyed session, so a remount (Inertia client
  navigation back to the page, React StrictMode) got a corpse whose `start()` short-circuited on the
  cached start promise — a dead editor stuck on `connecting` with no error. Sessions are now
  **reference counted**: mounting retains, unmounting releases, and the last release tears down the
  transport and the reconnect timer but **keeps the `Y.Doc`**, so a remount reconnects onto the same
  document. That is also what stops the Hocuspocus provider's queued callbacks from touching a
  destroyed doc and driving Tiptap's `Collaboration` extension into React error #185. `destroy()` is
  now terminal: it destroys the doc and evicts itself from the provider's map, and
  `getOrCreateSession` never returns a destroyed session, and a token response that arrives after a
  stop/start cycle is discarded instead of building a second transport on the same document. New on
  `DocSession`: `retain()`, `release()`, `stop()`, `refCount`, `isDestroyed`, `synced`,
  `getSnapshot()`.

  **`synced`.** The transports only mapped Hocuspocus's `status`, so `'connected'` meant "socket
  open", not "initial state applied", and gating `editable` on it turned an editor read-only on any
  dropped WebSocket. `useCollabDoc`/`useCollabEditor` now return `synced`, wired to Hocuspocus's
  `synced` event (and reset when the socket drops); transports that cannot report it fall back to the
  status. The docs now recommend gating the _initial_ paint on `synced` and leaving `editable` alone
  on a disconnect.

  **`useExcalidrawSync` accepts what `useCollabDoc` returns.** It was typed `doc: CollabDoc | null`
  while `useCollabDoc` returned a `Y.Doc`, so the example in its own docblock did not typecheck and
  threw `doc.read is not a function` when forced. It now accepts either, `useCollabDoc` also returns
  a `collabDoc` view, and the docblock example is real code.

  **Excalidraw erase.** The mount restore and the remote handler were gated on
  `scene.elements.length > 0`, which conflates "no document yet" with "an empty board" — select-all +
  delete never propagated to other clients and never survived a reload. Both now test whether the key
  exists. The last-write-wins limitation of the single-key scene is documented rather than changed.

  **`useAwareness`.** The `'change'` listener was bound at effect-run time, before `fetchToken`
  resolved, so it subscribed on `null` and presence only refreshed on status transitions; the session
  now notifies when the transport appears, and the hook rebinds across every transport rebuild. Adds
  `setLocalState` / `setLocalStateField` and a `user` option — without them the `user` field that
  `peers` reads could not be populated through the public API — and re-publishes the local state
  after a reconnect.

  **SSR.** `useCollabDoc`, `useComments`, `useVersions` and `useAutomergeDoc` created a session (and a
  `Y.Doc`) in the render body, leaking one per server render; session creation is now lazy and a no-op
  off the browser.

  **`baseUrl` is optional**, matching `resolveBaseUrl`'s long-standing `location.origin` fallback.

  `useCollabEditor` no longer rebuilds its `CollabDoc` wrapper on every render (which re-subscribed
  the `Y.Doc` listener each time) and caches its snapshot by document version instead of
  `JSON.stringify(scene)`.

### Patch Changes

- b44c00e: A permanent failure is no longer retried, and no longer loses its reason

  An engine this package has no client for, a document the server refuses, a config that
  cannot build a transport — none of those can succeed on a retry. The session scheduled one
  anyway, and after the fifth attempt `#scheduleReconnect` REPLACED `error` with
  "reconnect: exceeded 5 attempts". So the reader was left holding the one fact they can do
  nothing about, while the one that named the actual problem had been discarded.

  Permanent failures now stop at the first attempt, and when a retryable one does exhaust its
  budget the message carries the last real failure and sets it as `cause`.

## 0.6.0

### Minor Changes

- 2b52ea9: **feat: `useExcalidrawSync` hook + `ExcalidrawBoard` component**

  Nova integração oficial entre o collaboration-client e o Excalidraw, sem depender
  de pacotes de terceiros (`y-excalidraw`).

  - `useExcalidrawSync({ doc, excalidrawAPI })` — liga a API imperativa do
    Excalidraw a um `CollabDoc` (Yjs). Desenho local → Y.Map.set; mudança remota
    → updateScene; montagem → restaura estado salvo.
  - `ExcalidrawBoard({ docName, baseUrl, getHeaders })` — componente pronto, já
    com `CollaborationProvider`, lazy load, CSS, pt-BR.

  Uso:

  ```tsx
  import { ExcalidrawBoard } from "@adonis-agora/collaboration-client";

  <ExcalidrawBoard
    docName="whiteboards/meu-id/canvas"
    baseUrl="https://api.app"
    getHeaders={() => ({ cookie: document.cookie })}
  />;
  ```

  Ou com hook separado:

  ```tsx
  const [api, setApi] = useState(null)
  const { doc } = useCollabDoc({ docName })
  useExcalidrawSync({ doc, excalidrawAPI: api })
  <Excalidraw excalidrawAPI={setApi} />
  ```

## 0.5.3

### Patch Changes

- Fixes three bugs that broke the WebSocket collaboration path:

  **`@adonis-agora/collaboration`**

  - `yjs_driver.ts`: hook `beforeUnloadDocument` persists the Y.Doc to storage before `unloadDocument` destroys it. Without this, F5 on a doc without a pending debounce save loses all edits — Hocuspocus only fires `onStoreDocument` if a debounce was queued, otherwise it calls `unloadDocument` and silently destroys the in-memory Y.Doc.

  **`@adonis-agora/collaboration-client`**

  - `session.ts`: circuit breaker after 5 reconnect attempts. Without this, a failed `/collaboration/token` (e.g. missing DB table, broken auth) sends the client into an infinite retry loop, and each attempt fires Y.Doc updates that the Tiptap `Collaboration` extension listens to — React error #185 (`Maximum update depth exceeded`).
  - `use_collab_doc.ts`: `session.destroy()` in the `useEffect` cleanup. Without this, the Hocuspocus Provider queues callbacks (requestIdleCallback, setTimeout) that access the Y.Doc/Awareness after the component remounts (React 18 StrictMode, navigation) — `Cannot read properties of undefined (reading 'startTime')`, which also leads to React error #185.

## 0.5.0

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

## 0.2.0

### Minor Changes

- badb9f7: First release. React hooks for the Adonis collaboration package: `useCollabDoc` (Y.Doc + connection status with per-doc session caching), `useAwareness` (presence peers), `useComments` and `useVersions` (REST-backed anchored comments and version control). Transports are auto-selected from the server engine (Hocuspocus self-hosted or PartyKit edge) and can be overridden via a custom `createTransport` factory.
