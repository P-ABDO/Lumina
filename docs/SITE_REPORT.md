# Lumina (رُؤى) — Comprehensive Site & Technical Report

**Generated:** 2026-12-20  
**Workspace:** `f:\VS CODE\Antigravity\Lumina`  
**Status:** Build passing (`tsc && vite build`), `@lumina/engine` unit tests passing (18/18), Vite dev server running on port `5173`.

---

## 1. Project Overview

**Lumina (رُؤى)** is a bilingual (English / Arabic with full RTL/LTR support) Progressive Web App (PWA) for private photo competitions among friends. Contestants join a private room via code or invite link, upload photos anonymously, rate each other's photos (1–10) across live elimination rounds, and reveal a single authoritative winner alongside a Hall of Fame showing the top 3 rated photos from across the contest.

---

## 2. Tech Stack & Monorepo Layout

### Core Stack
| Layer | Technology | Version / Details |
|---|---|---|
| Frontend | React + TypeScript + Vite | `react ^18.3.0`, `typescript ^5.5.0`, `vite ^5.4.0` |
| Styling | Tailwind CSS + CSS Custom Properties | Light / Dark / System theme tokens in `apps/web/src/styles/globals.css` |
| Routing | React Router DOM | `react-router-dom ^6.26.0` (lazy-loaded route chunks) |
| i18n | `i18next` + `react-i18next` | English (`en`, LTR) and Arabic (`ar`, RTL) |
| Backend / BaaS | Supabase | Postgres, Row Level Security (RLS), Realtime, Storage (`photos` bucket), Auth |
| PWA | `vite-plugin-pwa` | `0.20.x`, auto-update service worker, web manifest (`Lumina · رُؤى`) |
| Pure Scoring Engine | `@lumina/engine` | Tested with `vitest ^1.6.0` & `fast-check ^3.21.0` |

### Repository Structure
```text
Lumina/
├── apps/web/
│   ├── vite.config.ts               # Vite + PWA config (manifest, alias @ -> ./src)
│   ├── index.html
│   └── src/
│       ├── App.tsx                  # Routes, RTL/LTR sync, SessionExpiredBanner
│       ├── main.tsx
│       ├── styles/globals.css       # Design tokens (--color-*) & typography
│       ├── hooks/
│       │   ├── useAuth.tsx          # Global AuthContext, proactive token refresh, sign-out flag
│       │   └── useTheme.ts          # Theme hook (light | dark | system)
│       ├── lib/
│       │   ├── supabase.ts          # Supabase client & ensureFreshSession()
│       │   ├── utils.ts             # generateUuid(), shuffleArray(), copyToClipboard()
│       │   ├── roomActions.ts       # RPC wrappers: manageRoomMember(), tallyRoundResults()
│       │   └── theme.ts             # Theme persistence & prefers-color-scheme listener
│       ├── i18n/
│       │   ├── config.ts            # i18next initialization (persisted in lumina-lang)
│       │   └── locales/
│       │       ├── en.json          # English strings
│       │       └── ar.json          # Arabic strings
│       ├── components/
│       │   ├── layout/
│       │   │   ├── Navbar.tsx       # Responsive header, theme/lang toggles, Google avatar menu
│       │   │   └── PageLayout.tsx   # Page wrapper
│       │   ├── room/
│       │   │   ├── UploadSection.tsx         # Client compression + upload + lock UI
│       │   │   ├── MemberActionButtons.tsx   # Host actions: Move to audience / Remove
│       │   │   └── HostParticipantsSection.tsx # Shared participant manager (Vote & Results)
│       │   └── ui/                  # Badge, Button, Card, Input, Spinner, SessionExpiredBanner
│       └── pages/
│           ├── HomePage.tsx
│           ├── NotFoundPage.tsx
│           ├── ProfilePage.tsx
│           ├── admin/AdminPage.tsx
│           ├── auth/
│           │   ├── AuthPage.tsx
│           │   └── AuthCallbackPage.tsx
│           └── room/
│               ├── RoomsPage.tsx
│               ├── CreateRoomPage.tsx
│               ├── JoinPage.tsx
│               ├── RoomPage.tsx
│               ├── VotePage.tsx
│               └── ResultsPage.tsx
├── packages/engine/
│   └── src/
│       ├── index.ts                 # Exports planRounds, scorePhotos, rankContestants, bestPhotos
│       ├── planRounds.ts
│       ├── scorePhotos.ts
│       ├── rankContestants.ts
│       ├── bestPhoto.ts
│       └── __tests__/               # Vitest unit/property tests (3 files, 18 tests)
├── supabase/
│   ├── functions/
│   │   ├── cast_vote/index.ts       # Deno Edge Function (server-side vote validation)
│   │   └── sign_upload/index.ts     # Deno Edge Function (signed upload URL issuer, max 2MB)
│   └── migrations/                  # Schema, RLS policies, hotfix & RPC scripts
└── docs/
    ├── ADR-001-supabase-over-firebase.md
    ├── ADR-002-state-in-database.md
    └── SITE_REPORT.md               # This report
```

