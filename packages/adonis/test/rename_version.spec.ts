import * as A from '@automerge/automerge';
import { describe, expect, it } from 'vitest';
import { CollaborationManager } from '../src/collaboration_manager.js';
import { AutomergeDriver } from '../src/drivers/automerge/automerge_driver.js';
import { PartyKitDriver } from '../src/drivers/partykit/partykit_driver.js';
import { YjsDriver } from '../src/drivers/yjs/yjs_driver.js';
import { withCodec } from '../src/storage/codec.js';
import { InMemoryCollaborationStorage } from '../src/storage/in_memory_storage.js';
import type { CollabVersion } from '../src/types.js';
import { TEST_TOKEN_SECRET } from './helpers/token.js';

const allow = async () => ({ canRead: true, canWrite: true, canComment: true }) as const;
const DOC = 'researches/42/writing';

const version = (seq: number, label: string | null = null): CollabVersion => ({
  id: `v${seq}`,
  seq,
  createdAt: new Date(2026, 0, 1, 0, seq).toISOString(),
  createdBy: 'u_author',
  label,
});

describe('renameVersion', () => {
  it('InMemory renames only the label and keeps snapshot, seq and author', async () => {
    const storage = new InMemoryCollaborationStorage();
    const original = version(1, null);
    await storage.saveVersion(DOC, original, new Uint8Array([7, 8]));

    const renamed = await storage.renameVersion!(DOC, 'v1', 'revisão da banca');
    expect(renamed).toEqual({ ...original, label: 'revisão da banca' });
    expect((await storage.listVersions(DOC))[0]).toEqual({
      ...original,
      label: 'revisão da banca',
    });
    expect(await storage.loadVersionSnapshot(DOC, 'v1')).toEqual(new Uint8Array([7, 8]));

    // Clearing the label with null works too.
    expect(await storage.renameVersion!(DOC, 'v1', null)).toEqual(original);
  });

  it('returns null when the document has no such version (and never touches another doc)', async () => {
    const storage = new InMemoryCollaborationStorage();
    await storage.saveVersion(DOC, version(1), new Uint8Array([1]));

    expect(await storage.renameVersion!(DOC, 'missing', 'x')).toBeNull();
    expect(await storage.renameVersion!('other/doc', 'v1', 'x')).toBeNull();
    expect((await storage.listVersions(DOC))[0]!.label).toBeNull();
  });

  it('forwards through the codec wrapper when the inner storage supports it', async () => {
    const inner = new InMemoryCollaborationStorage();
    await inner.saveVersion(DOC, version(1), new Uint8Array([1]));
    const codec = {
      encode: async (value: unknown) => value,
      decode: async (value: unknown) => value,
    };
    const storage = withCodec(inner, codec);

    expect(await storage.renameVersion!(DOC, 'v1', 'com codec')).toMatchObject({
      id: 'v1',
      label: 'com codec',
    });
  });

  it('drivers delegate to storage.renameVersion', async () => {
    const yjsStorage = new InMemoryCollaborationStorage();
    const yjs = new YjsDriver({
      authorize: allow,
      tokenSecret: TEST_TOKEN_SECRET,
      storage: yjsStorage,
    });
    await yjsStorage.saveVersion(DOC, version(1), new Uint8Array([1]));
    expect(await yjs.renameVersion!(DOC, 'v1', 'yjs label')).toMatchObject({ label: 'yjs label' });
    await yjs.close();

    const automergeStorage = new InMemoryCollaborationStorage();
    const automerge = new AutomergeDriver({
      authorize: allow,
      tokenSecret: TEST_TOKEN_SECRET,
      storage: automergeStorage,
    });
    await automergeStorage.saveVersion(DOC, version(1), A.save(A.from({ content: 'x' })));
    expect(await automerge.renameVersion!(DOC, 'v1', 'automerge label')).toMatchObject({
      label: 'automerge label',
    });
    await automerge.close();

    const partykitStorage = new InMemoryCollaborationStorage();
    const partykit = new PartyKitDriver({
      storage: partykitStorage,
      partykit: { roomHost: 'example.partykit.dev' },
    });
    await partykitStorage.saveVersion(DOC, version(1), new Uint8Array([1]));
    expect(await partykit.renameVersion!(DOC, 'v1', 'edge label')).toMatchObject({
      label: 'edge label',
    });
  });

  it('CollaborationManager.renameVersion exposes the storage operation', async () => {
    const storage = new InMemoryCollaborationStorage();
    await storage.saveVersion(DOC, version(1), new Uint8Array([1]));
    const manager = new CollaborationManager({ storage });

    expect(
      await manager.renameVersion({ docName: DOC, versionId: 'v1', label: 'manager label' }),
    ).toMatchObject({
      id: 'v1',
      label: 'manager label',
      seq: 1,
      createdBy: 'u_author',
    });
    expect(await manager.renameVersion({ docName: DOC, versionId: 'nope', label: 'x' })).toBeNull();
  });
});
