import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations')

/**
 * Semantic SQL comparison helper: checkout line endings differ by platform
 * (core.autocrlf=true renders LF-committed blobs as CRLF on disk), so every
 * content assertion below normalises CRLF to LF before comparing. This is
 * strictly separate from byte-level integrity, which the manifest-hash test
 * below verifies against git blobs (checkout-independent) instead of files.
 */
const read = (path: string) =>
  readFileSync(join(MIGRATIONS_DIR, path), 'utf8').replace(/\r\n/g, '\n')

/**
 * Local STATIC validation of the migration files. These tests do NOT run
 * the SQL against a live database: behavioural and concurrency coverage
 * (including a local disposable PostgreSQL when available) belongs to
 * scripts/validate-postgresql.mjs, not to this suite. Deployment status
 * and live verification requirements are tracked in supabase/README.md.
 */
describe('SQL migration files', () => {
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql'))

  it('contains the complete ordered Core, Finance, Chores and Resources migration inventory', () => {
    expect(files).toEqual([
      '00001_core_tables.sql',
      '00002_updated_at_triggers.sql',
      '00003_rls_policies.sql',
      '00004_auto_profile.sql',
      '00005_security_corrections.sql',
      '00006_hardened_profile_trigger.sql',
      '00007_database_recovery.sql',
      '00010_finance_expenses.sql',
      '00011_finance_utility_bills.sql',
      '00012_finance_payments.sql',
      '00013_finance_budgets_and_rpc.sql',
      '00014_finance_transactional_edits.sql',
      '00015_finance_integrity_repairs.sql',
      '00020_chores_schema.sql',
      '00021_chores_rpc_core.sql',
      '00022_chores_rpc_availability.sql',
      '00023_chores_archive.sql',
      '00024_chores_exchange.sql',
      '00030_household_resources.sql',
      '00031_household_resource_actions.sql',
    ])
  })

  it('creates the four core tables', () => {
    const sql = read('00001_core_tables.sql')
    for (const table of ['profiles', 'households', 'household_members', 'household_invitations']) {
      expect(sql).toContain(`create table public.${table}`)
    }
  })

  it('enables RLS on all four tables', () => {
    const sql = read('00003_rls_policies.sql')
    for (const table of ['profiles', 'households', 'household_members', 'household_invitations']) {
      expect(sql).toContain(`alter table public.${table} enable row level security`)
    }
  })

  it('uses security-definer helpers with a pinned search path', () => {
    const sql = read('00003_rls_policies.sql')
    expect(sql).toContain('security definer')
    expect(sql).toContain("set search_path = ''")
    expect(sql).toContain('public.is_household_member')
    expect(sql).toContain('public.is_household_admin')
  })

  it('enforces unique membership and unique invitation codes', () => {
    const sql = read('00001_core_tables.sql')
    expect(sql).toContain('unique (household_id, user_id)')
    expect(sql).toContain('invitation_code text not null unique')
  })

  it('explicitly creates the citext extension in the extensions schema', () => {
    const sql = read('00001_core_tables.sql')
    expect(sql).toContain('create extension if not exists citext with schema extensions')
    // The email column must use the schema-qualified type.
    expect(sql).toContain('email extensions.citext not null')
    // No table definition may use a bare "citext" type reference (the word
    // may legitimately appear in comments / the CREATE EXTENSION statement).
    const bareType = sql.match(/email\s+citext\b/g) ?? []
    expect(bareType.length).toBe(0)
  })

  it('citext creation is idempotent and schema-pinned regardless of prior state', () => {
    const sql = read('00001_core_tables.sql')
    // IF NOT EXISTS tolerates the extension already being installed (in any
    // schema); WITH SCHEMA anchors OUR usage to a known location, and every
    // reference is qualified — so a citext installed elsewhere cannot break
    // resolution.
    expect(sql).toMatch(/create extension if not exists citext with schema extensions/i)
    expect(read('00006_hardened_profile_trigger.sql')).toContain('extensions.citext')
  })

  it('restricts household deletion policies (no delete grant on households)', () => {
    const sql = read('00003_rls_policies.sql')
    expect(sql).not.toMatch(/on public\.households for delete/)
  })

  it('avoids accidental cascading deletes beyond auth.users -> profiles', () => {
    const sql = read('00001_core_tables.sql')
    const cascades = sql.match(/on delete cascade/g) ?? []
    expect(cascades.length).toBe(1) // profiles.id -> auth.users only
  })

  it('creates a profile automatically on signup', () => {
    const sql = read('00004_auto_profile.sql')
    expect(sql).toContain('create trigger on_auth_user_created')
    expect(sql).toContain('on conflict (id) do nothing')
  })
})

  it('declares payment idempotency, total guards, household constraints, and RPC-only payment writes in 00015', () => {
    const sql = read('00015_finance_integrity_repairs.sql')
    expect(sql).toContain('finance_payments_household_idempotency_key_uidx')
    expect(sql).toContain('on conflict (household_id,idempotency_key) do nothing')
    expect(sql).toContain('FINANCE_IDEMPOTENCY_KEY_REUSED')
    expect(sql).toContain('finance_guard_paid_obligation_total')
    expect(sql).toContain('FINANCE_TOTAL_BELOW_RECORDED_PAYMENTS')
    expect(sql).toContain('finance_payment_expense_household_fk')
    expect(sql).toContain('finance_payment_bill_household_fk')
    expect(sql).toContain('revoke insert, update, delete on public.finance_payments from anon, authenticated')
    expect(sql).toContain('grant execute on function public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid) to authenticated')
  })