---

## 3. Application Routes

Configured in `apps/web/src/App.tsx`:

| Path | Component | Purpose |
|---|---|---|
| `/` | `HomePage` | Landing page, quick room join by code, CTA to create room |
| `/auth` | `AuthPage` | Email/password sign-in & sign-up, Google OAuth, OAuth error display |
| `/auth/callback` | `AuthCallbackPage` | Processes OAuth session hash/errors, rejects stale tokens, redirects cleanly |
| `/rooms` | `RoomsPage` | Lists user's joined rooms + direct join-by-code form |
| `/room/create` | `CreateRoomPage` | 3-step room wizard (Title → Rules → Invite Code/Link) |
| `/room/:id` | `RoomPage` | Room lobby, members list, photo upload/lock, host controls, leave/delete, 7-day expiry notice |
| `/room/:id/vote` | `VotePage` | Live round photo voting (1–10), countdown, host round/member controls |
| `/room/:id/results` | `ResultsPage` | Winner reveal, deterministic standings, round breakdown, Top-3 Hall of Fame |
| `/join/:code` | `JoinPage` | Auth-gated room lookup, contestant & capacity-checked audience join |
| `/profile` | `ProfilePage` | User display name editing, Google avatar, personal stats (`user_stats` view) |
| `/admin` | `AdminPage` | Admin-only site metrics (`get_site_stats` RPC) & user admin role toggling |
| `*` | `NotFoundPage` | Fallback 404 page |

---

## 4. Core Flows & Implemented Behavior

### 4.1 Authentication & Session Management
- **Methods:** Email + Password (`signInWithPassword` / `signUp`) and Google OAuth (`signInWithOAuth`).
- **Session Context (`useAuth.tsx`):**
  - Checks `getSession()` on startup and proactively calls `refreshSession()` if `< 300s` remain.
  - Uses Supabase's default storage key (custom `storageKey` was removed to prevent `auth.uid() = null` PostgREST mismatches).
  - Tracks intentional sign-outs (`markIntentionalSignOut()`) so `SessionExpiredBanner` only appears on unexpected expiration.
- **Google OAuth Redirect Handling (`AuthPage.tsx` & `AuthCallbackPage.tsx`):**
  - Stores post-login redirect path in `sessionStorage` (`lumina_oauth_redirect`) and passes a clean `redirectTo: ${window.location.origin}/auth/callback` (no query string) so exact-match entries in Supabase's Redirect URLs allowlist succeed.
  - `AuthCallbackPage` surfaces OAuth `error` / `error_description` parameters back to `/auth` and clears expired tokens from URL hashes.

