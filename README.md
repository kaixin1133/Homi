# homi.

**Make room for better living.**

Homi — An Intelligent Shared Living Management Application for University Students. A mobile-first Progressive Web Application (in progress) that helps roommates manage shared expenses, distribute household responsibilities fairly, coordinate shared resources and reduce conflicts.

## Current Implementation Status

This project is in **Stage 1 — Project Foundation**. Completed so far:

- React + Vite + TypeScript project scaffolding.
- Tailwind CSS v4 design system with the Homi colour palette and Inter typography.
- Reusable accessible UI components (buttons, inputs, card, status indicator, modal, loading/empty/error states, page header).
- Mobile-first application shell: header, fixed bottom navigation (Home, Finance, Chores, Household, Profile) with ≥44px touch targets and safe-area support; desktop sidebar navigation.
- Routing foundation with public routes (`/`, `/login`, `/register`), protected routes (`/home`, `/finance`, `/chores`, `/household`, `/profile`, `/household/setup`), a protected-route guard (currently always redirects to `/login` until Module 01 authentication is implemented), and a 404 page.
- Supabase client foundation with safe missing-credential handling.
- Currency (MYR, integer sen) and date (Asia/Kuala_Lumpur) formatting utilities with unit tests.

**Not implemented yet:** authentication, household management, and all 19 business modules. Placeholder pages are clearly labelled as development placeholders. See `DEVELOPMENT_PROGRESS.md` for the module-by-module status.

## Technology Stack

| Area | Technology |
|---|---|
| Frontend | React 19, Vite 8, TypeScript 5.9 |
| Styling | Tailwind CSS 4 (Vite plugin, CSS-first config) |
| Routing | React Router 7 |
| Backend / DB / Auth / Storage | Supabase (credentials not yet configured) |
| Icons | Lucide React |
| Charts | Recharts (installed, not yet used) |
| Unit testing | Vitest + Testing Library (jsdom) |
| E2E testing | Playwright (prepared, not yet used) |
| Linting | ESLint 9 (typescript-eslint, react-hooks, react-refresh) |
| Deployment target | Vercel |

## Prerequisites

- Node.js 18+ (developed and tested on Node 24).
- npm 9+.
- Git (optional; **not installed** on the current development machine — see Known Issues in `DEVELOPMENT_PROGRESS.md`).

## Installation

```bash
npm install
```

## Local Development Commands

```bash
npm run dev         # Start the Vite dev server (local development)
npm run preview     # Preview the production build locally
```

## Testing Commands

```bash
npm run test        # Run Vitest unit tests (single run)
npm run test:watch  # Run Vitest in watch mode
npm run test:e2e    # Run Playwright e2e tests (none written yet; requires `npx playwright install`)
npm run lint        # Run ESLint
npm run typecheck   # Run TypeScript type checking (tsc -b)
npm run build       # Type-check + production build (tsc -b && vite build)
```

## Environment Configuration

Supabase credentials are **not yet configured**. The application starts and runs without them; database-dependent functionality will report a clear configuration error until they are provided.

To configure later (when the Supabase project is created):

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in the values from your Supabase project settings (Settings → API):
   ```
   VITE_SUPABASE_URL=https://<your-project>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
   ```
3. Restart the dev server.

**Security notes:**
- Only the `anon` (public) key belongs in frontend code. Never put the `service_role` key, database passwords, or other privileged credentials in `.env` files used by the frontend.
- `.env` and `.env.local` are git-ignored. `.env.example` is committed as documentation.

## Project Structure

```
├── index.html
├── package.json
├── vite.config.ts          # Vite + Tailwind + Vitest configuration
├── tsconfig*.json           # TypeScript project references
├── eslint.config.js
├── playwright.config.ts
├── .env.example
├── e2e/                     # Playwright e2e tests (empty — future)
└── src/
    ├── components/
    │   ├── ui/              # Reusable generic UI components
    │   └── layout/          # App shell, navigation
    ├── pages/               # Route-level page components
    ├── routes/              # Router, route table, protected route guard
    ├── services/            # Supabase client configuration
    ├── styles/              # Global styles + design tokens (Tailwind)
    ├── tests/               # Vitest unit tests
    ├── utils/               # Currency/date formatting utilities
    └── main.tsx             # Application entry point
```

## Documentation

- `PROJECT_CONTEXT.md` — the complete approved project specification (scope, design system, business rules, constraints). **This is the main specification.**
- `DEVELOPMENT_PROGRESS.md` — current development stage, per-module status, test results, known issues.
- `AGENTS.md` — concise instructions for future coding sessions.

## Future Supabase Configuration Requirements

Before Module 01 (Authentication and Household Management) can be connected, the following are required:

1. A Supabase project with Auth enabled (email/password provider).
2. `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` configured in `.env`.
3. Database tables and Row Level Security policies (to be designed and implemented in later prompts).

No database tables or migrations exist yet.
