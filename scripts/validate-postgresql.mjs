// Isolated cluster only. No remote connection or project credentials used.
import { spawnSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { join, resolve, delimiter } from 'node:path'
import { tmpdir } from 'node:os'

// PostgreSQL executables: HOMI_PG_BIN (a bin directory) wins; otherwise the
// first PATH directory that contains postgres, initdb, pg_ctl, psql and
// pg_dump. Works on Windows (*.exe) and macOS/Linux.
const exe = (name) => process.platform === 'win32' ? `${name}.exe` : name
const required = ['postgres', 'initdb', 'pg_ctl', 'psql', 'pg_dump']
const hasAll = (dir) => !!dir && required.every((name) => existsSync(join(dir, exe(name))))
const bin = process.env.HOMI_PG_BIN
  ? (hasAll(process.env.HOMI_PG_BIN) ? process.env.HOMI_PG_BIN : null)
  : (process.env.PATH ?? '').split(delimiter).find(hasAll) ?? null
if (!bin) {
  throw Error('PostgreSQL not found: set HOMI_PG_BIN to a PostgreSQL bin directory, or put its executables on PATH')
}
// Disposable cluster under the OS temporary directory (HOMI_PG_TMP overrides).
const root = resolve(process.env.HOMI_PG_TMP ?? join(tmpdir(), 'homi-postgresql-validation'), `run-${Date.now()}`)
mkdirSync(root, { recursive: true })
const data = join(root, 'data')
const password = randomBytes(32).toString('hex')
const pwfile = join(root, 'password')
writeFileSync(pwfile, password)
const env = { ...process.env, PGHOST: '127.0.0.1', PGPORT: '55439', PGUSER: 'homi_test_admin', PGPASSWORD: password, PGDATABASE: 'postgres' }
function run(name, args, input) {
  const r = spawnSync(join(bin, exe(name)), args, { input, encoding: 'utf8', env, windowsHide: true, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}) })
  if (r.status !== 0) throw Error(`${name} failed: ${r.stderr || r.stdout || r.error}`)
  return r.stdout
}
function sql(database, input) { return run('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-d', database], input) }
function session(database, input) {
  const p = spawn(join(bin, exe('psql')), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', database], { env, windowsHide: true })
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

// ---------------------------------------------------------------------------
// Chore Exchange (00024) multi-session cases R01-R17
// (docs/CHORES_EXCHANGE_00024_IMPLEMENTATION_PLAN.md section 7.2).
// ---------------------------------------------------------------------------
function tx(user, app, statements, sleepSeconds = 0) {
  const sleep = sleepSeconds ? `; select pg_sleep(${sleepSeconds})` : ''
  const auth = user
    ? `set local role authenticated; set local request.jwt.claims='{"sub":"${user}","role":"authenticated"}'; `
    : ''
  return `begin; ${auth}set local application_name='${app}'; ${statements}${sleep}; commit;`
}
function seedExchangeFixture(database) {
  const f = {}
  for (const k of ['O', 'M1', 'M2', 'M3', 'X', 'Y', 'H', 'H2']) f[k] = randomUUID()
  sql(database,
    `begin;
     insert into auth.users(id,email) select u, 'x-' || u || '@example.invalid'
       from unnest(array['${f.O}','${f.M1}','${f.M2}','${f.M3}','${f.X}','${f.Y}']::uuid[]) as u;
     insert into public.households(id,name,created_by) values ('${f.H}','Exchange race','${f.O}'), ('${f.H2}','Exchange race 2','${f.X}');
     insert into public.household_members(household_id,user_id,role) values
       ('${f.H}','${f.O}','owner'), ('${f.H}','${f.M1}','member'), ('${f.H}','${f.M2}','member'), ('${f.H}','${f.M3}','member'),
       ('${f.H2}','${f.X}','owner'), ('${f.H2}','${f.Y}','member');
     commit;`)
  return f
}
function mkOcc(database, f, assignee, date, { points = 10, household = 'H', actor = 'O', recurrence = 'one-time' } = {}) {
  const chore = scalar(database, role(f[actor],
    `select public.create_chore('${f[household]}'::uuid, 'Exchange race', null, ${points}, date '${date}', '${recurrence}', ${assignee ? `'${f[assignee]}'::uuid` : 'null'})`))
  const id = assignee ? scalar(database, `select id from public.chore_assignments where chore_id='${chore}'`) : null
  return { chore, id }
}
function reqEx(database, f, user, offered, target, wanted = null) {
  return scalar(database, role(f[user],
    `select public.request_chore_exchange('${offered}'::uuid, '${f[target]}'::uuid, ${wanted ? `'${wanted}'::uuid` : 'null'})`))
}
function exCheck(database, label, condition) {
  if (scalar(database, `select (${condition})::text`) !== 'true') throw Error(`Exchange ${label}: check failed: ${condition}`)
}
function assertOutcome(label, result, expected) {
  if (result.err.includes('40P01')) throw Error(`Exchange ${label}: deadlock detected`)
  if (expected === null) {
    if (result.code !== 0) throw Error(`Exchange ${label}: expected success, got ${result.err}`)
  } else if (result.code === 0 || !result.err.includes(expected)) {
    throw Error(`Exchange ${label}: expected ${expected}, got ${result.code}: ${result.err}`)
  }
}
// First session runs and holds its locks (pg_sleep); the second starts after
// it. Returns the second session's result; first must commit.
async function exRace(database, label, first, second, expectedSecond = null) {
  const app = 'homi-x-' + label
  const firstP = session(database, tx(first.user, app, first.sql, 1))
  await waitForSleep(database, app)
  const secondResult = await session(database, tx(second.user, app + '-2', second.sql))
  const firstResult = await firstP
  assertOutcome(label + ' (first)', firstResult, null)
  assertOutcome(label + ' (second)', secondResult, expectedSecond)
  return secondResult
}
// As exRace, but asserts that the second session is BLOCKED by the first
// (pg_blocking_pids + an ungranted pg_locks entry) before the first releases.
async function exBlocked(database, label, first, second, expectedSecond = null) {
  const app = 'homi-xb-' + label
  const firstP = session(database, tx(first.user, app, first.sql, 2))
  await waitForSleep(database, app)
  const secondP = session(database, tx(second.user, app + '-2', second.sql))
  let blocked = false
  for (let attempt = 0; attempt < 30 && !blocked; attempt++) {
    blocked = scalar(database,
      `select exists (select 1 from pg_stat_activity a join pg_stat_activity b on b.application_name = '${app}-2'
        where a.application_name = '${app}' and a.pid = any (pg_blocking_pids(b.pid))
          and exists (select 1 from pg_locks l where l.pid = b.pid and not l.granted))`) === 't'
    if (!blocked) await new Promise(r => setTimeout(r, 50))
  }
  const [firstResult, secondResult] = await Promise.all([firstP, secondP])
  if (!blocked) throw Error(`Exchange ${label}: second session was not blocked by the first`)
  assertOutcome(label + ' (first)', firstResult, null)
  assertOutcome(label + ' (second)', secondResult, expectedSecond)
  return secondResult
}
const acceptSql = (e) => `select public.accept_chore_exchange('${e}'::uuid)`
const membership = (f, user) => `(select id from public.household_members where household_id='${f.H}' and user_id='${f[user]}')`

async function choresExchangeConcurrency(database) {
  // R01: two requests for the same occurrence.
  {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-01-01').id
    await exRace(database, 'r01',
      { user: f.M1, sql: `select public.request_chore_exchange('${a}'::uuid, '${f.M2}'::uuid)` },
      { user: f.M1, sql: `select public.request_chore_exchange('${a}'::uuid, '${f.M3}'::uuid)` }, 'EXCHANGE_CONFLICT')
    exCheck(database, 'r01', `(select count(*) from public.chore_exchanges where offered_assignment_id='${a}') = 1`)
    console.log('PASS Exchange R01 two requests for one occurrence: one inserted, second EXCHANGE_CONFLICT')
  }
  // R02: cross-side duplicate under concurrency, both orders.
  for (const order of ['offer-first', 'want-first']) {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-01-02').id
    const w = mkOcc(database, f, 'M2', '2099-01-03').id
    const offer = { user: f.M1, sql: `select public.request_chore_exchange('${a}'::uuid, '${f.M3}'::uuid)` }
    const want = { user: f.M2, sql: `select public.request_chore_exchange('${w}'::uuid, '${f.M1}'::uuid, '${a}'::uuid)` }
    await exRace(database, 'r02-' + order, order === 'offer-first' ? offer : want, order === 'offer-first' ? want : offer, 'EXCHANGE_CONFLICT')
    exCheck(database, 'r02', `(select count(*) from public.chore_exchanges where '${a}' in (offered_assignment_id, wanted_assignment_id)) = 1`)
    console.log(`PASS Exchange R02 cross-side duplicate (${order}): exactly one succeeded`)
  }
  // R03: accept vs cancel, both orders.
  for (const order of ['accept-first', 'cancel-first']) {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-01-04').id
    const e = reqEx(database, f, 'M1', a, 'M2')
    const accept = { user: f.M2, sql: acceptSql(e) }
    const cancel = { user: f.M1, sql: `select public.cancel_chore_exchange('${e}'::uuid)` }
    await exRace(database, 'r03-' + order, order === 'accept-first' ? accept : cancel, order === 'accept-first' ? cancel : accept, 'EXCHANGE_NOT_PENDING')
    exCheck(database, 'r03', order === 'accept-first'
      ? `(select status from public.chore_exchanges where id='${e}') = 'accepted' and (select assignee_id from public.chore_assignments where id='${a}') = '${f.M2}'`
      : `(select status from public.chore_exchanges where id='${e}') = 'cancelled' and (select assignee_id from public.chore_assignments where id='${a}') = '${f.M1}'`)
    console.log(`PASS Exchange R03 accept vs cancel (${order})`)
  }
  // R04: accept vs admin reassignment, both orders.
  for (const order of ['reassign-first', 'accept-first']) {
    const f = seedExchangeFixture(database)
    const { chore, id: a } = mkOcc(database, f, 'M1', '2099-01-05')
    const e = reqEx(database, f, 'M1', a, 'M2')
    const reassign = { user: f.O, sql: `select public.assign_chore_occurrence('${chore}'::uuid, date '2099-01-05', '${f.M3}'::uuid, '${f.M1}'::uuid, 'manual')` }
    const accept = { user: f.M2, sql: acceptSql(e) }
    if (order === 'reassign-first') {
      const r = await exRace(database, 'r04-' + order, reassign, accept)
      if (!r.out.includes('expired')) throw Error('Exchange r04: accept did not return expired')
      exCheck(database, 'r04', `(select status from public.chore_exchanges where id='${e}') = 'expired' and (select assignee_id from public.chore_assignments where id='${a}') = '${f.M3}'`)
    } else {
      await exRace(database, 'r04-' + order, accept, reassign, 'STALE_ASSIGNMENT')
      exCheck(database, 'r04', `(select assignee_id from public.chore_assignments where id='${a}') = '${f.M2}'`)
    }
    console.log(`PASS Exchange R04 accept vs reassignment (${order})`)
  }
  // R05: accept vs completion, both orders.
  for (const order of ['complete-first', 'accept-first']) {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-01-06').id
    const e = reqEx(database, f, 'M1', a, 'M2')
    const complete = { user: f.M1, sql: `select public.complete_chore_assignment('${a}'::uuid)` }
    const accept = { user: f.M2, sql: acceptSql(e) }
    if (order === 'complete-first') {
      const r = await exRace(database, 'r05-' + order, complete, accept)
      if (!r.out.includes('expired')) throw Error('Exchange r05: accept did not return expired')
      exCheck(database, 'r05', `(select credited_member_id from public.chore_assignments where id='${a}') = '${f.M1}'`)
    } else {
      await exRace(database, 'r05-' + order, accept, complete, 'NOT_AUTHORISED')
      exCheck(database, 'r05', `(select assignee_id = '${f.M2}' and completed_date is null from public.chore_assignments where id='${a}')`)
    }
    console.log(`PASS Exchange R05 accept vs completion (${order})`)
  }
  // R06: accept vs archive, both orders.
  for (const order of ['archive-first', 'accept-first']) {
    const f = seedExchangeFixture(database)
    const { chore, id: a } = mkOcc(database, f, 'M1', '2099-01-07')
    const e = reqEx(database, f, 'M1', a, 'M2')
    const archive = { user: f.O, sql: `select public.archive_chore('${chore}'::uuid)` }
    const accept = { user: f.M2, sql: acceptSql(e) }
    if (order === 'archive-first') {
      const r = await exRace(database, 'r06-' + order, archive, accept)
      if (!r.out.includes('expired')) throw Error('Exchange r06: accept did not return expired')
      exCheck(database, 'r06', `(select assignee_id = '${f.M1}' and retired_date is not null from public.chore_assignments where id='${a}')`)
    } else {
      await exRace(database, 'r06-' + order, accept, archive)
      exCheck(database, 'r06', `(select assignee_id = '${f.M2}' and retired_date is not null from public.chore_assignments where id='${a}')`)
    }
    console.log(`PASS Exchange R06 accept vs archive (${order})`)
  }
  // R07: accept vs membership removal (supported Core RPC), both orders.
  for (const order of ['remove-target-first', 'remove-requester-first', 'accept-first']) {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-01-08').id
    const e = reqEx(database, f, 'M1', a, 'M2')
    const accept = { user: f.M2, sql: acceptSql(e) }
    const removeTarget = { user: f.O, sql: `select public.manage_household_member(${membership(f, 'M2')}, null, true)` }
    const removeRequester = { user: f.O, sql: `select public.manage_household_member(${membership(f, 'M1')}, null, true)` }
    if (order === 'remove-target-first') {
      await exRace(database, 'r07-' + order, removeTarget, accept, 'NOT_AUTHORISED')
      exCheck(database, 'r07', `(select status from public.chore_exchanges where id='${e}') = 'expired' and (select assignee_id from public.chore_assignments where id='${a}') = '${f.M1}'`)
    } else if (order === 'remove-requester-first') {
      await exRace(database, 'r07-' + order, removeRequester, accept, 'EXCHANGE_NOT_PENDING')
      exCheck(database, 'r07', `(select status from public.chore_exchanges where id='${e}') = 'expired' and (select assignee_id from public.chore_assignments where id='${a}') is null`)
    } else {
      await exRace(database, 'r07-' + order, accept, removeTarget)
      exCheck(database, 'r07', `(select status from public.chore_exchanges where id='${e}') = 'accepted' and (select assignee_id from public.chore_assignments where id='${a}') is null`)
    }
    console.log(`PASS Exchange R07 accept vs membership removal (${order})`)
  }
  // R08: accept vs approval of the target's Away period, both orders.
  for (const order of ['approve-first', 'accept-first']) {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-01-09').id
    const e = reqEx(database, f, 'M1', a, 'M2')
    const period = scalar(database, role(f.M2, `select public.submit_availability('${f.H}'::uuid, date '2099-01-09', date '2099-01-09', 'away', null)`))
    const approve = { user: f.O, sql: `select public.decide_availability('${period}'::uuid, true)` }
    const accept = { user: f.M2, sql: acceptSql(e) }
    if (order === 'approve-first') {
      await exRace(database, 'r08-' + order, approve, accept, 'ASSIGNEE_UNAVAILABLE')
      exCheck(database, 'r08', `(select status from public.chore_exchanges where id='${e}') = 'pending' and (select assignee_id from public.chore_assignments where id='${a}') = '${f.M1}'`)
    } else {
      await exRace(database, 'r08-' + order, accept, approve)
      exCheck(database, 'r08', `(select status from public.chore_exchanges where id='${e}') = 'accepted' and (select assignee_id from public.chore_assignments where id='${a}') = '${f.M2}'`)
    }
    console.log(`PASS Exchange R08 accept vs availability approval (${order})`)
  }
  // R09/R10: cross-household requests never wait on another household's rows.
  {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-01-10').id
    const a2 = mkOcc(database, f, 'M2', '2099-01-10').id
    const x = mkOcc(database, f, 'X', '2099-01-10', { household: 'H2', actor: 'X' }).id
    const x2 = mkOcc(database, f, 'Y', '2099-01-10', { household: 'H2', actor: 'X' }).id
    const hold = (house, row) => ({ user: null, sql: `select 1 from public.households where id='${house}' for update; select 1 from public.chore_assignments where id='${row}' for update` })
    await exRace(database, 'r09', hold(f.H2, x),
      { user: f.M1, sql: `set local lock_timeout='200ms'; select public.request_chore_exchange('${a}'::uuid, '${f.M2}'::uuid, '${x}'::uuid)` },
      'ASSIGNMENT_NOT_FOUND')
    console.log('PASS Exchange R09 H1 request naming a locked H2 occurrence: ASSIGNMENT_NOT_FOUND without lock wait')
    await exRace(database, 'r10', hold(f.H, a),
      { user: f.X, sql: `set local lock_timeout='200ms'; select public.request_chore_exchange('${x}'::uuid, '${f.Y}'::uuid, '${a}'::uuid)` },
      'ASSIGNMENT_NOT_FOUND')
    const both = await Promise.all([
      session(database, tx(f.M1, 'homi-x-r10-h1', `set local lock_timeout='2s'; select public.request_chore_exchange('${a2}'::uuid, '${f.M3}'::uuid, '${x2}'::uuid); select pg_sleep(0.2)`)),
      session(database, tx(f.Y, 'homi-x-r10-h2', `set local lock_timeout='2s'; select public.request_chore_exchange('${x2}'::uuid, '${f.X}'::uuid, '${a2}'::uuid); select pg_sleep(0.2)`)),
    ])
    for (const r of both) {
      assertOutcome('r10 simultaneous', r, 'ASSIGNMENT_NOT_FOUND')
      if (r.err.includes('55P03')) throw Error('Exchange r10: lock wait timed out')
    }
    exCheck(database, 'r10', `not exists (select 1 from public.chore_exchanges where household_id in ('${f.H}','${f.H2}'))`)
    console.log('PASS Exchange R10 mirrored and simultaneous cross-household requests: refused, no lock wait, no deadlock')
  }
  // R11: updated_at advances on every decision; identity and captured facts never change.
  {
    const f = seedExchangeFixture(database)
    const decide = {
      accept: (e) => ({ user: f.M2, sql: acceptSql(e) }),
      reject: (e) => ({ user: f.M2, sql: `select public.reject_chore_exchange('${e}'::uuid)` }),
      cancel: (e) => ({ user: f.M1, sql: `select public.cancel_chore_exchange('${e}'::uuid)` }),
    }
    const cases = []
    for (const [i, kind] of ['accept', 'reject', 'cancel', 'stale', 'departure'].entries()) {
      const a = mkOcc(database, f, kind === 'departure' ? 'M3' : 'M1', `2099-01-1${i + 1}`).id
      const e = reqEx(database, f, kind === 'departure' ? 'M3' : 'M1', a, 'M2')
      const snapshot = scalar(database, `select row(created_at, requested_date, requester_id, target_member_id, offered_assignment_id, offered_due_date, offered_workload_points)::text from public.chore_exchanges where id='${e}'`)
      cases.push({ kind, a, e, snapshot })
    }
    for (const c of cases) {
      if (c.kind === 'stale') {
        sql(database, role(f.M1, `select public.complete_chore_assignment('${c.a}'::uuid)`))
        if (scalar(database, role(f.M2, acceptSql(c.e))) !== 'expired') throw Error('Exchange r11: stale accept did not expire')
      } else if (c.kind === 'departure') {
        sql(database, role(f.O, `select public.manage_household_member(${membership(f, 'M3')}, null, true)`))
      } else sql(database, tx(decide[c.kind](c.e).user, 'homi-x-r11', decide[c.kind](c.e).sql))
      exCheck(database, 'r11 ' + c.kind,
        `(select updated_at > created_at and status <> 'pending' and decided_at is not null
            and row(created_at, requested_date, requester_id, target_member_id, offered_assignment_id, offered_due_date, offered_workload_points)::text = '${c.snapshot}'
          from public.chore_exchanges where id='${c.e}')`)
    }
    console.log('PASS Exchange R11 updated_at advances on accept, reject, cancel, stale expiry and departure expiry; facts unchanged')
  }
  // R12: every 00021-00023 write path holds the household lock first; an
  // exchange RPC waits on it, then succeeds after release.
  {
    const paths = {
      create_chore: (f) => ({ user: f.O, sql: `select public.create_chore('${f.H}'::uuid, 'Lock path', null, 5, date '2099-02-01', 'one-time', null)` }),
      update_chore: (f) => {
        const { chore } = mkOcc(database, f, 'M3', '2099-02-02')
        const at = scalar(database, `select updated_at from public.chores where id='${chore}'`)
        return { user: f.O, sql: `select public.update_chore('${chore}'::uuid, 'Lock path', null, 6, date '2099-02-02', 'one-time', '${f.M3}'::uuid, '${at}'::timestamptz)` }
      },
      assign_chore_occurrence: (f) => {
        const { chore } = mkOcc(database, f, null, '2099-02-03', { recurrence: 'daily' })
        return { user: f.O, sql: `select public.assign_chore_occurrence('${chore}'::uuid, date '2099-02-04', '${f.M3}'::uuid, null, 'manual')` }
      },
      complete_chore_assignment: (f) => ({ user: f.M3, sql: `select public.complete_chore_assignment('${mkOcc(database, f, 'M3', '2099-02-05').id}'::uuid)` }),
      submit_availability: (f) => ({ user: f.M3, sql: `select public.submit_availability('${f.H}'::uuid, date '2099-03-01', date '2099-03-02', 'exam', null)` }),
      decide_availability: (f) => {
        const p = scalar(database, role(f.M3, `select public.submit_availability('${f.H}'::uuid, date '2099-03-03', date '2099-03-03', 'away', null)`))
        return { user: f.O, sql: `select public.decide_availability('${p}'::uuid, true)` }
      },
      withdraw_availability: (f) => {
        const p = scalar(database, role(f.M3, `select public.submit_availability('${f.H}'::uuid, date '2099-03-04', date '2099-03-04', 'away', null)`))
        return { user: f.M3, sql: `select public.withdraw_availability('${p}'::uuid)` }
      },
      revoke_availability: (f) => {
        const p = scalar(database, role(f.M3, `select public.submit_availability('${f.H}'::uuid, date '2099-03-05', date '2099-03-05', 'away', null)`))
        sql(database, role(f.O, `select public.decide_availability('${p}'::uuid, true)`))
        return { user: f.O, sql: `select public.revoke_availability('${p}'::uuid)` }
      },
      archive_chore: (f) => ({ user: f.O, sql: `select public.archive_chore('${mkOcc(database, f, 'M3', '2099-02-06').chore}'::uuid)` }),
    }
    for (const [name, build] of Object.entries(paths)) {
      const f = seedExchangeFixture(database)
      const a = mkOcc(database, f, 'M1', '2099-04-01').id
      await exBlocked(database, 'r12-' + name, build(f),
        { user: f.M1, sql: `select public.request_chore_exchange('${a}'::uuid, '${f.M2}'::uuid)` })
      exCheck(database, 'r12 ' + name, `(select count(*) from public.chore_exchanges where offered_assignment_id='${a}' and status='pending') = 1`)
    }
    console.log('PASS Exchange R12 all nine 00021-00023 write paths block an exchange RPC on the household lock')
  }
  // R13: every exchange RPC holds the household lock; another Chores write waits.
  {
    const rpcs = {
      request: (f, s) => ({ user: f.M1, sql: `select public.request_chore_exchange('${s.a2}'::uuid, '${f.M2}'::uuid)` }),
      accept: (f, s) => ({ user: f.M2, sql: acceptSql(s.e) }),
      reject: (f, s) => ({ user: f.M2, sql: `select public.reject_chore_exchange('${s.e}'::uuid)` }),
      cancel: (f, s) => ({ user: f.M1, sql: `select public.cancel_chore_exchange('${s.e}'::uuid)` }),
    }
    for (const [name, build] of Object.entries(rpcs)) {
      const f = seedExchangeFixture(database)
      const a = mkOcc(database, f, 'M1', '2099-04-02').id
      const a2 = mkOcc(database, f, 'M1', '2099-04-03').id
      const e = reqEx(database, f, 'M1', a, 'M2')
      await exBlocked(database, 'r13-' + name, build(f, { a2, e }),
        { user: f.O, sql: `select public.create_chore('${f.H}'::uuid, 'Waits', null, 1, date '2099-04-04', 'one-time', null)` })
    }
    console.log('PASS Exchange R13 request/accept/reject/cancel each block other Chores writes on the household lock')
  }
  // R14: supported Core removal holds the lock; the exchange RPC waits and
  // then finds the offer already expired by the departure trigger.
  {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-04-05').id
    const e = reqEx(database, f, 'M1', a, 'M2')
    await exBlocked(database, 'r14',
      { user: f.O, sql: `select public.manage_household_member(${membership(f, 'M2')}, null, true)` },
      { user: f.M1, sql: `select public.cancel_chore_exchange('${e}'::uuid)` }, 'EXCHANGE_NOT_PENDING')
    exCheck(database, 'r14', `(select status from public.chore_exchanges where id='${e}') = 'expired'`)
    console.log('PASS Exchange R14 removal via manage_household_member blocks the exchange RPC; offer expired on release')
  }
  // R15: the read-only contribution aggregate takes no household lock.
  {
    const f = seedExchangeFixture(database)
    mkOcc(database, f, 'M1', '2099-04-06')
    const r = await exRace(database, 'r15',
      { user: null, sql: `select 1 from public.households where id='${f.H}' for update` },
      { user: f.M1, sql: `set local lock_timeout='200ms'; select count(*) from public.get_chore_contribution_totals('${f.H}'::uuid)` })
    if (r.err.includes('55P03')) throw Error('Exchange r15: read path waited on the household lock')
    console.log('PASS Exchange R15 get_chore_contribution_totals completes while the household lock is held')
  }
  // R16: committed state after a genuine failure in the second assignment
  // update (test-only fault trigger, committed in this disposable database).
  {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-04-07').id
    const w = mkOcc(database, f, 'M2', '2099-04-08').id
    const e = reqEx(database, f, 'M1', a, 'M2', w)
    try {
      sql(database, `begin;
        create schema homi_test;
        create function homi_test.fail_second_update() returns trigger language plpgsql set search_path = '' as $f$
        begin
          if new.id = '${w}'::uuid and new.assignee_id is distinct from old.assignee_id then
            if (select assignee_id from public.chore_assignments where id = '${a}'::uuid) = '${f.M2}'::uuid then
              raise exception 'TEST_FAULT_SECOND_UPDATE' using errcode = 'P0001';
            end if;
            raise exception 'TEST_FAULT_WRONG_ORDER' using errcode = 'P0001';
          end if;
          return new;
        end $f$;
        create trigger zz_test_fail_second_update before update on public.chore_assignments
          for each row execute function homi_test.fail_second_update();
        commit;`)
      const failed = await session(database, tx(f.M2, 'homi-x-r16', acceptSql(e)))
      assertOutcome('r16 injected failure', failed, 'TEST_FAULT_SECOND_UPDATE')
      exCheck(database, 'r16 rollback', `(select assignee_id from public.chore_assignments where id='${a}') = '${f.M1}'
        and (select assignee_id from public.chore_assignments where id='${w}') = '${f.M2}'
        and (select status = 'pending' and decided_at is null and updated_at = created_at from public.chore_exchanges where id='${e}')`)
    } finally {
      sql(database, 'drop schema if exists homi_test cascade;')
    }
    if (scalar(database, role(f.M2, acceptSql(e))) !== 'accepted') throw Error('Exchange r16: swap did not succeed after removing the fault')
    exCheck(database, 'r16 swap', `(select assignee_id from public.chore_assignments where id='${a}') = '${f.M2}'
      and (select assignee_id from public.chore_assignments where id='${w}') = '${f.M1}'`)
    console.log('PASS Exchange R16 injected second-update failure: committed state unchanged; swap succeeds after removal')
  }
  // R17: double accept.
  {
    const f = seedExchangeFixture(database)
    const a = mkOcc(database, f, 'M1', '2099-04-09').id
    const e = reqEx(database, f, 'M1', a, 'M2')
    await exRace(database, 'r17', { user: f.M2, sql: acceptSql(e) }, { user: f.M2, sql: acceptSql(e) }, 'EXCHANGE_NOT_PENDING')
    exCheck(database, 'r17', `(select status from public.chore_exchanges where id='${e}') = 'accepted' and (select assignee_id from public.chore_assignments where id='${a}') = '${f.M2}'`)
    console.log('PASS Exchange R17 double accept: one accepted, second EXCHANGE_NOT_PENDING')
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
    sql(database, readFileSync('supabase/tests/chores_exchange_behavioral_tests.sql', 'utf8'))
    sql(database, readFileSync('supabase/tests/household_resources_behavioral_tests.sql', 'utf8'))
    console.log(`PASS ${database} migrations, catalogue script and Core/Chores/Exchange/Resources behavioural scripts (B01-B22)`)
    await concurrency(database)
    await choresConcurrency(database)
    await choresExchangeConcurrency(database)
    schemas.push(run('pg_dump', ['--schema-only', '--no-owner', '-d', database]).replace(/^\\(?:un)?restrict.*$/gm, '').replace(/\r\n/g, '\n'))
  }
  if (schemas[0] !== schemas[1]) throw Error('Individual and bundle database schemas differ')
  console.log('PASS schema dump equality: individual migrations and bundle')
} finally {
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
  console.log('Local validation cluster stopped')
  // Remove only this validator's freshly created run directory, after stop.
  const temporaryBase = resolve(process.env.HOMI_PG_TMP ?? join(tmpdir(), 'homi-postgresql-validation'))
  const runName = root.slice(temporaryBase.length + 1)
  if (!/^run-\d+$/.test(runName) || resolve(temporaryBase, runName) !== root) throw Error('Refusing cleanup outside the current disposable run')
  rmSync(root, { recursive: true, force: true })
  console.log('PASS disposable run directory removed')
}