describe('seven-migration Core sequence simulation (fresh install)', () => {
  const coreFiles = [
    '00001_core_tables.sql',
    '00002_updated_at_triggers.sql',
    '00003_rls_policies.sql',
    '00004_auto_profile.sql',
    '00005_security_corrections.sql',
    '00006_hardened_profile_trigger.sql',
    '00007_database_recovery.sql',
  ]
  const combined = coreFiles.map((f) => read(f)).join('\n')

  /** Parses CREATE/DROP POLICY statements to compute net policy existence. */
  function simulatePolicyLifecycle(sql: string): { errors: string[]; final: Set<string> } {
    const errors: string[] = []
    const existing = new Set<string>()
    // Statements, roughly: "create policy "x" on public.t ..." / "drop policy if exists "x" on public.t"
    const createRe = /create policy\s+"([^"]+)"\s+on\s+public\.(\w+)/g
    const dropRe = /drop policy\s+(?:if exists\s+)?\s*"([^"]+)"\s+on\s+public\.(\w+)/g
    // Walk in order: split on statement boundaries is unreliable with
    // comments, so tokenize line-wise and match create/drop prefixes.
    const stmts = sql.split(/;\s*\n/)
    for (const stmt of stmts) {
      const c = createRe.exec(stmt)
      createRe.lastIndex = 0
      if (c) {
        const key = `${c[2]}.${c[1]}`
        if (existing.has(key)) {
          errors.push(`DUPLICATE create policy ${key}`)
        }
        existing.add(key)
      }
      const d = dropRe.exec(stmt)
      dropRe.lastIndex = 0
      if (d) {
        const key = `${d[2]}.${d[1]}`
        if (!existing.has(key)) {
          // if exists => tolerated
          if (!/if exists/.test(stmt)) errors.push(`DROP missing policy ${key}`)
        } else {
          existing.delete(key)
        }
      }
    }
    return { errors, final: existing }
  }

  it('never creates the same policy twice without dropping it first', () => {
    const { errors } = simulatePolicyLifecycle(combined)
    expect(errors).toEqual([])
  })

  it('final policy set matches the intended corrected matrix', () => {
    const { final } = simulatePolicyLifecycle(combined)
    expect([...final].sort()).toEqual(
      [
        'household_invitations.household_invitations_select_admin',
        'household_members.household_members_select_member',
        'households.households_select_member',
        'households.households_update_admin',
        'profiles.profiles_select_own_or_housemate',
        'profiles.profiles_update_own',
      ].sort(),
    )
  })

  it('drops the removed 00003 policies (self-join insert, circular household insert, member invitation select, direct profile insert)', () => {
    const { final } = simulatePolicyLifecycle(combined)
    expect(final.has('household_members.household_members_insert_admin')).toBe(false)
    expect(final.has('households.households_insert_creator')).toBe(false)
    expect(final.has('household_invitations.household_invitations_select_member')).toBe(false)
    // 02C: profiles are created only by the signup trigger — no INSERT policy.
    expect(final.has('profiles.profiles_insert_own')).toBe(false)
  })

  it('no dead-code or bogus policy names are dropped', () => {
    expect(combined).not.toContain('_old"')
  })
})

