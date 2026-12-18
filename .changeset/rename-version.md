---
"@adonis-agora/collaboration": minor
"@adonis-agora/collaboration-client": minor
---

Add `renameVersion` — set (or clear, with `null`) a version's label without touching its snapshot, `seq` or author. Server: `manager.renameVersion`, storage `renameVersion` (Lucid/InMemory/codec), and `PATCH /collaboration/versions/:id?doc=` requiring `canWrite` and notifying `versions`. Client: `renameVersion(...)` and `useVersions().rename(versionId, label)`.
