# AGENTS.md — Homi Development Instructions

Concise working instructions for future coding sessions on the Homi project.
The complete specification is **PROJECT_CONTEXT.md** — read it first.
Progress status lives in **DEVELOPMENT_PROGRESS.md** — read it before starting any task and update it after finishing.

## Project

- **homi.** — shared living management PWA for university students.
- Mobile-first React + Vite + TypeScript SPA, Tailwind CSS 4, Supabase backend.
- Language of the codebase: TypeScript throughout, English comments only where a constraint needs stating.

## Golden Rules

1. **Read before writing.** Read `PROJECT_CONTEXT.md` and `DEVELOPMENT_PROGRESS.md`, then inspect existing files before modifying them.
2. **Implement only the current prompt's scope.** Never auto-proceed to the next module.
3. **Preserve working features.** Do not refactor or restructure outside the current task.
4. **Reuse, don't duplicate.** Use existing components (`src/components/ui`), utilities (`src/utils`), and the Supabase client (`src/services/supabase.ts`) before creating anything new.
5. **No fake functionality.** No hardcoded sample data standing in for real features, no placeholder presented as complete, no fabricated credentials. Placeholders must be clearly labelled.
6. **Never commit secrets.** `.env*` is git-ignored; keep it that way. Only the anon key ever reaches frontend code.
7. **Don't commit or push** unless explicitly instructed. (Note: Git is not currently installed on the dev machine.)
8. **Verify honestly.** Run `npm run lint && npm run typecheck && npm run test && npm run build`; report actual results, including failures.

## Conventions

- **Money:** Malaysian Ringgit. Store as integer sen (1234 = RM 12.34). Use `src/utils/currency.ts` (`formatMYR`, `myrToSen`, `parseMYRToSen`, `splitEvenly`). Never do floating-point arithmetic on monetary values.
- **Dates:** Display in Asia/Kuala_Lumpur. Use `src/utils/datetime.ts` (`formatDate`, `formatDateTime`, `daysUntil`, `parseDateOnly`). MYT is fixed UTC+8.
- **Design tokens:** Defined once in `src/styles/index.css` as Tailwind v4 `@theme` variables — `forest` #183B32, `sage` #64896B, `mint` #E3EBD9, `cream` #F6F7F3, `amber` #E9B969, `surface` #FFFFFF. Use the token classes (`bg-forest`, `text-sage`, …), never raw hex values in components.
- **Spacing/radius:** `rounded-card` for cards, `rounded-control` for buttons/inputs, `min-h-touch` (44px) for all interactive targets.
- **Components:** Accessible, typed props interfaces, forwardRef on form controls. Business logic stays out of `components/ui`.
- **Navigation:** Five tabs (Home, Finance, Chores, Household, Profile) defined in `src/components/layout/nav-items.ts`. Routes in `src/routes/routes.tsx`; protected routes wrap `AppLayout` in `ProtectedRoute`.
- **Supabase:** Always call `getSupabase()` and handle the `null` (unconfigured) case by showing `SUPABASE_CONFIG_ERROR` — never assume configuration.
- **ESLint:** react-refresh requires components and constants in separate files — keep non-component exports (route tables, nav arrays) out of `.tsx` component files.

## Commands

```bash
npm run dev         # dev server
npm run test        # unit tests (Vitest)
npm run lint        # ESLint
npm run typecheck   # tsc -b
npm run build       # typecheck + production build
```

## Current State (Stage 1 — Foundation)

- App shell, navigation, routing, design system, UI component library, and formatting utilities are done and tested (38 unit tests passing).
- Authentication, database tables, and all 19 business modules are **not implemented**. The `/login` and `/register` forms are visual shells; `ProtectedRoute` always redirects to `/login`.
- Supabase credentials are not configured (`.env.example` documents what's needed).
- Playwright is installed and configured but has no tests yet (run `npx playwright install` before first e2e use).