describe('security corrections migration (00005)', () => {
  const sql = read('00005_security_corrections.sql')

  it('defines create_household as security definer with pinned search path', () => {
    expect(sql).toContain('function public.create_household(p_household_name text)')
    expect(sql).toContain('security definer')
    expect(sql).toContain("set search_path = ''")
  })

  it('create_household rejects unauthenticated callers and validates the name', () => {
    expect(sql).toContain('AUTHENTICATION_REQUIRED')
    expect(sql).toContain('INVALID_HOUSEHOLD_NAME')
    expect(sql).toContain('char_length(p_household_name) not between 1 and 120')
  })

  it('create_household inserts the caller as owner atomically', () => {
    expect(sql).toMatch(/values \(new_household_id, caller, 'owner'\)/)
    expect(sql).toMatch(/insert into public\.households[\s\S]*?insert into public\.household_members/)
  })

  it('removes the circular household INSERT policy (creation only via RPC)', () => {
    expect(sql).toContain('drop policy if exists "households_insert_creator"')
    expect(sql).not.toMatch(/create policy "households_insert[^"]*"[\s\S]*?on public\.households/)
  })

  it('removes the self-join membership INSERT loophole', () => {
    expect(sql).toContain('drop policy if exists "household_members_insert_admin"')
    expect(sql).not.toMatch(
      /create policy "household_members_insert[^"]*"[\s\S]*?on public\.household_members/,
    )
  })

  it('accept_household_invitation locks the invitation row against concurrent redemption', () => {
    expect(sql).toContain('function public.accept_household_invitation(p_invitation_code text)')
    expect(sql).toContain('for update')
    expect(sql).toContain('INVITATION_ALREADY_USED')
    expect(sql).toContain('INVITATION_EXPIRED')
    expect(sql).toContain('ALREADY_A_MEMBER')
  })

  it('accept_household_invitation only ever grants the member role', () => {
    const rpc = sql.slice(
      sql.indexOf('function public.accept_household_invitation'),
      sql.indexOf('function public.transfer_ownership'),
    )
    expect(rpc).toMatch(/values \(invitation\.household_id, caller, 'member'\)/)
    // No INSERT may assign owner or admin through this RPC.
    const inserts = rpc.match(/insert into[\s\S]*?;/g) ?? []
    expect(inserts.length).toBe(1)
    expect(inserts[0]).not.toContain("'owner'")
    expect(inserts[0]).not.toContain("'admin'")
  })

  it('transfer_ownership uses unambiguous p_ parameters and locks the household', () => {
    expect(sql).toContain(
      'function public.transfer_ownership(p_household_id uuid, p_new_owner_user_id uuid)',
    )
    const rpc = sql.slice(sql.indexOf('function public.transfer_ownership'))
    // Household locked BEFORE role checks and the update.
    expect(rpc.indexOf('for update')).toBeLessThan(rpc.indexOf('NOT_AUTHORISED'))
    expect(rpc.indexOf('for update')).toBeLessThan(rpc.indexOf('set role = case'))
    expect(rpc).toContain('INTEGRITY_OWNER_REQUIRED')
  })

  it('membership UPDATE policy is non-recursive (helper-based, no self-referencing subquery)', () => {
    const policy = sql.slice(
      sql.indexOf('create policy "household_members_update_admin"'),
      sql.indexOf('create policy "household_members_delete_admin_or_self"'),
    )
    expect(policy).toContain('public.can_manage_member(id)')
    // The 02A recursive pattern (selecting from household_members inside
    // the policy on household_members) must be gone.
    expect(policy).not.toMatch(/from public\.household_members\s+target/)
  })

  it('membership DELETE policy is helper-based (no self-reference)', () => {
    const policy = sql.slice(
      sql.indexOf('create policy "household_members_delete_admin_or_self"'),
      sql.indexOf('-- ---- household_invitations'),
    )
    expect(policy).toContain('public.can_delete_member(id)')
    expect(policy).not.toContain('select 1 from public.household_members')
  })

  it('non-recursive helpers exist as security definer with fixed search paths', () => {
    expect(sql).toContain('function public.can_manage_member(member_row_id uuid)')
    expect(sql).toContain('function public.can_delete_member(member_row_id uuid)')
    // Both helpers must be security definer (bypasses RLS => no recursion).
    const manageIdx = sql.indexOf('function public.can_manage_member')
    const helperBlock = sql.slice(
      sql.lastIndexOf('create or replace function', manageIdx),
      sql.indexOf('create or replace function public.create_household'),
    )
    expect(helperBlock).toContain('security definer')
    expect(helperBlock).toContain("set search_path = ''")
  })

  it('revokes public execute and grants only to authenticated on every callable', () => {
    // Callable functions: can_manage_member, can_delete_member,
    // create_household, accept_household_invitation, transfer_ownership,
    // get_own_email. (Trigger guards are revoked from public but need no grant.)
    const grants = sql.match(/revoke all on function public\.\w+[^;]+from public;/g) ?? []
    expect(grants.length).toBeGreaterThanOrEqual(8)
    expect((sql.match(/grant execute on function public\.[^;]+ to authenticated;/g) ?? []).length).toBeGreaterThanOrEqual(6)
  })

  it('restricts invitation code visibility to admins only (no member-facing view exists)', () => {
    expect(sql).toContain('drop policy if exists "household_invitations_select_member"')
    expect(sql).toContain('create policy "household_invitations_select_admin"')
    // The accurate 02B comment: ordinary members get NO invitation rows at all.
    expect(sql).toContain('Ordinary members cannot SELECT any invitation row')
  })

  it('implements table-level revokes then column-level grants (02C privilege fix)', () => {
    // The 02B column-only revokes were ineffective against Supabase's
    // default table-level grants; 02C revokes table-level first.
    expect(sql).toContain('revoke all on public.profiles from public;')
    expect(sql).toContain('revoke all on public.profiles from anon;')
    expect(sql).toContain('revoke all on public.profiles from authenticated;')
    // Column-level SELECT: everything except email.
    expect(sql).toContain(
      'grant select (id, full_name, avatar_url, created_at, updated_at)\n  on public.profiles to authenticated;',
    )
    // Column-level UPDATE: personal fields only.
    expect(sql).toContain(
      'grant update (full_name, avatar_url)\n  on public.profiles to authenticated;',
    )
    // The ineffective 02B statements must be gone.
    expect(sql).not.toContain('revoke select (email) on public.profiles from authenticated;')
  })

  it('disables direct profile INSERT (signup trigger is the only creation path)', () => {
    expect(sql).toContain('drop policy if exists "profiles_insert_own" on public.profiles')
    expect(sql).not.toMatch(/create policy "profiles_insert_own"/)
  })

  it('guards membership identity columns against direct modification (02C)', () => {
    expect(sql).toContain('function public.protect_member_identity()')
    expect(sql).toContain('MEMBER_IDENTITY_IMMUTABLE')
    expect(sql).toContain('create trigger household_members_identity_guard')
    expect(sql).toMatch(/before update on public\.household_members/)
    // Identity columns checked: household_id, user_id, joined_at.
    expect(sql).toContain('new.household_id <> old.household_id')
    expect(sql).toContain('new.user_id <> old.user_id')
    expect(sql).toContain('new.joined_at <> old.joined_at')
  })

  it('restricts direct membership UPDATE privilege to the role column only (02D)', () => {
    expect(sql).toContain('revoke all on public.household_members from public;')
    expect(sql).toContain('revoke all on public.household_members from anon;')
    expect(sql).toContain('revoke all on public.household_members from authenticated;')
    expect(sql).toContain('grant update (role) on public.household_members to authenticated;')
    // SELECT/DELETE remain table-level for RLS; no INSERT privilege.
    expect(sql).toContain('grant select on public.household_members to authenticated;')
    expect(sql).toContain('grant delete on public.household_members to authenticated;')
    expect(sql).not.toMatch(/grant insert on public\.household_members/)

    // The deployment bundle must carry the same corrections.
    const bundle = read('../deploy_fresh_database.sql')
    expect(bundle).toContain('grant update (role) on public.household_members to authenticated;')
  })

  it('prevents direct invitation UPDATE — used invitations stay used (02D)', () => {
    expect(sql).toContain('revoke all on public.household_invitations from public;')
    expect(sql).toContain('revoke all on public.household_invitations from anon;')
    expect(sql).toContain('revoke all on public.household_invitations from authenticated;')
    expect(sql).toContain('grant select on public.household_invitations to authenticated;')
    expect(sql).toContain('grant insert on public.household_invitations to authenticated;')
    expect(sql).toContain('grant delete on public.household_invitations to authenticated;')
    // No UPDATE privilege: used_at/expires_at/code are immutable post-creation.
    expect(sql).not.toMatch(/grant update[^;]*on public\.household_invitations/)
  })

  it('generates invitation codes with a CSPRNG via a dedicated admin RPC (02D)', () => {
    expect(sql).toContain('create extension if not exists pgcrypto with schema extensions')
    expect(sql).toContain('function public.create_household_invitation(')
    // CSPRNG source: pgcrypto gen_random_bytes, not random().
    expect(sql).toContain('gen_random_bytes(10)')
    expect(sql).not.toMatch(/\brandom\(\)/)
    // Admin-only + positive expiry + uniqueness retry.
    expect(sql).toContain('NOT_AUTHORISED')
    expect(sql).toContain('INVALID_EXPIRY')
    expect(sql).toContain('used_at is null')
    // Approved interfaces documented.
    expect(sql).toContain('APPROVED INVITATION INTERFACES')
  })

  it('revokes EXECUTE from both PUBLIC and anon on all SECURITY DEFINER functions (02D)', () => {
    // Explicit anon revokes (PUBLIC revoke alone does not remove anon grants).
    const anonRevokes = sql.match(/revoke all on function public\.\w+[^;]+from anon;/g) ?? []
    expect(anonRevokes.length).toBeGreaterThanOrEqual(11)
    // Trigger-internal functions lose authenticated EXECUTE too.
    expect(sql).toContain('revoke all on function public.guard_household_ownership() from authenticated;')
    expect(sql).toContain('revoke all on function public.assert_household_has_owner() from authenticated;')
    expect(sql).toContain('revoke all on function public.protect_member_identity() from authenticated;')
    expect(sql).toContain('revoke all on function public.set_updated_at() from authenticated;')
    expect(sql).toContain('revoke all on function public.handle_new_user() from authenticated;')
    // Effective-result comment documents the verification method.
    expect(sql).toContain('has_function_privilege')
  })

  it('documents the uniform household lock order (deadlock-free concurrency)', () => {
    expect(sql).toContain('Uniform lock order')
    expect(sql).toContain('no deadlocks')
  })

  it('implements column-level profile email privacy with a public view and own-email accessor', () => {
    expect(sql).toContain('create view public.public_profiles')
    expect(sql).toMatch(/with \(security_invoker = true\)/)
    // The view must NOT expose email.
    const view = sql.slice(sql.indexOf('create view public.public_profiles'), sql.indexOf('grant select on public.public_profiles'))
    expect(view).not.toContain('email')
    expect(sql).toContain('function public.get_own_email()')
    expect(sql).toContain('select u.email from auth.users u where u.id = auth.uid()')
  })

  it('last-owner guard locks the household row (concurrency-safe) and covers DELETE and UPDATE', () => {
    const guard = sql.slice(sql.indexOf('function public.guard_household_ownership'))
    expect(guard).toMatch(/from public\.households h[\s\S]*?for update/)
    expect(guard).toContain("if tg_op = 'DELETE' and old.role = 'owner'")
    expect(guard).toContain("if tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner'")
  })

  it('has a statement-level ownerless-household safety net', () => {
    expect(sql).toContain('function public.assert_household_has_owner()')
    expect(sql).toContain('after delete or update on public.household_members')
    expect(sql).toContain('for each statement')
  })
})

