import type { OffsetPageMeta } from '@adonis-agora/filter-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCollaborationContext } from '../context.js';
import { useCollabRealtime } from '../realtime.js';
import {
  createVersion as apiCreateVersion,
  renameVersion as apiRenameVersion,
  restoreVersion as apiRestoreVersion,
  listVersions,
} from '../rest_client.js';
import type { CollabVersion, CollabVersionListOptions } from '../types.js';

export interface UseVersionsOptions extends CollabVersionListOptions {
  docName: string;
  /** Polling fallback interval in ms. Default 30000 (or provider `realtime.intervalMs`). */
  pollMs?: number | undefined;
  /** Set `false` to disable polling fallback (push transport may still be used). */
  poll?: boolean | undefined;
  /**
   * `false` disables automatic realtime/polling refreshes; `{ intervalMs }`
   * overrides the polling interval for this hook.
   */
  realtime?: false | { intervalMs?: number | undefined } | undefined;
}

export interface UseVersionsResult {
  /** The current page's versions. */
  versions: CollabVersion[];
  /** Paging of the last fetch (`total`, `currentPage`, `lastPage`…); `null` before it lands. */
  meta: OffsetPageMeta | null;
  loading: boolean;
  error: Error | null;
  refresh(): Promise<void>;
  create(label?: string | null): Promise<CollabVersion>;
  /** Sets the version's label, or clears it with `null`. */
  rename(versionId: string, label: string | null): Promise<void>;
  restore(versionId: string): Promise<void>;
}

/**
 * Version control de um documento (REST — snapshots ficam no Adonis).
 *
 * Lista uma página por vez (`size` padrão 50); `sort: '-seq'` traz as mais
 * novas primeiro.
 *
 * ```tsx
 * const { versions, meta, create, restore } = useVersions({ docName, sort: '-seq' })
 * ```
 */
export function useVersions(options: UseVersionsOptions): UseVersionsResult {
  const { docName, page, size, sort, pollMs, poll, realtime } = options;
  const context = useCollaborationContext();
  const config = context.getConfig();
  // Versões são REST puro — sem sessão/Y.Doc criados no corpo do render.

  const [versions, setVersions] = useState<CollabVersion[]>([]);
  const [meta, setMeta] = useState<OffsetPageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await listVersions(config, docName, { page, size, sort });
      if (mountedRef.current) {
        setVersions(result.data);
        setMeta(result.meta);
        setError(null);
      }
    } catch (cause) {
      if (mountedRef.current) {
        setError(cause instanceof Error ? cause : new Error(String(cause)));
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [config, docName, page, size, sort]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const realtimeInterval =
    realtime && typeof realtime === 'object' ? realtime.intervalMs : undefined;
  const configInterval =
    config.realtime && typeof config.realtime === 'object' ? config.realtime.intervalMs : undefined;
  useCollabRealtime({
    docName,
    resource: 'versions',
    realtime: config.realtime,
    intervalMs: pollMs ?? realtimeInterval ?? configInterval,
    poll,
    enabled: realtime !== false,
    onChange: () => {
      void refresh();
    },
  });

  const create = useCallback<UseVersionsResult['create']>(
    async (label = null) => {
      const version = await apiCreateVersion(config, docName, label);
      await refresh();
      return version;
    },
    [config, docName, refresh],
  );

  const rename = useCallback<UseVersionsResult['rename']>(
    async (versionId, label) => {
      await apiRenameVersion(config, docName, versionId, label);
      setVersions((current) =>
        current.map((version) => (version.id === versionId ? { ...version, label } : version)),
      );
    },
    [config, docName],
  );

  const restore = useCallback<UseVersionsResult['restore']>(
    async (versionId) => {
      await apiRestoreVersion(config, docName, versionId);
      await refresh();
    },
    [config, docName, refresh],
  );

  return { versions, meta, loading, error, refresh, create, rename, restore };
}
