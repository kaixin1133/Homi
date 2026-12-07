// Isolated cluster only. No remote connection or project credentials used.
import { spawnSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const bin = process.env.HOMI_PG_BIN
if (!bin || !existsSync(join(bin, 'postgres.exe'))) throw Error('Set HOMI_PG_BIN to extracted PostgreSQL bin directory')
const root = resolve('C:/Users/HP/AppData/Local/Temp/homi-postgresql-validation', `run-${Date.now()}`)
mkdirSync(root, { recursive: true })
const data = join(root, 'data')
const password = randomBytes(32).toString('hex')
const pwfile = join(root, 'password')
writeFileSync(pwfile, password)
const env = { ...process.env, PGHOST: '127.0.0.1', PGPORT: '55439', PGUSER: 'homi_test_admin', PGPASSWORD: password, PGDATABASE: 'postgres' }
function run(name, args, input) {
  const r = spawnSync(join(bin, `${name}.exe`), args, { input, encoding: 'utf8', env, windowsHide: true, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}) })
  if (r.status !== 0) throw Error(`${name} failed: ${r.stderr || r.stdout || r.error}`)
  return r.stdout
}
function sql(database, input) { return run('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-d', database], input) }
function session(database, input) {
  const p = spawn(join(bin, 'psql.exe'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', database], { env, windowsHide: true })
  let out = ''; let err = ''
  p.stdout.on('data', x => { out += x }); p.stderr.on('data', x => { err += x })
  p.stdin.end('\\set VERBOSITY verbose\n' + input)
  return new Promise((resolve, reject) => {
    p.on('error', reject); p.on('close', code => resolve({ code, out, err }))
  })
}
function role(user, statements) {
  return `begin; set local role authenticated; set local request.jwt.claims='{"sub":"${user}","role":"authenticated"}'; ${statements}; commit;`
}
async function concurrency(database) {
  for (const scenario of ['creation', 'redemption', 'transfer', 'remove-first', 'transfer-first']) {
    const [owner, b, c, house, mb] = Array.from({ length: 5 }, () => randomUUID())
    const code = randomBytes(6).toString('hex').toUpperCase()
    sql(database, `begin;
      insert into auth.users(id,email) values('${owner}','owner@example.invalid'),('${b}','b@example.invalid'),('${c}','c@example.invalid');
      insert into public.households(id,name,created_by) values('${house}','Race','${owner}');
      insert into public.household_members(household_id,user_id,role) values('${house}','${owner}','owner');
      ${scenario === 'redemption' ? '' : `insert into public.household_members(id,household_id,user_id) values('${mb}','${house}','${b}');`}
      ${scenario === 'transfer' ? `insert into public.household_members(household_id,user_id) values('${house}','${c}');` : ''}
      insert into public.household_invitations(household_id,invitation_code,created_by,expires_at) values('${house}','${code}','${owner}',now()+interval '1 day'); commit;`)
    let a, second, expected
    if (scenario === 'creation') {
      a = role(owner, `select public.create_household_invitation('${house}'); select pg_sleep(2)`)
      second = role(owner, `select public.create_household_invitation('${house}')`)
    } else if (scenario === 'redemption') {
      a = role(b, `select public.accept_household_invitation('${code}'); select pg_sleep(2)`)
      second = role(c, `select public.accept_household_invitation('${code}')`); expected = 'INVITATION_ALREADY_USED'
    } else if (scenario === 'transfer') {
      a = role(owner, `select public.transfer_ownership('${house}','${b}'); select pg_sleep(2)`)
      second = role(owner, `select public.transfer_ownership('${house}','${c}')`); expected = 'NOT_AUTHORISED'
    } else if (scenario === 'remove-first') {
      a = role(owner, `select public.manage_household_member('${mb}',null,true); select pg_sleep(2)`)
      second = role(owner, `select public.transfer_ownership('${house}','${b}')`); expected = 'TARGET_NOT_A_MEMBER'
    } else {
      a = role(owner, `select public.transfer_ownership('${house}','${b}'); select pg_sleep(2)`)
      second = role(owner, `select public.manage_household_member('${mb}',null,true)`); expected = 'LAST_OWNER'
    }
    const first = session(database, a.replace('begin;', `begin; set local application_name='homi-race-${scenario}';`))
    // Wait until first has completed its mutation and is holding its locks.
    let ready = false
    for (let attempt = 0; attempt < 20; attempt++) {
      const state = sql(database, `select count(*) from pg_stat_activity where application_name='homi-race-${scenario}' and wait_event='PgSleep';`)
      if (/\b1\b/.test(state)) { ready = true; break }
      await new Promise(r => setTimeout(r, 50))
    }
    if (!ready) throw Error(`Concurrency barrier failed: ${scenario}`)
    const [r1, r2] = await Promise.all([first, session(database, second)])
    if (r1.code !== 0 || (expected ? r2.code === 0 || !r2.err.includes(expected) : r2.code !== 0) || r2.err.includes('40P01')) {
      throw Error(`Race failed ${scenario}: ${r1.err} ${r2.err}`)
    }
    sql(database, `do $$ begin
      if (select count(*) from public.household_members where household_id='${house}' and role='owner')<>1 then raise exception 'INVALID_OWNER_COUNT'; end if;
      if not exists(select 1 from public.household_members where household_id='${house}' and user_id='${['transfer', 'transfer-first'].includes(scenario) ? b : owner}' and role='owner') then raise exception 'WRONG_FINAL_OWNER'; end if;
      ${scenario === 'creation' ? `if (select count(distinct invitation_code) from public.household_invitations where household_id='${house}')<>3 then raise exception 'MISSING_GENERATED_CODES'; end if;` : ''}
      ${scenario === 'redemption' ? `if (select count(*) from public.household_members where household_id='${house}')<>2 or not exists(select 1 from public.household_invitations where invitation_code='${code}' and used_at is not null) then raise exception 'DUPLICATE_REDEMPTION'; end if;` : ''}
    end $$;`)
    console.log(`PASS concurrency ${scenario}: first committed; second ${expected || 'committed'}; integrity intact`)
  }
}

function scalar(database, input) {
  return run('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', database], input).trim()
}
function seedChoresHousehold(database) {
  const owner = randomUUID(), member = randomUUID(), household = randomUUID(), membership = randomUUID()
  sql(database,
    "begin; " +
    "insert into auth.users(id,email) values ('" + owner + "','chores-owner@example.invalid'),('" + member + "','chores-member@example.invalid'); " +
    "insert into public.households(id,name,created_by) values ('" + household + "','Chores race','" + owner + "'); " +
    "insert into public.household_members(id,household_id,user_id,role) values " +
    "(gen_random_uuid(),'" + household + "','" + owner + "','owner'), " +
    "('" + membership + "','" + household + "','" + member + "','member'); commit;")
  const target = scalar(database, "select user_id from public.household_members where id='" + membership + "'")
  if (target !== member) throw Error('Chores race fixture targets the wrong membership')
  return { owner, member, household, membership }
}
function createRaceChore(database, fixture, title, startDate, recurrence = 'daily', assignee = null) {
  const assigneeSql = assignee ? "'" + assignee + "'::uuid" : "null"
  const statement = "select public.create_chore('" + fixture.household + "'::uuid, '" + title +
    "', null, 10, date '" + startDate + "', '" + recurrence + "', " + assigneeSql + ")"
  return scalar(database, role(fixture.owner, statement))
}
async function waitForSleep(database, appName) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const count = scalar(database,
      "select count(*) from pg_stat_activity where application_name='" + appName + "' and wait_event='PgSleep'")
    if (count === '1') return
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  throw Error("Chores concurrency barrier failed: " + appName)
}
async function choresRace(database, label, firstUser, firstStatement, secondUser, secondStatement, expectedSecondMessage = null) {
  const appName = "homi-chores-" + label
  const firstInput = role(firstUser,
    "set local application_name='" + appName + "'; " + firstStatement + "; select pg_sleep(1)")
  const first = session(database, firstInput)
  await waitForSleep(database, appName)
  const second = await session(database, role(secondUser, secondStatement))
  const firstResult = await first
  if (firstResult.code !== 0) throw Error("Chores race " + label + ": first session failed: " + firstResult.err)
  if (expectedSecondMessage) {
    if (second.code === 0 || !second.err.includes(expectedSecondMessage)) {
      throw Error("Chores race " + label + ": expected second-session " + expectedSecondMessage +
        "; got " + second.code + ": " + second.err)
    }
  } else if (second.code !== 0) {
    throw Error("Chores race " + label + ": second session failed: " + second.err)
  }
  if (second.err.includes('40P01') || firstResult.err.includes('40P01')) {
    throw Error("Chores race " + label + ": deadlock detected")
  }
}
async function choresConcurrency(database) {
  // Assignment vs member departure. Assignment-first is released by the
  // departure trigger; departure-first rejects the assignment.
  {
    const f = seedChoresHousehold(database)
    const chore = createRaceChore(database, f, 'Assignment before departure', '2099-01-01')
    await choresRace(database, 'assignment-before-departure', f.owner,
      "select public.assign_chore_occurrence('" + chore + "'::uuid, date '2099-01-01', '" + f.member + "'::uuid, null)",
      f.owner, "select public.manage_household_member('" + f.membership + "'::uuid, null, true)")
    const ok = scalar(database,
      "select (not exists(select 1 from public.household_members where household_id='" + f.household +
      "' and user_id='" + f.member + "') and exists(select 1 from public.chore_assignments where chore_id='" +
      chore + "' and assignee_id is null))")
    if (ok !== 't') throw Error('Chores race assignment-before-departure: open work was not released')
    console.log('PASS Chores concurrency assignment-before-departure')
  }
  {
    const f = seedChoresHousehold(database)
    const chore = createRaceChore(database, f, 'Departure before assignment', '2099-01-01')
    await choresRace(database, 'departure-before-assignment', f.owner,
      "select public.manage_household_member('" + f.membership + "'::uuid, null, true)",
      f.owner, "select public.assign_chore_occurrence('" + chore + "'::uuid, date '2099-01-01', '" + f.member + "'::uuid, null)",
      'ASSIGNEE_NOT_A_MEMBER')
    const ok = scalar(database,
      "select not exists(select 1 from public.household_members where household_id='" + f.household +
      "' and user_id='" + f.member + "') and not exists(select 1 from public.chore_assignments where chore_id='" +
      chore + "' and assignee_id='" + f.member + "')")
    if (ok !== 't') throw Error('Chores race departure-before-assignment: departed member was assigned')
    console.log('PASS Chores concurrency departure-before-assignment')
  }

  // Assignment vs availability approval. Existing commitments remain assigned
  // if they commit first; approval-first prevents a new excluded assignment.
  {
    const f = seedChoresHousehold(database)
    const chore = createRaceChore(database, f, 'Assignment before approval', '2099-02-01')
    const request = scalar(database, role(f.member,
      "select public.submit_availability('" + f.household + "'::uuid, date '2099-02-01', date '2099-02-05', 'away', null)"))
    await choresRace(database, 'assignment-before-approval', f.owner,
      "select public.assign_chore_occurrence('" + chore + "'::uuid, date '2099-02-02', '" + f.member + "'::uuid, null)",
      f.owner, "select public.decide_availability('" + request + "'::uuid, true)")
    const ok = scalar(database,
      "select (select status='approved' from public.chore_availability where id='" + request +
      "') and (select assignee_id='" + f.member + "' from public.chore_assignments where chore_id='" + chore + "')")
    if (ok !== 't') throw Error('Chores race assignment-before-approval: expected existing assignment to remain')
    console.log('PASS Chores concurrency assignment-before-approval')
  }
  {
    const f = seedChoresHousehold(database)
    const chore = createRaceChore(database, f, 'Approval before assignment', '2099-02-01')
    const request = scalar(database, role(f.member,
      "select public.submit_availability('" + f.household + "'::uuid, date '2099-02-01', date '2099-02-05', 'away', null)"))
    await choresRace(database, 'approval-before-assignment', f.owner,
      "select public.decide_availability('" + request + "'::uuid, true)",
      f.owner, "select public.assign_chore_occurrence('" + chore + "'::uuid, date '2099-02-02', '" + f.member + "'::uuid, null)",
      'ASSIGNEE_UNAVAILABLE')
    const ok = scalar(database,
      "select (select status='approved' from public.chore_availability where id='" + request +
      "') and not exists(select 1 from public.chore_assignments where chore_id='" + chore + "' and due_date='2099-02-02')")
    if (ok !== 't') throw Error('Chores race approval-before-assignment: excluded member received an assignment')
    console.log('PASS Chores concurrency approval-before-assignment')
  }

  // Completion vs archive. Completion-first preserves history; archive-first
  // retires the occurrence and prevents completion.
  {
    const f = seedChoresHousehold(database)
    const chore = createRaceChore(database, f, 'Completion before archive', '2099-03-01', 'one-time', f.member)
    const assignment = scalar(database, "select id from public.chore_assignments where chore_id='" + chore + "'")
    await choresRace(database, 'completion-before-archive', f.member,
      "select public.complete_chore_assignment('" + assignment + "'::uuid)",
      f.owner, "select public.archive_chore('" + chore + "'::uuid)")
    const ok = scalar(database,
      "select (select archived_at is not null from public.chores where id='" + chore +
      "') and (select completed_date is not null and retired_date is null from public.chore_assignments where id='" + assignment + "')")
    if (ok !== 't') throw Error('Chores race completion-before-archive: completed history was not preserved')
    console.log('PASS Chores concurrency completion-before-archive')
  }
  {
    const f = seedChoresHousehold(database)
    const chore = createRaceChore(database, f, 'Archive before completion', '2099-03-01', 'one-time', f.member)
    const assignment = scalar(database, "select id from public.chore_assignments where chore_id='" + chore + "'")
    await choresRace(database, 'archive-before-completion', f.owner,
      "select public.archive_chore('" + chore + "'::uuid)",
      f.member, "select public.complete_chore_assignment('" + assignment + "'::uuid)",
      'CHORE_ARCHIVED')
    const ok = scalar(database,
      "select (select archived_at is not null from public.chores where id='" + chore +
      "') and (select completed_date is null and retired_date is not null from public.chore_assignments where id='" + assignment + "')")
    if (ok !== 't') throw Error('Chores race archive-before-completion: retired occurrence was completed')
    console.log('PASS Chores concurrency archive-before-completion')
  }
}