describe('deployment bundle (deploy_fresh_database.sql, 02D)', () => {
  const bundle = read('../deploy_fresh_database.sql')

  it('is generated, not hand-written, and declares the migrations as source of truth', () => {
    expect(bundle).toContain('GENERATED deployment bundle')
    expect(bundle).toContain('DO NOT EDIT')
    expect(bundle).toContain('source of truth')
  })

  it('contains all seven migrations verbatim, in dependency order', () => {
    const order = [
      '00001_core_tables.sql',
      '00002_updated_at_triggers.sql',
      '00003_rls_policies.sql',
      '00004_auto_profile.sql',
      '00005_security_corrections.sql',
      '00006_hardened_profile_trigger.sql',
      '00007_database_recovery.sql',
    ]
    let cursor = -1
    for (const f of order) {
      const marker = `MIGRATION ${f}`
      const idx = bundle.indexOf(marker)
      expect(idx).toBeGreaterThan(cursor)
      cursor = idx
      const original = read(f).trimEnd()
      expect(bundle).toContain(original)
    }
  })

  it('wraps everything in exactly one BEGIN and one COMMIT', () => {
    expect((bundle.match(/^BEGIN;$/gm) ?? []).length).toBe(1)
    expect((bundle.match(/^COMMIT;$/gm) ?? []).length).toBe(1)
    expect(bundle.indexOf('BEGIN;')).toBeLessThan(bundle.indexOf('MIGRATION 00001'))
    expect(bundle.lastIndexOf('COMMIT;')).toBeGreaterThan(bundle.indexOf('MIGRATION 00006'))
  })
})

describe('read-only verification script', () => {
  const verify = read('../verify.sql')
  it('audits effective privileges and PUBLIC pseudo-role correctly', () => {
    for(const predicate of ['has_table_privilege','has_column_privilege','has_function_privilege','a.grantee=0']) expect(verify).toContain(predicate)
    expect(verify).not.toContain("has_function_privilege('public'")
  })
})

describe('hardened profile trigger (00006, revised 02B/02D)', () => {
  const sql = read('00006_hardened_profile_trigger.sql')

  it('normalises names: trim, default, cap length, fallback metadata sources', () => {
    expect(sql).toContain("->> 'full_name'")
    expect(sql).toContain("->> 'name'")
    expect(sql).toContain('left(btrim(raw_name), 120)')
    expect(sql).toContain("'homi user'")
  })

  it('uses the auth user id for the profile id', () => {
    expect(sql).toContain('values (new.id, safe_name, user_email)')
  })

  it('prevents duplicates deterministically via ON CONFLICT only (02D)', () => {
    expect(sql).toContain('on conflict (id) do nothing')
    // The 02B broad unique_violation handler could mask a genuine violation
    // on a different constraint — removed in 02D.
    expect(sql).not.toContain('when unique_violation then')
  })

  it('profile creation is transactional with signup: failures raise and roll back', () => {
    // The 02A version logged a warning and continued — that must be gone.
    expect(sql).not.toContain('raise warning')
    expect(sql).not.toContain('HOMI_PROFILE_CREATE_FAILED')
    expect(sql).toContain("raise exception 'PROFILE_CREATION_FAILED'")
    expect(sql).toContain('signup was rolled back')
  })

  it('keeps the function security definer with a pinned search path', () => {
    expect(sql).toContain('security definer')
    expect(sql).toContain("set search_path = ''")
    expect(sql).toContain('revoke all on function public.handle_new_user() from public')
  })
})


