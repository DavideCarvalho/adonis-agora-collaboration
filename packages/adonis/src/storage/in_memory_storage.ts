import type {
  CollabComment,
  CollaborationStorage,
  CollabVersion,
  ListPageOptions,
  PruneVersionsOptions,
  StoredCollabDocument,
} from '../types.js';
import { assertPruneKeep, resolvePage, versionsToPrune } from './shared.js';

/** Applies an opt-in `{ page, size }` page to an already-ordered array. */
function paginate<T>(items: T[], page?: ListPageOptions): T[] {
  if (!page) return items;
  // Same `(page - 1) * size` the SQL store computes — the 0-based offset is
  // derived here, it is never part of the interface.
  const { size, offset } = resolvePage(page);
  // Items are kept oldest first; newest first is the same list reversed.
  const ordered = page.order === 'desc' ? [...items].reverse() : items;
  return ordered.slice(offset, offset + size);
}

/**
 * In-memory storage — development fallback when the app doesn't configure
 * `storage` (nothing survives a restart). Production ALWAYS passes persistent
 * storage (Postgres/S3).
 */
export class InMemoryCollaborationStorage implements CollaborationStorage {
  private docs = new Map<string, { state: Uint8Array; createdAt: Date; updatedAt: Date }>();
  private versions = new Map<string, Array<{ version: CollabVersion; snapshot: Uint8Array }>>();
  private comments = new Map<string, CollabComment[]>();

  async loadDocument(docName: string): Promise<StoredCollabDocument | null> {
    const stored = this.docs.get(docName);
    return stored ? { ...stored } : null;
  }

  async saveDocument(docName: string, state: Uint8Array): Promise<void> {
    const now = new Date();
    this.docs.set(docName, {
      state,
      createdAt: this.docs.get(docName)?.createdAt ?? now,
      updatedAt: now,
    });
  }

  async listVersions(docName: string, page?: ListPageOptions): Promise<CollabVersion[]> {
    const all = (this.versions.get(docName) ?? []).map((entry) => entry.version);
    return paginate(all, page);
  }

  async countVersions(docName: string): Promise<number> {
    return this.versions.get(docName)?.length ?? 0;
  }

  async saveVersion(docName: string, version: CollabVersion, snapshot: Uint8Array): Promise<void> {
    if (!this.versions.has(docName)) {
      this.versions.set(docName, []);
    }
    this.versions.get(docName)!.push({ version, snapshot });
  }

  async renameVersion(
    docName: string,
    versionId: string,
    label: string | null,
  ): Promise<CollabVersion | null> {
    const entry = (this.versions.get(docName) ?? []).find((v) => v.version.id === versionId);
    if (!entry) return null;
    entry.version = { ...entry.version, label };
    return { ...entry.version };
  }

  async loadVersionSnapshot(docName: string, versionId: string): Promise<Uint8Array | null> {
    const entry = (this.versions.get(docName) ?? []).find((v) => v.version.id === versionId);
    return entry?.snapshot ?? null;
  }

  async pruneVersions({ keep, docName, dryRun }: PruneVersionsOptions): Promise<number> {
    assertPruneKeep(keep);
    const names = docName ? [docName] : [...this.versions.keys()];
    let removed = 0;
    for (const name of names) {
      const entries = this.versions.get(name) ?? [];
      const doomed = new Set(
        versionsToPrune(
          entries.map((entry) => entry.version),
          keep,
        ).map((version) => version.id),
      );
      if (doomed.size === 0) continue;
      removed += doomed.size;
      if (dryRun) continue;
      this.versions.set(
        name,
        entries.filter((entry) => !doomed.has(entry.version.id)),
      );
    }
    return removed;
  }

  async listComments(
    docName: string,
    space?: string,
    page?: ListPageOptions,
  ): Promise<CollabComment[]> {
    const all = this.comments.get(docName) ?? [];
    const filtered = space ? all.filter((comment) => comment.space === space) : all;
    return paginate(filtered, page);
  }

  async countComments(docName: string, space?: string): Promise<number> {
    const all = this.comments.get(docName) ?? [];
    return space ? all.filter((comment) => comment.space === space).length : all.length;
  }

  async saveComment(docName: string, comment: CollabComment): Promise<void> {
    const existing = this.comments.get(docName) ?? [];
    const index = existing.findIndex((entry) => entry.id === comment.id);
    if (index >= 0) {
      existing[index] = comment;
    } else {
      existing.push(comment);
    }
    this.comments.set(docName, existing);
  }

  async deleteComment(docName: string, commentId: string): Promise<void> {
    const existing = this.comments.get(docName) ?? [];
    this.comments.set(
      docName,
      existing.filter((entry) => entry.id !== commentId),
    );
  }
}