run('initdb', ['-D', data, '-U', 'homi_test_admin', '-A', 'scram-sha-256', '--pwfile', pwfile, '--encoding=UTF8', '--no-locale'])
const config = join(data, 'postgresql.auto.conf')
writeFileSync(config, "listen_addresses='127.0.0.1'\nport=55439\n")
let started = false
const schemas = []
try {
  run('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-w', 'start'])
  started = true
  console.log(sql('postgres', 'select version();'))
  const bootstrap = readFileSync('supabase/tests/local_bootstrap.sql', 'utf8')
  for (const database of ['homi_individual', 'homi_bundle']) {
    sql('postgres', `create database ${database};`)
    sql(database, database === 'homi_bundle' ? bootstrap.replace(/^create role .*;\r?\n/gm, '') : bootstrap)
    if (database === 'homi_individual') {
      const { readdirSync } = await import('node:fs')
      for (const file of readdirSync('supabase/migrations').filter(x => x.endsWith('.sql')).sort()) {
        if (file === '00005_security_corrections.sql') {
          const original = readFileSync(`supabase/migrations/${file}`, 'utf8').replace('caller_role public.household_members.role%TYPE;', 'caller_role public.household_members.role;')
          let failed = false
          try { sql(database, `BEGIN;\n${original}\nROLLBACK;`) }
          catch (e) {
            if (!/type|cross-database|does not exist/i.test(e.message)) throw e
            failed = true; console.log(`CONFIRMED original 00005 compilation defect: ${e.message}`)
          }
          if (!failed) throw Error('Original declaration unexpectedly compiled; investigate')
        }
        sql(database, `BEGIN;\n${readFileSync(`supabase/migrations/${file}`, 'utf8')}\nCOMMIT;`)
        console.log(`PASS migration ${file}`)
      }
    } else sql(database, readFileSync('supabase/deploy_fresh_database.sql', 'utf8'))
    sql(database, readFileSync('supabase/verify.sql', 'utf8'))
    sql(database, readFileSync('supabase/behavioral_tests.sql', 'utf8'))
    sql(database, readFileSync('supabase/tests/chores_behavioral_tests.sql', 'utf8'))
    console.log(`PASS ${database} migrations, catalogue script and Core/Chores behavioural scripts`)
    await concurrency(database)
    await choresConcurrency(database)
    schemas.push(run('pg_dump', ['--schema-only', '--no-owner', '-d', database]).replace(/^\\(?:un)?restrict.*$/gm, '').replace(/\r\n/g, '\n'))
  }
  if (schemas[0] !== schemas[1]) throw Error('Individual and bundle database schemas differ')
  console.log('PASS schema dump equality: individual migrations and bundle')
} finally {
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
  console.log('Local validation cluster stopped')
}