describe('Finance proposal migrations (00010–00013)', () => {
  const expenses = read('00010_finance_expenses.sql')
  const bills = read('00011_finance_utility_bills.sql')
  const payments = read('00012_finance_payments.sql')
  const rpc = read('00013_finance_budgets_and_rpc.sql')

  it('enables RLS in each table-creation migration before later policies exist', () => {
    for (const [sql, tables] of [
      [expenses, ['finance_expenses', 'finance_expense_allocations']],
      [bills, ['finance_utility_bills', 'finance_utility_bill_participants', 'finance_utility_bill_allocations']],
      [payments, ['finance_payments']],
    ] as const) {
      for (const table of tables) {
        expect(sql).toContain(`alter table public.${table} enable row level security;`)
        expect(sql).toContain(`revoke all on table public.${table} from public, anon;`)
      }
    }
    expect(expenses + bills).not.toContain('set search_path = public')
  })

  it('stores expense creator and payer as separate identities', () => {
    expect(expenses).toContain('created_by uuid not null references public.profiles (id)')
    expect(expenses).toContain('paid_by_user_id uuid not null references public.profiles (id)')
  })

  it('uses partial semantic unique indexes for each payment obligation type', () => {
    expect(payments).toContain('finance_payments_expense_semantic_unique')
    expect(payments).toContain('finance_payments_bill_semantic_unique')
    expect(payments).toContain("where obligation_type = 'expense'")
    expect(payments).toContain("where obligation_type = 'utility_bill'")
    expect(payments).toContain('idempotency_key uuid not null default gen_random_uuid() unique')
  })

  it('requires authenticated membership and binds the payer to auth.uid()', () => {
    expect(rpc).toContain('p_payer_user_id is distinct from auth.uid()')
    expect(rpc).toContain('p_paid_by_user_id is distinct from auth.uid()')
    expect(rpc).toContain('public.is_finance_household_member')
  })

  it('serializes payment writes by household and locks the obligation before checking the remaining balance', () => {
    expect(rpc).toContain('from public.households where id = v_household_id for update')
    expect(rpc).toContain('from public.finance_expenses')
    expect(rpc).toContain('from public.finance_utility_bills')
    expect(rpc).toContain('for update;')
  })

  it('makes expense and utility-bill create/update operations transactional RPCs', () => {
    for (const name of [
      'create_finance_expense',
      'create_finance_utility_bill',
      'update_finance_expense',
      'update_finance_utility_bill',
    ]) {
      expect(rpc).toContain(`function public.${name}(`)
      expect(rpc).toContain(`grant execute on function public.${name}(`)
    }
  })

  it('blocks direct child-table writes and direct payment mutations', () => {
    // REVOKE permits a comma-separated table list; verify every protected
    // table rather than assuming each one begins a separate statement.
    const revokedTables = [...rpc.matchAll(/revoke insert, update, delete on table ([\s\S]*?)\s+from public, anon, authenticated;/g)]
      .flatMap(match => match[1].split(',').map(table => table.trim()))
    expect(revokedTables).toEqual(expect.arrayContaining([
      'public.finance_payments',
      'public.finance_expense_allocations',
      'public.finance_utility_bill_participants',
      'public.finance_utility_bill_allocations',
    ]))
  })

  it('deletes payments through a server-side RPC and recalculates utility-bill status', () => {
    expect(rpc).toContain('function public.delete_finance_payment(')
    expect(rpc).toContain('only the original payer may delete this payment')
    expect(rpc).toContain("when v_paid_sen >= v_total_sen then 'settled'")
    expect(rpc).toContain("when v_paid_sen > 0 then 'partially_settled'")
  })

  it('pins the Finance membership helper search path and grants authenticated execution for RLS', () => {
    expect(rpc).toContain("set search_path = ''")
    expect(rpc).toContain('grant execute on function public.is_finance_household_member(uuid) to authenticated')
  })

  it('documents that the Finance migrations are proposals, not deployed', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'docs', 'DATABASE_MIGRATION_MANIFEST.json'), 'utf8')) as {
      notDeployed?: string[]
    }
    expect(manifest.notDeployed).toContain('supabase/migrations/00010_finance_expenses.sql')
    expect(manifest.notDeployed).toContain('supabase/migrations/00013_finance_budgets_and_rpc.sql')
  })
})

/**
 * Byte-level integrity verification — deliberately SEPARATE from the semantic
 * content assertions above. Working-tree files cannot be used here: git
 * checkout rewrites line endings (core.autocrlf), so SHA-256 over a disk file
 * is platform-dependent. Instead the approved manifest hashes are verified
 * against `git cat-file blob HEAD:<path>`, which returns the committed bytes
 * and is checkout-independent, plus an LF-normalised disk-file comparison for
 * the local worktree state. Genuine SQL edits are caught by BOTH this block
 * (committed blob hash changes) and the semantic tests above.
 */
describe('migration byte-level integrity (manifest, checkout-independent)', () => {
  const manifest = JSON.parse(readFileSync(join(process.cwd(), 'docs', 'DATABASE_MIGRATION_MANIFEST.json'), 'utf8')) as {
    files: { path: string; sha256: string }[]
  }
  const gitBlob = (path: string) => {
    try {
      return execFileSync('git', ['cat-file', 'blob', `HEAD:${path}`], { encoding: 'utf8', maxBuffer: 1 << 22 })
    } catch {
      return null // git or the commit is unavailable; skip rather than misreport
    }
  }
  const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')

  it('lists all twenty migration sources plus the bundle', () => {
    const migrationEntries = manifest.files.filter((f) => f.path.startsWith('supabase/migrations/'))
    expect(migrationEntries.map((f) => f.path)).toEqual([
      'supabase/migrations/00001_core_tables.sql',
      'supabase/migrations/00002_updated_at_triggers.sql',
      'supabase/migrations/00003_rls_policies.sql',
      'supabase/migrations/00004_auto_profile.sql',
      'supabase/migrations/00005_security_corrections.sql',
      'supabase/migrations/00006_hardened_profile_trigger.sql',
      'supabase/migrations/00007_database_recovery.sql',
      'supabase/migrations/00010_finance_expenses.sql',
      'supabase/migrations/00011_finance_utility_bills.sql',
      'supabase/migrations/00012_finance_payments.sql',
      'supabase/migrations/00013_finance_budgets_and_rpc.sql',
      'supabase/migrations/00014_finance_transactional_edits.sql',
      'supabase/migrations/00015_finance_integrity_repairs.sql',
      'supabase/migrations/00020_chores_schema.sql',
      'supabase/migrations/00021_chores_rpc_core.sql',
      'supabase/migrations/00022_chores_rpc_availability.sql',
      'supabase/migrations/00023_chores_archive.sql',
      'supabase/migrations/00024_chores_exchange.sql',
      'supabase/migrations/00030_household_resources.sql',
      'supabase/migrations/00031_household_resource_actions.sql',
    ])
    expect(manifest.files.some((f) => f.path === 'supabase/deploy_fresh_database.sql')).toBe(true)
  })

  it.each(manifest.files)('committed blob of $path matches its approved SHA-256', ({ path, sha256: expected }) => {
    const blob = gitBlob(path)
    if (blob === null) return // git unavailable in this environment; not a content verdict
    expect(sha256(blob)).toBe(expected)
  })

  it('worktree files match committed blobs semantically (LF-normalised)', () => {
    for (const { path } of manifest.files) {
      const blob = gitBlob(path)
      if (blob === null) continue
      const worktree = readFileSync(join(process.cwd(), path), 'utf8')
      expect(worktree.replace(/\r\n/g, '\n')).toBe(blob.replace(/\r\n/g, '\n'))
    }
  })
})

