import type { OffsetPageMeta } from '@adonis-agora/filter-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCollaborationContext } from '../context.js';
import { useCollabRealtime } from '../realtime.js';
import {
  createComment as apiCreateComment,
  deleteComment as apiDeleteComment,
  listComments,
  resolveComment,
} from '../rest_client.js';
import type { CollabComment, CollabCommentListOptions } from '../types.js';

export interface UseCommentsOptions extends CollabCommentListOptions {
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

export interface UseCommentsResult {
  /** The current page's comments. */
  comments: CollabComment[];
  /** Paging of the last fetch (`total`, `currentPage`, `lastPage`…); `null` before it lands. */
  meta: OffsetPageMeta | null;
  loading: boolean;
  error: Error | null;
  refresh(): Promise<void>;
  /**
   * The author (`userId` and `authorName`) is the authenticated caller, so
   * this does not ask for one.
   */
  create(input: Pick<CollabComment, 'space' | 'anchor' | 'body'>): Promise<CollabComment>;
  resolve(commentId: string, resolved?: boolean): Promise<void>;
  remove(commentId: string): Promise<void>;
}

/**
 * Comentários ancorados de um documento (REST — dados relacionais no Adonis).
 *
 * ```tsx
 * const { comments, meta, create, resolve } = useComments({ docName, space: 'text' })
 * ```
 */
export function useComments(options: UseCommentsOptions): UseCommentsResult {
  const { docName, space, page, size, sort, pollMs, poll, realtime } = options;
  const context = useCollaborationContext();
  const config = context.getConfig();

  // Nada de abrir sessão aqui: comentários são REST puro e funcionam com o
  // engine offline. Criar a sessão no corpo do render só mutava o Map do
  // provider (e vazava um Y.Doc por render de servidor) sem nunca iniciá-la.

  const [comments, setComments] = useState<CollabComment[]>([]);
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
      const result = await listComments(config, docName, { space, page, size, sort });
      if (mountedRef.current) {
        setComments(result.data);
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
  }, [config, docName, space, page, size, sort]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const realtimeInterval =
    realtime && typeof realtime === 'object' ? realtime.intervalMs : undefined;
  const configInterval =
    config.realtime && typeof config.realtime === 'object' ? config.realtime.intervalMs : undefined;
  useCollabRealtime({
    docName,
    resource: 'comments',
    realtime: config.realtime,
    intervalMs: pollMs ?? realtimeInterval ?? configInterval,
    poll,
    enabled: realtime !== false,
    onChange: () => {
      void refresh();
    },
  });

  const create = useCallback<UseCommentsResult['create']>(
    async (input) => {
      const comment = await apiCreateComment(config, { ...input, documentName: docName });
      await refresh();
      return comment;
    },
    [config, docName, refresh],
  );

  const resolve = useCallback<UseCommentsResult['resolve']>(
    async (commentId, resolved = true) => {
      await resolveComment(config, docName, commentId, resolved);
      setComments((current) =>
        current.map((comment) =>
          comment.id === commentId
            ? { ...comment, resolvedAt: resolved ? new Date().toISOString() : null }
            : comment,
        ),
      );
    },
    [config, docName],
  );

  const remove = useCallback<UseCommentsResult['remove']>(
    async (commentId) => {
      await apiDeleteComment(config, docName, commentId);
      setComments((current) => current.filter((comment) => comment.id !== commentId));
    },
    [config, docName],
  );

  return { comments, meta, loading, error, refresh, create, resolve, remove };
}
