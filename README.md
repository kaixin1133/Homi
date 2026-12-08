# Homi — Make Room for Better Living

Homi is a mobile-first household management platform for students and people living in shared accommodation.

**Live application:** https://homi-app-eight.vercel.app/

## Features

- Home: household overview, membership and invitations.
- Finance: shared expenses, utility bills, payments, budgets and analytics; AI-assisted receipt, bill and payment document extraction.
- Chores: recurring tasks, fair workload allocation, availability and exchanges.
- Household Resources: inventory, shared items, shopping lists, bookings, maintenance issues and house rules.
- Authentication: email/password and Google sign-in, household-scoped permissions.

## Getting started

Use Node.js 24 and the committed npm lockfile.

```sh
npm ci
```

Copy `.env.example` to `.env.local` and enter the Supabase project URL and public publishable/anon key. Never commit local environment files or server credentials. To exercise Finance and Supabase-backed Chores locally, set both development flags to 1.

```sh
npm run dev
```

Open the URL printed by Vite.

## Production deployment

Vercel builds the React/Vite application using `npm run build` and serves `dist`. Configure the existing Supabase URL and public key in Vercel and set `VITE_HOMI_RELEASE=1` to include Finance and persistent Chores. Configure the exact hosted domain in Supabase authentication URL settings. Smart Scan provider credentials belong in Supabase Edge Function secrets only.

## Source layout

| Directory | Purpose |
| --- | --- |
| `src/` | Application features, components, routes and shared services |
| `public/` | Brand assets and web app manifest |
| `supabase/` | SQL migrations, database validation fixtures and Smart Scan Edge Function |
| `scripts/` | Build and database verification |
| `docs/` | Technical contracts, security and verification records |

## Verification

```sh
npm run lint
npm run typecheck
npm run test
npm run build
node scripts/verify-preview-exclusion.mjs
node scripts/build-database-bundle.mjs --check
```

Development previews are excluded from production. Automated checks are not a substitute for real-account hosted acceptance testing.

See [database documentation](supabase/README.md), [migration manifest](docs/DATABASE_MIGRATION_MANIFEST.json), [shared contracts](docs/SHARED_CONTRACTS.md) and [Google sign-in setup](docs/GOOGLE_SIGN_IN_SETUP.md). Do not replay historical migrations or the fresh-install bundle against the existing hosted database.

## Hackathon

ILMUcode: Jom Bina! — December 2026. Built using ILMUcode alongside OpenAI Codex, React, TypeScript, Vite, Tailwind CSS, Supabase, Vercel, Google Gemini, Lucide and Recharts.

The submitted code snapshot is commit `1f06f312796755fe30049dec27da635b33bd6dc5`. Post-submission documentation changes are kept separate until judging is complete.