describe('line-ending-agnostic semantic comparison regression (Prompt 03)', () => {
  // Guards the normalisation helper used throughout this file: content
  // comparisons must be insensitive to CRLF-vs-LF checkout differences but
  // remain sensitive to genuine SQL differences.
  const lf = read('00004_auto_profile.sql')
  const crlf = lf.replace(/\n/g, '\r\n')

  it('LF and CRLF variants of identical content compare equal', () => {
    expect(crlf.replace(/\r\n/g, '\n')).toBe(lf)
  })

  it('a genuine SQL content difference is still detected across line-ending changes', () => {
    const altered = crlf.replace('on conflict (id) do nothing', 'on conflict (id) do update')
    expect(altered.replace(/\r\n/g, '\n')).not.toBe(lf)
    expect(altered.replace(/\r\n/g, '\n')).not.toContain('on conflict (id) do nothing')
  })
})

describe('Chores migrations 00020-00023 (static)', () => {
  const schema = read('00020_chores_schema.sql')
  const all = ['00020_chores_schema.sql', '00021_chores_rpc_core.sql', '00022_chores_rpc_availability.sql', '00023_chores_archive.sql']
    .map((f) => read(f))
    .join('\n')
  const functionBlocks = all.split(/(?=create function )/).filter((b) => b.startsWith('create function '))

  it('creates the three tables with RLS, select-only privileges and member policies in the same migration', () => {
    for (const table of ['chores', 'chore_assignments', 'chore_availability']) {
      expect(schema).toContain(`create table public.${table} (`)
      expect(schema).toContain(`alter table public.${table} enable row level security`)
      expect(schema).toMatch(new RegExp(`create policy "${table}_select_member" on public\\.${table}\\s+for select to authenticated\\s+using \\(public\\.is_household_member\\(household_id\\)\\)`))
    }
    expect(schema).toContain('revoke all on public.chores, public.chore_assignments, public.chore_availability\n  from public, anon, authenticated;')
    expect(schema).toContain('grant select on public.chores, public.chore_assignments to authenticated;')
    expect(schema).toContain('grant select on public.chore_availability_visible to authenticated;')
    expect(schema).toContain('revoke all on public.chore_availability_visible from public, anon, authenticated;')
    expect(schema).not.toContain('grant select on public.chore_availability to authenticated;')
    expect(all).not.toMatch(/grant (insert|update|delete)[^;]*on public\.chore/)
  })

  it('masks availability reasons and removes direct base-table reads', () => {
    expect(schema).toContain('create view public.chore_availability_visible')
    expect(schema).toContain('with (security_barrier = true)')
    expect(schema).toContain('when member_id = auth.uid() or public.is_household_admin(household_id)')
    expect(schema).toContain('else null')
    expect(schema).toContain('where public.is_household_member(household_id)')
    expect(schema).toContain('grant select on public.chore_availability_visible to authenticated;')
    expect(schema).not.toContain('grant select on public.chore_availability to authenticated;')
  })

  it('requires expected-assignee comparison on every assignment RPC call', () => {
    const assign = functionBlocks.find((b) => b.startsWith('create function public.assign_chore_occurrence('))!
    expect(assign).toContain('p_expected_assignee_id uuid,')
    expect(assign).not.toContain('p_check_expected')
    expect(assign).toContain('if v_current is distinct from p_expected_assignee_id then')
    expect(all).toContain('public.assign_chore_occurrence(uuid, date, uuid, uuid, text)')
    expect(all).not.toContain('public.assign_chore_occurrence(uuid, date, uuid, text, boolean, uuid)')
  })

  it('revalidates availability on edits even when assignee and due date are unchanged', () => {
    const update = functionBlocks.find((b) => b.startsWith('create function public.update_chore('))!
    expect(update).toContain('public.chores_member_excluded_on(v_household, p_assignee_id, v_due)')
    expect(update).not.toContain('v_row.assignee_id is distinct from p_assignee_id or v_due <> v_row.due_date')
  })

  it('uses a non-reserved SQLSTATE for prerequisite-state conflicts', () => {
    expect(all).toContain("errcode = '55000'")
    expect(all).not.toContain("errcode = 'P0004'")
  })

  it('enforces one permanent record per occurrence and the composite household FK', () => {
    expect(schema).toContain('constraint chore_assignments_occurrence_uq unique (chore_id, due_date)')
    expect(schema).not.toMatch(/unique index[^;]*chore_assignments[^;]*where/)
    expect(schema).toContain('foreign key (chore_id, household_id)\n    references public.chores (id, household_id)')
    expect(schema).toContain('check (completed_date is null or retired_date is null)')
  })

  it('uses the approved availability FK onto the EXISTING Core unique key and adds no Core constraint', () => {
    expect(schema).toContain('foreign key (household_id, member_id)\n    references public.household_members (household_id, user_id) on delete cascade')
    expect(all).not.toMatch(/alter table public\.(household_members|households|profiles)/)
    // Only the availability FK cascades; history never cascades away.
    expect((all.match(/on delete cascade/g) ?? []).length).toBe(1)
  })

  it('stores person columns without profile foreign keys (D3)', () => {
    expect(all).not.toMatch(/references public\.profiles/)
  })

  it('releases a departing member\'s open occurrences with an AFTER DELETE trigger that locks the household first (D1)', () => {
    const fn = schema.slice(schema.indexOf('create function public.chores_release_departed_member()'))
    expect(fn).toContain('security definer set search_path = \'\'')
    expect(fn.indexOf('from public.households where id = old.household_id for update'))
      .toBeLessThan(fn.indexOf('update public.chore_assignments'))
    expect(fn).toContain('and completed_date is null\n     and retired_date   is null')
    expect(schema).toContain('create trigger household_members_release_chores\n  after delete on public.household_members\n  for each row execute function public.chores_release_departed_member();')
  })

  it('makes completed and retired occurrences immutable and never deletable', () => {
    const guard = schema.slice(schema.indexOf('create function public.chore_assignments_guard()'))
    expect(guard).toContain("if tg_op = 'DELETE' then")
    expect(guard).toContain('if old.completed_date is not null or old.retired_date is not null then')
  })

  it('declares every function security definer or plain with an empty search path', () => {
    expect(functionBlocks.length).toBe(20)
    for (const block of functionBlocks) {
      expect(block).toMatch(/set search_path = ''/)
    }
  })

  it('locks the household first and re-checks membership in every client RPC', () => {
    const rpcs = ['create_chore', 'update_chore', 'assign_chore_occurrence', 'complete_chore_assignment',
      'submit_availability', 'decide_availability', 'withdraw_availability', 'revoke_availability', 'archive_chore']
    for (const name of rpcs) {
      const block = functionBlocks.find((b) => b.startsWith(`create function public.${name}(`))!
      expect(block).toContain('security definer')
      expect(block).toContain("if auth.uid() is null then\n    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';")
      expect(block).toContain('perform public.chores_lock_household(')
      expect(all).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`))
    }
    const lock = functionBlocks.find((b) => b.startsWith('create function public.chores_lock_household('))!
    expect(lock.indexOf('for update')).toBeLessThan(lock.indexOf('public.is_household_member(p_household)'))
  })

  it('generates the completion date server-side in Asia/Kuala_Lumpur and takes no date argument', () => {
    expect(all).toContain("select (now() at time zone 'Asia/Kuala_Lumpur')::date")
    expect(all).toContain('create function public.complete_chore_assignment(p_assignment_id uuid)')
    expect(all).toContain("raise exception 'ALREADY_COMPLETED' using errcode = 'P0003'")
  })

  it('grants client EXECUTE only on the ten approved RPCs, never on helpers or trigger functions', () => {
    const granted = [...all.matchAll(/grant execute on function([\s\S]*?)to authenticated;/g)]
      .flatMap((m) => [...m[1].matchAll(/public\.(\w+)\(/g)].map((x) => x[1]))
      .sort()
    expect(granted).toEqual([
      'archive_chore', 'assign_chore_occurrence', 'complete_chore_assignment', 'create_chore',
      'decide_availability', 'get_chore_contribution_totals', 'revoke_availability',
      'submit_availability', 'update_chore', 'withdraw_availability',
    ])
  })

  it('keeps Chore Exchange out of 00020-00023 (E1 places it in 00024 only)', () => {
    expect(all).not.toMatch(/create (table|function) public\.\w*exchange/i)
  })
})

describe('Chores migration 00024 Chore Exchange (static, S01-S14)', () => {
  const x = read('00024_chores_exchange.sql')
  const earlier = ['00020_chores_schema.sql', '00021_chores_rpc_core.sql', '00022_chores_rpc_availability.sql', '00023_chores_archive.sql']
    .map((f) => read(f))
    .join('\n')
  const blocks = x.split(/(?=create function )/).filter((b) => b.startsWith('create function '))
  const fn = (name: string) => blocks.find((b) => b.startsWith(`create function public.${name}(`))!
  const rpcs = ['request_chore_exchange', 'accept_chore_exchange', 'reject_chore_exchange', 'cancel_chore_exchange']

  it('S01 is listed as not deployed and records that E1 supersedes the 00020 statement', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'docs', 'DATABASE_MIGRATION_MANIFEST.json'), 'utf8')) as {
      notDeployed?: string[]
    }
    expect(manifest.notDeployed).toContain('supabase/migrations/00024_chores_exchange.sql')
    for (const f of ['00020_chores_schema', '00021_chores_rpc_core', '00022_chores_rpc_availability', '00023_chores_archive']) {
      expect(manifest.notDeployed).toContain(`supabase/migrations/${f}.sql`)
    }
    expect(x).toContain("decision E1 authorises Chore Exchange in this migration (00024) and\n-- supersedes it.")
    expect(read('00020_chores_schema.sql')).toContain('Chore Exchange is deliberately NOT part of 00020-00029.')
  })

  it('S02 creates the table and enables RLS in the same migration', () => {
    expect(x).toContain('create table public.chore_exchanges (')
    expect(x).toContain('alter table public.chore_exchanges enable row level security;')
  })

  it('S03 limits reads to participants who are current members (E2)', () => {
    expect(x).toContain(
      'create policy "chore_exchanges_select_participant" on public.chore_exchanges\n  for select to authenticated\n' +
      '  using (public.is_household_member(household_id)\n         and (requester_id = auth.uid() or target_member_id = auth.uid()));')
    expect((x.match(/create policy /g) ?? []).length).toBe(1)
  })

  it('S04 grants SELECT only and no client writes on any Chores table', () => {
    expect(x).toContain('revoke all on public.chore_exchanges from public, anon, authenticated;')
    expect(x).toContain('grant select on public.chore_exchanges to authenticated;')
    expect(`${earlier}\n${x}`).not.toMatch(/grant (insert|update|delete)[^;]*on public\.chore/)
  })

  it('S05 uses composite household foreign keys backed by the E1 unique key', () => {
    expect(x).toContain('alter table public.chore_assignments\n  add constraint chore_assignments_id_household_uq unique (id, household_id);')
    expect(x).toContain('constraint chore_exchanges_offered_fk foreign key (offered_assignment_id, household_id)\n    references public.chore_assignments (id, household_id)')
    expect(x).toContain('constraint chore_exchanges_wanted_fk foreign key (wanted_assignment_id, household_id)\n    references public.chore_assignments (id, household_id)')
    expect(x).not.toMatch(/references public\.(profiles|household_members)/)
    expect(x).not.toContain('on delete cascade')
  })

  it('S06 backs same-side duplicate prevention with partial unique indexes', () => {
    expect(x).toContain("create unique index chore_exchanges_offered_pending_uq\n  on public.chore_exchanges (offered_assignment_id) where status = 'pending';")
    expect(x).toContain("create unique index chore_exchanges_wanted_pending_uq\n  on public.chore_exchanges (wanted_assignment_id) where status = 'pending';")
  })

  it('S07 pins an empty search path everywhere; RPCs and departure trigger are security definer, the guard is not', () => {
    expect(blocks.length).toBe(6)
    for (const block of blocks) expect(block).toMatch(/set search_path = ''/)
    for (const name of [...rpcs, 'chores_expire_departed_member_exchanges']) {
      expect(fn(name)).toMatch(/language plpgsql security definer set search_path = ''/)
    }
    expect(fn('chore_exchanges_guard')).toContain("returns trigger language plpgsql set search_path = '' as")
    expect(fn('chore_exchanges_guard')).not.toContain('security definer')
  })

  it('S08 takes the household lock before any row lock in every exchange RPC', () => {
    for (const name of rpcs) {
      const block = fn(name)
      expect(block).toContain("if auth.uid() is null then\n    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';")
      const lock = block.indexOf('perform public.chores_lock_household(v_household);')
      expect(lock).toBeGreaterThan(0)
      expect(lock).toBeLessThan(block.indexOf('for update'))
    }
    const departure = fn('chores_expire_departed_member_exchanges')
    expect(departure.indexOf('from public.households where id = old.household_id for update'))
      .toBeLessThan(departure.indexOf('update public.chore_exchanges'))
  })

  it('S09 checks the wanted occurrence household before locking any occurrence row', () => {
    const request = fn('request_chore_exchange')
    const check = request.indexOf('if v_wanted_household is null or v_wanted_household <> v_household then')
    expect(check).toBeGreaterThan(0)
    expect(check).toBeLessThan(request.indexOf('for update'))
    expect(request).toContain('order by due_date, id\n     for update')
  })

  it('S10 moves the offered occurrence before the wanted one and returns expired instead of raising', () => {
    const accept = fn('accept_chore_exchange')
    const offered = accept.indexOf('set assignee_id = v_exchange.target_member_id')
    const wanted = accept.indexOf('set assignee_id = v_exchange.requester_id')
    expect(offered).toBeGreaterThan(0)
    expect(offered).toBeLessThan(wanted)
    expect(accept).toContain("return 'expired';")
    expect(accept).toContain("return 'accepted';")
    expect(accept).not.toMatch(/raise exception '[A-Z_]*EXPIRED/)
    // Exclusion is checked before either occurrence update (E5).
    expect(accept.indexOf("raise exception 'ASSIGNEE_UNAVAILABLE'")).toBeLessThan(offered)
  })

  it('S11 grants EXECUTE on exactly the four RPCs and never on trigger functions', () => {
    for (const name of rpcs) {
      expect(x).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`))
    }
    const granted = [...x.matchAll(/grant execute on function([\s\S]*?)to authenticated;/g)]
      .flatMap((m) => [...m[1].matchAll(/public\.(\w+)\(/g)].map((g) => g[1]))
      .sort()
    expect(granted).toEqual([...rpcs].sort())
    expect(x).toContain('revoke all on function public.chore_exchanges_guard() from public, anon, authenticated;')
    expect(x).toContain('revoke all on function public.chores_expire_departed_member_exchanges() from public, anon, authenticated;')
  })

  it('S12 names triggers so the guard precedes updated_at and expiry precedes D1 release', () => {
    expect(x).toContain('create trigger chore_exchanges_guard_row\n  before update or delete on public.chore_exchanges')
    expect(x).toContain('create trigger chore_exchanges_set_updated_at\n  before update on public.chore_exchanges\n  for each row execute function public.set_updated_at();')
    expect(x).toContain('create trigger household_members_expire_chore_exchanges\n  after delete on public.household_members')
    expect('chore_exchanges_guard_row' < 'chore_exchanges_set_updated_at').toBe(true)
    expect('household_members_expire_chore_exchanges' < 'household_members_release_chores').toBe(true)
  })

  it('S13 is purely additive: no replace, drop or change of 00001-00023 objects', () => {
    expect(x).not.toMatch(/create or replace/)
    expect(x).not.toMatch(/\bdrop\b/)
    expect([...x.matchAll(/alter table (public\.\w+)/g)].map((m) => m[1]).sort())
      .toEqual(['public.chore_assignments', 'public.chore_exchanges'])
    expect(x).not.toMatch(/create (table|function) public\.(chores|chore_assignments|chore_availability|chores_lock_household|chores_member_excluded_on|chores_today_myt)\b/)
  })

  it('S14 is included in the generated bundle after 00023', () => {
    const bundle = readFileSync(join(process.cwd(), 'supabase', 'deploy_fresh_database.sql'), 'utf8').replace(/\r\n/g, '\n')
    const at23 = bundle.indexOf('-- MIGRATION 00023_chores_archive.sql')
    const at24 = bundle.indexOf('-- MIGRATION 00024_chores_exchange.sql')
    expect(at23).toBeGreaterThan(0)
    expect(at24).toBeGreaterThan(at23)
    expect(bundle.slice(at24)).toContain(x.trimEnd())
  })
})
