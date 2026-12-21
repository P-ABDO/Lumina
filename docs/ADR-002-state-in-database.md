# ADR-002: Contest State Lives in the Database

**Status:** Accepted  
**Date:** 2026-11-14

## Context
Real-time photo contests require state coordination across multiple clients. We could use a WebSocket server, Redis, or the database.

## Decision
Single source of truth is `room_state` in Postgres. Realtime subscriptions are a notification mechanism only. All state transitions go through the `tick()` RPC, which is idempotent.

## Reasons
1. Any client can call `tick()` when a timer expires — the contest cannot be blocked by a disconnected host.
2. Page reload = instant state recovery (just re-read from DB).
3. Idempotency means duplicate events are harmless.
4. Easier to audit and test than ephemeral in-memory state.

## Consequences
- Slightly higher DB load vs pure WebSocket.
- Realtime + periodic polling (every 3–5s) as safety net.
