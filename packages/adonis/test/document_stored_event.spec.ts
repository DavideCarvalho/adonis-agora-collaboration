import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { CollaborationManager } from '../src/collaboration_manager.js';
import { YjsDriver } from '../src/drivers/yjs/yjs_driver.js';
import { publishDocumentStored } from '../src/observability.js';
import { InMemoryCollaborationStorage } from '../src/storage/in_memory_storage.js';
import { TEST_TOKEN_SECRET } from './helpers/token.js';

const EMIT = Symbol.for('@agora/diagnostics:emit');
const slot = globalThis as Record<symbol, unknown>;
const DOC = 'notes/1';

describe('agora:collaboration:document.stored', () => {
  let events: unknown[][];
  beforeEach(() => {
    events = [];
    slot[EMIT] = (...args: unknown[]) => events.push(args);
  });
  afterEach(() => {
    delete slot[EMIT];
  });

  function setup() {
    const storage = new InMemoryCollaborationStorage();
    const driver = new YjsDriver({
      authorize: async () => ({ canRead: true, canWrite: true, canComment: true }),
      tokenSecret: TEST_TOKEN_SECRET,
      storage,
      path: '/collab',
    });
    const { hocuspocusConfig } = driver as unknown as {
      hocuspocusConfig: { onStoreDocument(payload: unknown): Promise<unknown> };
    };
    const document = new Y.Doc();
    document.getText('content').insert(0, 'hello');
    const store = () => hocuspocusConfig.onStoreDocument({ documentName: DOC, document });
    return { storage, document, store };
  }

  it('says which document has new content, and nothing when there is none', async () => {
    const { document, store } = setup();
    await store();
    await store();
    expect(events).toEqual([['collaboration', 'document.stored', { docName: DOC }]]);
    document.getText('content').insert(0, 'oh, ');
    await store();
    expect(events).toHaveLength(2);
  });

  it('says it for a snapshot saved from outside, as the PartyKit worker does', async () => {
    const manager = new CollaborationManager({
      storage: new InMemoryCollaborationStorage(),
    } as never);
    await manager.persistDocument({ docName: DOC, state: new Uint8Array([0, 0]) });
    expect(events).toEqual([['collaboration', 'document.stored', { docName: DOC }]]);
  });

  it('says nothing when the save failed', async () => {
    const { storage, store } = setup();
    storage.saveDocument = async () => {
      throw new Error('down');
    };
    await expect(store()).rejects.toThrow('down');
    expect(events).toEqual([]);
  });

  it('never breaks a save, with a failing subscriber or without diagnostics', async () => {
    slot[EMIT] = () => {
      throw new Error('subscriber');
    };
    await setup().store();
    delete slot[EMIT];
    expect(() => publishDocumentStored(DOC)).not.toThrow();
  });
});
