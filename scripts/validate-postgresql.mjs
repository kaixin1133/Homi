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
    console.log(`PASS ${database} migrations, catalogue script and behavioural script`)
    await concurrency(database)
    schemas.push(run('pg_dump', ['--schema-only', '--no-owner', '-d', database]).replace(/^\\(?:un)?restrict.*$/gm, '').replace(/\r\n/g, '\n'))
  }
  if (schemas[0] !== schemas[1]) throw Error('Individual and bundle database schemas differ')
  console.log('PASS schema dump equality: individual migrations and bundle')
} finally {
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
  console.log('Local validation cluster stopped')
}
