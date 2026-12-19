import { CollaborationManager } from '../collaboration_manager.js';
import type { CollaborationAppConfig } from '../define_config.js';
import { whenBootedApp } from './booted_app.js';

/**
 * The singleton {@link CollaborationManager} — populated by
 * `CollaborationProvider` from `config/collaboration.ts`.
 *
 * ```ts
 * import collaboration from '@adonis-agora/collaboration/services/main'
 *
 * const text = await collaboration.current.getDocumentText('researches/<id>/writing')
 * const version = await collaboration.current.createVersion(docName, userId, 'before review')
 * ```
 */
let manager: CollaborationManager;

function currentManager(): CollaborationManager {
  if (!manager) {
    throw new Error(
      'CollaborationManager has not been initialized yet — wait for the app boot or install the provider',
    );
  }
  return manager;
}

const app = await whenBootedApp();
await app.booted(async () => {
  const config = app.config.get<CollaborationAppConfig>('collaboration', {} as never);
  manager = await app.container.make(CollaborationManager);
  void config;
});

export default {
  get current(): CollaborationManager {
    return currentManager();
  },
  /**
   * Reload the live collaboration configuration in place (see
   * {@link CollaborationManager.reload}). Without an argument re-resolves
   * `config/collaboration.ts`, including a `configProvider`.
   */
  reload(nextConfig?: CollaborationAppConfig): Promise<CollaborationAppConfig> {
    return currentManager().reload(nextConfig);
  },
};
