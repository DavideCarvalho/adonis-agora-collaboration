---
"@adonis-agora/collaboration": minor
"@adonis-agora/collaboration-client": minor
---

Add configurable realtime side-channel transports (`@adonisjs/transmit` and `@adonisjs/socket`) for comment, version and presence notifications, with HTTP polling as the default and fallback. Optional peers are loaded lazily; an unavailable transport warns once and degrades to polling. Client hooks subscribe through the provider/configuration and keep the polling fallback.

Relax the `ioredis` dependency to `^6.1.0` so apps that pin 6.1.x share a single copy instead of duplicating peer snapshots.
