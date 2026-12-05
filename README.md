# homi.

Make room for better living. Homi is a mobile-first shared living PWA for university students, built with React/Vite/TypeScript, Tailwind CSS and Supabase. The approved scope is in [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md); working rules are in [AGENTS.md](AGENTS.md).

## Setup

Use Node.js 24 and npm with the committed lockfile:

~~~powershell
npm ci --ignore-scripts --no-audit --no-fund
Copy-Item .env.example .env
npm run dev
~~~

Fill only the project URL and publishable/anon key in the ignored local environment file. Never put privileged keys, passwords or tokens in frontend configuration. The template is blank; getSupabase() safely returns null without configuration. Open the local URL printed by Vite.

## Commands

| Purpose | Command |
|---|---|
| Development | npm run dev |
| Production preview | npm run preview |
| Lint / typecheck | npm run lint / npm run typecheck |
| Unit tests | npm run test |
| Production build | npm run build |
| Preview exclusion | node scripts/verify-preview-exclusion.mjs |
| SQL bundle consistency | node scripts/build-database-bundle.mjs --check |

Current verification passes lint, typecheck, 102/102 unit tests, production build and development preview exclusion. [Sequential live validation](docs/LIVE_SUPABASE_VALIDATION_SUMMARY.md) records 120 grouped PASS checks, zero FAIL/current BLOCKED, including one local preservation check. Hosted concurrency was not tested; separate local PostgreSQL evidence covers ten schedules.

## Database and application status

Seven migrations are already manually deployed to the intended Supabase project. **Never replay the initial migrations or deploy_fresh_database.sql there.** Sources are immutable; [the manifest](docs/DATABASE_MIGRATION_MANIFEST.json) preserves their hashes. Future automatic schema pushes require separately approved [migration-history adoption](docs/MIGRATION_HISTORY_PLAN.md).

The shared core supplies profiles, households, membership, invitations, a safe public-profile view, authorised RPCs and typed client/contracts. See [schema and security](supabase/README.md) and [shared contracts](docs/SHARED_CONTRACTS.md). [Local validation](docs/DATABASE_VALIDATION.md) distinguishes executable PostgreSQL tests from simulated Auth and hosted tests.

Frontend Auth UI/providers, the confirmation callback and active-household context are not implemented; production protected routes still redirect to login. Feature implementations remain on their owning branches and feature schemas require review. Existing DEV previews are inherited from main, unchanged and excluded from production. See [preview instructions](docs/DEV_PREVIEWS.md) and [future Auth/context work](docs/AUTH_HOUSEHOLD_IMPLEMENTATION_PLAN.md).

## Project structure and release

Application code is under src; shared database types are under src/types and the configured client under src/services. SQL sources/verification/local fixtures are under supabase; local tooling is under scripts; validation and team contracts are under docs. Local bootstrap/behavioural SQL must never be run on the managed project. Binaries, private state, exact live fixture targets and build output are excluded from publication.

The [release review](docs/DATABASE_RELEASE_REVIEW.md) records base compatibility and current checks. [Publication commands](docs/DATABASE_PUBLICATION_PLAN.md), [history adoption](docs/MIGRATION_HISTORY_PLAN.md) and [test-data cleanup](docs/CONTROLLED_TEST_DATA_CLEANUP.md) are distinct, separately authorised operations. No publication or database operation is implied by this documentation.
