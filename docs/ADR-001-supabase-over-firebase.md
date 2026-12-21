# ADR-001: Supabase over Firebase

**Status:** Accepted  
**Date:** 2026-11-14

## Context
We need a backend that provides Auth, real-time data sync, file storage, and the ability to enforce complex rules (who owns which photo must be secret).

## Decision
Use Supabase (Postgres + RLS + Realtime + Storage + Edge Functions).

## Reasons
1. The data model is inherently relational: rooms → members → photos → votes → results.
2. Photo anonymity is a core invariant. Postgres RLS + separate `photo_owners` table enforces this at the DB layer, which is impossible to bypass from the client.
3. Auto-generated TypeScript types from the schema catch bugs at compile time.
4. Single-developer friendly: visual table editor during development, then migration files for production.

## Consequences
- Must learn Postgres RLS policies.
- Free tier pauses after 7 days of inactivity — use Pro for production beta.
