# Lumina · رُؤى

> Private photo competitions with friends — مسابقات صور خاصة مع الأصدقاء

A PWA for running blind photo contests: equal uploads, anonymous display, 1–10 scoring, automatic elimination rounds, and a dramatic final reveal.

## Monorepo structure

```
lumina/
├── apps/
│   └── web/              # React + Vite + Tailwind PWA
├── packages/
│   └── engine/           # Pure TS contest logic (no deps, fully tested)
├── supabase/
│   ├── migrations/       # Numbered SQL migrations (committed to Git)
│   └── functions/        # Edge Functions (Deno + TypeScript)
└── docs/                 # ADRs and project plan
```

## Quick start

```bash
# Install pnpm globally if needed
npm i -g pnpm@9

# Install all dependencies
pnpm install

# Run engine tests
pnpm test

# Start the web app (needs .env.local)
cp apps/web/.env.example apps/web/.env.local
# 👉 fill in your Supabase URL and anon key
pnpm dev
```

## Environment variables

Copy `apps/web/.env.example` to `apps/web/.env.local` and fill in:

| Variable | Description |
|---|---|
| `VITE_SUPABASE_URL` | Your Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Your Supabase anon (public) key |

## Design principles

1. **Anonymity first** — Photo ownership is never exposed before the final reveal.
2. **Server is the referee** — All contest rules are enforced in DB functions and Edge Functions.
3. **Photo is the hero** — The UI steps aside to showcase the work.
4. **RTL from day one** — Arabic (RTL) and English (LTR) are both first-class.
5. **Limits in one place** — All contest limits come from `plans` config, not from code constants.

## Tech stack

- **Frontend:** React 18 + Vite + TypeScript + Tailwind CSS + Radix UI
- **Backend:** Supabase (Postgres + RLS + Realtime + Storage + Edge Functions)
- **Contest engine:** `packages/engine` — pure TypeScript, zero deps, property-tested with fast-check
- **Testing:** Vitest (unit) + Playwright (E2E)
- **i18n:** react-i18next + Intl API (6 Arabic plural forms handled)
- **PWA:** vite-plugin-pwa