### 4.2 Room Creation, Code Joining & Audience Capacity
- **Creation (`CreateRoomPage.tsx`):**
  - Generates a 6-character code (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`).
  - Calls `refreshSession()` before inserting `rooms`, adding the host into `room_members` (`role: 'contestant'`), and initializing `room_state`.
  - Configurable rules: `photos_per_member` (`3–10`), `seconds_per_photo` (`10–120`), `max_audience` (`0–3`).
- **Joining (`JoinPage.tsx` & `RoomsPage.tsx`):**
  - Redirects unauthenticated visitors immediately to `/auth?redirect=/join/:code` before querying `rooms` (avoiding `TO authenticated` RLS failures).
  - Refreshes session before room lookup and checks current joined `audience` count against `max_audience`.
  - During `collecting`: shows both **Join as contestant** and **Join as audience** (disabled if `audienceCount >= max_audience`, hidden if `max_audience === 0`).
  - After contest starts (`live` / `finished`): only allows audience join within capacity.
  - Database-level enforcement in `FIX_ROOM_MEMBERS_RLS_V2.sql` checks `r.status IN ('collecting', 'live')`, `r.max_audience > 0`, and live `COUNT(*) < r.max_audience`.

### 4.3 Photo Upload, Compression & Cross-Origin HTTP Support
- **Client Processing (`UploadSection.tsx` & `lib/utils.ts`):**
  - Generates UUIDs via `generateUuid()` (`crypto.randomUUID` -> `crypto.getRandomValues` -> UUID v4 fallback). This works over both HTTPS/`localhost` and plain HTTP LAN/port-forwarded origins where `crypto.randomUUID` is unavailable.
  - Resizes images up to `2048px` max dimension on `<canvas>`, compresses to `image/webp` at `0.85` quality, and automatically falls back to `image/jpeg` if the browser lacks WebP canvas encoding.
  - Calls `ensureFreshSession()` prior to storage upload + `photos` & `photo_owners` inserts, rolls back partial files/rows on failure, and displays explicit upload error text.
  - Uses `createSignedUrls(..., 3600)` for thumbnails from the private `photos` storage bucket.
  - `copyToClipboard()` in `lib/utils.ts` falls back to `document.execCommand('copy')` for invite links on plain HTTP origins where `navigator.clipboard` is undefined.

### 4.4 Contest Lifecycle, Voting & Host Controls
- **Starting the Contest (`RoomPage.tsx`):**
  - Requires at least 1 contestant and all contestants locked.
  - Creates Round 1 in `rounds`, shuffles all room photos using unbiased Fisher-Yates (`shuffleArray()`), inserts `round_items`, updates `room_state` (`phase: 'voting'`, `round_no: 1`), and sets `rooms.status = 'live'`.
- **Room Expiration & Leaving (`RoomPage.tsx`):**
  - Displays a 7-day countdown based on `room.created_at` (`expires_in`), showing an expiration banner once 7 days elapse while preserving records for viewing.
  - Non-host members have a **Leave room** button (`status: 'left'`). Hosts have **Delete room** with inline confirmation.
- **Live Voting (`VotePage.tsx`):**
  - Displays photos with signed URLs (`createSignedUrls`), progress bar, navigation pills, and `1–10` score buttons.
  - Prevents self-voting by disabling/hiding score controls for IDs present in `photo_owners` for `user.id` (server-side enforcement also exists in `cast_vote` Edge Function).
  - Subscribes to Supabase Realtime changes on `room_state`, `room_members`, and `rooms`.
- **Host Participant Management at Any Stage (`RoomPage.tsx`, `VotePage.tsx`, `ResultsPage.tsx`):**
  - `HostParticipantsSection` + `MemberActionButtons` call `manageRoomMember()` -> `host_manage_member` RPC.
  - At **any stage** (`collecting`, `live`, `finished`), the host can:
    - **Move to audience:** converts contestant to `role = 'audience'`, deletes all of their photos from DB (`photos` -> cascades to `photo_owners`, `round_items`, `votes`, `photo_results`) and Supabase Storage, removes their `round_results`, and triggers a `room_state` Realtime refresh.
    - **Remove:** sets `status = 'removed'`, deletes all of their photos from DB & Storage, removes their `round_results`, and triggers a Realtime redirect to `/rooms` on the removed user's screen.

### 4.5 Authoritative Single Winner & Top-3 Hall of Fame
- **Server-Side Round Tally (`tally_round_results` RPC):**
  - Invoked by `advanceRound()` and `finishContest()` in `VotePage.tsx`.
  - Runs as `SECURITY DEFINER` (host-verified) to aggregate **all** votes (contestants + audience), bypassing per-voter voting-phase privacy RLS.
  - Populates `photo_results` and `round_results` with deterministic ranking:
    `ORDER BY avg_score DESC, vote_cnt DESC, cid ASC`
  - Marks qualifiers (top half, minimum 1) and sets `out_round` for eliminated contestants.
- **Vote Visibility (`votes` RLS):**
  - During voting, each user only sees their own rows (`voter_id = auth.uid()`).
  - Once `rounds.phase = 'results'` or `rooms.status = 'finished'`, `votes: room members after finish` makes round votes readable to joined members.
- **Results & Hall of Fame (`ResultsPage.tsx`):**
  - Computes leaderboard deterministically (`last_round_num DESC`, `last_rank ASC`, `last_avg DESC`, `user_id`), guaranteeing **one identical winner** across every device.
  - **Hall of Fame:** aggregates weighted photo averages across all contest rounds, displays **only the top 3** rated photos (`#1`, `#2`, `#3`), uses clean SVG icons (no emojis), and shows photographer name + aggregate score/vote count **without revealing any voter/rater identities**.

---

## 5. Database Schema & Backend Functions

### Core Tables (`supabase/migrations/0001_initial_schema.sql` + `0004_admin_and_stats.sql`)
- `profiles` (`id`, `display_name`, `locale`, `plan`, `is_admin`, timestamps)
- `rooms` (`id`, `code`, `host_id`, `title`, `status`, `photos_per_member`, `seconds_per_photo`, `max_audience`, `limits`, `retention_until`, timestamps)
- `room_members` (`room_id`, `user_id`, `role`, `status`, `locked`, `out_round`, `joined_at`)
- `invites` (`id`, `room_id`, `token_hash`, `role`, `expires_at`, `max_uses`, `use_count`, `created_by`)
- `photos` (`id`, `room_id`, `storage_path`, `width`, `height`, `created_at` — intentionally omits `owner_id`)
- `photo_owners` (`photo_id`, `owner_id`, `created_at` — separated for RLS anonymity)
- `rounds` (`id`, `room_id`, `number`, `phase`, `contestants_in`, `qualifiers_out`, `started_at`, `finished_at`)
- `round_items` (`round_id`, `photo_id`, `position`)
- `room_state` (`room_id`, `phase`, `round_no`, `item_pos`, `deadline_at`, `paused`, `updated_at`)
- `votes` (`round_id`, `photo_id`, `voter_id`, `score` 1–10, `cast_at`)
- `round_results` (`round_id`, `contestant_id`, `rank`, `round_average`, `qualifies`)
- `photo_results` (`round_id`, `photo_id`, `average`, `vote_count`)
- `audit_log` & `audit_self_votes` view
- `user_stats` view (`rooms_hosted`, `contests_entered`, `contests_finished`, `wins`, `total_votes_received`, `avg_photo_score`)

### Key SQL RPCs & Security Functions
- `is_room_member(p_room_id)` — non-recursive `SECURITY DEFINER` membership check.
- `current_user_is_admin()` — non-recursive `SECURITY DEFINER` admin check.
- `shares_room_with(p_user)` — allows room-mates to read each other's `profiles.display_name`.
- `get_room_by_code(p_code)` — returns minimal room metadata by code.
- `get_site_stats()` — admin-only platform summary metrics.
- `host_manage_member(p_room_id, p_target_user_id, p_action)` — host-only member removal / conversion to audience + photo cleanup (`FIX_HOST_CONTROLS_AND_SINGLE_WINNER.sql`).
- `tally_round_results(p_round_id)` — host-only authoritative server-side tally (`FIX_HOST_CONTROLS_AND_SINGLE_WINNER.sql`).

### Supabase Edge Functions (`supabase/functions/`)
- `cast_vote/index.ts` — validates score `1–10`, membership, live room, active round item, and non-ownership before upserting `votes`. (Currently `VotePage.tsx` writes directly to `votes` with RLS for dev simplicity.)
- `sign_upload/index.ts` — validates MIME (`image/webp` / `image/jpeg`), size (`<= 2MB`), contestant status, and photo count before issuing a signed upload URL. (Currently `UploadSection.tsx` uploads directly to the `photos` bucket.)

---

## 6. Design System, Themes & Internationalization

- **Themes (`styles/globals.css` & `lib/theme.ts`):**
  - Warm editorial canvas (`#FAF8F4` light / `#121316` dark), surface (`#FFFFFF` / `#1A1C21`), amber gold accent (`#D9952B` / `#E8A93F`), semantic success & danger tokens.
  - Defaults to system preference (`prefers-color-scheme`) with manual toggle persisted in `localStorage['lumina-theme']`.
- **Internationalization (`i18n/`):**
  - English (`Lumina`, `ltr`, `Inter`) and Arabic (`رُؤى`, `rtl`, `IBM Plex Sans Arabic`), persisted in `localStorage['lumina-lang']`.
  - Document `dir` and `lang` stay synchronized in `App.tsx`.

---

## 7. Verification Summary

| Check | Command | Observed Result |
|---|---|---|
| TypeScript & Production Bundle | `pnpm --filter @lumina/web build` | Exited `0` (`✓ built in 13.05s`, 174 modules transformed, PWA precache generated) |
| Scoring Engine Unit Tests | `pnpm --filter @lumina/engine test` | Exited `0` (`3` test files passed: `rankContestants` 3, `scorePhotos` 3, `planRounds` 12 — `18 passed`) |
| Dev Server | `pnpm --filter @lumina/web dev -- --host` | Listening on `::` port `5173` (`http://localhost:5173/` + LAN/port-forward access) |

---

## 8. Required External Configuration Checklist (Supabase Dashboard)

1. **SQL Migrations:** Ensure the following latest migrations have been executed in **Supabase Dashboard → SQL Editor**:
   - [`FIX_ROOM_MEMBERS_RLS_V2.sql`](file:///f:/VS%20CODE/Antigravity/Lumina/supabase/migrations/FIX_ROOM_MEMBERS_RLS_V2.sql) — contestant & capacity-checked audience join policies + self update.
   - [`FIX_HOST_CONTROLS_AND_SINGLE_WINNER.sql`](file:///f:/VS%20CODE/Antigravity/Lumina/supabase/migrations/FIX_HOST_CONTROLS_AND_SINGLE_WINNER.sql) — `votes` post-finish `SELECT` policy, `profiles` room-mates read policy, storage delete policy, `host_manage_member` RPC, and `tally_round_results` RPC.
   - *(Note: `supabase/migrations/` also contains earlier incremental/troubleshooting SQL scripts from development.)*
2. **Auth URL Configuration (for Google OAuth across devices):**
   - **Site URL:** Change from default `http://localhost:3000` to `http://localhost:5173` (or your primary public/HTTPS URL).
   - **Redirect URLs:** Add wildcard entries for every origin used to access the app:
     - `http://localhost:5173/**`
     - `http://127.0.0.1:5173/**`
     - `http://<your-lan-or-public-ip>:5173/**`
   - *(Note: Google OAuth servers may still block login inside embedded IDE webviews (`disallowed_useragent`); use an external browser or email/password auth in embedded panes.)*
