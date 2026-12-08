import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const docker = process.env.HOMI_DOCKER_BIN ?? 'docker'
const container = 'homi-finance-verification'
const args = ['exec', '-i', container, 'psql', '-XqAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1']
const sql = (input, database = 'postgres') =>
  execFileSync(docker, [...args, '-d', database], { input, encoding: 'utf8' }).trim()
const db = 'finance_review'
const query = (input) => sql(input, db)
const asRole = (user, statement, end = 'commit') =>
  `begin; set local role authenticated; set local request.jwt.claims = '{"sub":"${user}"}'; ${statement}; ${end};`
const literal = (value) => "'" + value.replaceAll("'", "''") + "'"
const json = (value) => literal(JSON.stringify(value)) + '::jsonb'

assert.equal(sql('show server_version;').split(' ')[0], '17.12')
sql(`create database ${db};`)
query('\\i /workspace/supabase/tests/local_bootstrap.sql')
const migrations = readdirSync('supabase/migrations').filter(file => /^\d+.*\.sql$/.test(file)).sort()
const apply = (filename) => query(`\\i /workspace/supabase/migrations/${filename}`)
for (const filename of migrations.filter(file => file < '00014')) apply(filename)

const [owner, member, outsider, household, otherHousehold] = Array.from({ length: 5 }, randomUUID)
query(`
  begin;
  insert into auth.users(id,email) values
    ('${owner}','owner@example.invalid'), ('${member}','member@example.invalid'),
    ('${outsider}','outsider@example.invalid');
  insert into public.households(id,name,created_by) values
    ('${household}','Finance local review','${owner}'), ('${otherHousehold}','Other household','${outsider}');
  insert into public.household_members(household_id,user_id,role) values
    ('${household}','${owner}','owner'), ('${household}','${member}','member'),
    ('${otherHousehold}','${outsider}','owner');
  commit;
`)
const bill = randomUUID()
query(`
  insert into public.finance_utility_bills
    (id, household_id, created_by, utility_type, description, total_sen, period_start, period_end, issue_date, paid_by_user_id)
  values ('${bill}','${household}','${owner}','water','Legacy fixture',1000,'2026-12-01','2026-12-31','2026-12-07','${owner}');
  insert into public.finance_utility_bill_participants(bill_id, household_id, user_id)
  values ('${bill}','${household}','${member}');
  insert into public.finance_utility_bill_allocations(bill_id, household_id, user_id, allocated_sen, allocation_method)
  values ('${bill}','${household}','${member}',1000,'equal');
`)
const legacy = query(asRole(member, `select public.record_finance_payment('utility_bill','${bill}',100,'2026-12-07','${member}')`))
for (const filename of migrations.filter(file => file >= '00014')) apply(filename)
assert.equal(query(`select amount_sen from public.finance_payments where id='${legacy}';`), '100')
console.log('PASS sequential migrations and preservation of a legacy payment')

const payment = (amount, key, payer = member) =>
  `select public.record_finance_payment('utility_bill','${bill}',${amount},'2026-12-07','${payer}',null,null,'${key}')`
const update = (id, amount) =>
  `select public.update_finance_payment('${id}','${household}',${amount},'2026-12-07',null,'changed')`
const remove = (id) => `select public.delete_finance_payment('${id}','${household}')`
const run = (user, statement) => query(asRole(user, statement))
const deny = (user, statement, error) =>
  assert.throws(() => run(user, statement), { stderr: new RegExp(error) })
const state = () => query(`select status || ':' || (select coalesce(sum(amount_sen),0)
  from public.finance_payments where bill_id='${bill}') from public.finance_utility_bills where id='${bill}';`)

const key = randomUUID()
const id = run(member, payment(200, key))
assert.equal(run(member, payment(200, key)), id)
deny(member, payment(201, key), 'FINANCE_IDEMPOTENCY_KEY_REUSED')
assert.equal(state(), 'partially_settled:300')
console.log('PASS payment retry, payload conflict and exactly-once amount')

assert.equal(run(outsider, 'select count(*) from public.finance_payments'), '0')
deny(outsider, payment(1, randomUUID(), outsider), 'FINANCE_NOT_AUTHORISED')
deny(owner, payment(1, randomUUID()), 'FINANCE_NOT_AUTHORISED')
deny(owner, payment(1, randomUUID(), owner), 'payer is not a utility-bill participant')
deny(owner, update(id, 200), 'only the original payer')
deny(owner, remove(id), 'only the original payer')
deny(outsider, update(id, 200), 'FINANCE_NOT_AUTHORISED')
deny(outsider, remove(id), 'FINANCE_NOT_AUTHORISED')
assert.equal(query(`select to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text)') is null;`), 't')
for (const signature of [
  'record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid)',
  'update_finance_payment(uuid,uuid,integer,date,text,text)',
  'delete_finance_payment(uuid,uuid)',
  'create_finance_expense(jsonb,jsonb)',
  'create_finance_bill(jsonb,jsonb,jsonb)',
  'update_finance_expense_allocations(uuid,uuid,integer,jsonb,jsonb)',
  'update_finance_bill_allocations(uuid,uuid,integer,jsonb,jsonb)',
]) {
  assert.equal(query(`select has_function_privilege('anon','public.${signature}','execute'),
    has_function_privilege('authenticated','public.${signature}','execute');`), 'f|t', signature)
}
for (const privilege of ['INSERT', 'UPDATE', 'DELETE']) {
  assert.equal(query(`select has_table_privilege('authenticated','public.finance_payments','${privilege}');`), 'f')
}
console.log('PASS household isolation, actor restrictions and RPC/table privileges')

query(asRole(member, update(id, 900), 'rollback'))
assert.equal(state(), 'partially_settled:300')
deny(member, update(id, 901), 'FINANCE_EXCEEDS_REMAINING')
assert.equal(state(), 'partially_settled:300')
run(member, update(id, 900))
assert.equal(state(), 'settled:1000')
run(member, remove(id))
assert.equal(state(), 'partially_settled:100')
run(member, remove(legacy))
assert.equal(state(), 'pending:0')

const data = json({
  household_id: household, created_by: owner, paid_by_user_id: owner,
  title: 'Rollback fixture', total_sen: 1000, category: 'groceries', expense_date: '2026-12-07',
})
const duplicates = json(Array.from({ length: 2 }, () => ({ user_id: owner, allocated_sen: 500 })))
deny(owner, `select public.create_finance_expense(${data},${duplicates})`, 'duplicate key')
assert.equal(query("select count(*) from public.finance_expenses where title='Rollback fixture';"), '0')
console.log('PASS payment edit/delete, bill status and transaction rollback')

function session(statement, onOutput = () => {}) {
  const child = spawn(docker, [...args, '-d', db])
  let output = ''
  const done = new Promise((resolve, reject) => {
    child.stdout.on('data', data => { output += data; onOutput(output) })
    child.stderr.on('data', data => { output += data })
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.on('close', code => resolve({ code, output }))
  })
  child.stdin.write(statement)
  return { done, finish: (tail = '') => child.stdin.end(tail) }
}
let signalReady
const ready = new Promise(resolve => { signalReady = resolve })
const first = session(asRole(member, payment(600, randomUUID()), "select 'payment-held'") + '\n', output => {
  if (output.includes('payment-held')) signalReady()
})
const timer = setTimeout(() => signalReady(false), 10000)
let results
try {
  if (await ready === false) {
    first.finish('rollback;\n')
    assert.fail(`The first payment did not reach the concurrency barrier: ${JSON.stringify(await first.done)}`)
  }
  const appName = `finance-overpayment-${randomUUID()}`
  const second = session(`set application_name = '${appName}'; ` + asRole(member, payment(600, randomUUID())))
  second.finish()
  let waiting = false
  try {
    for (let attempt = 0; attempt < 30 && !waiting; attempt++) {
      await delay(100)
      waiting = query(`select exists (select 1 from pg_stat_activity where application_name = '${appName}' and wait_event_type = 'Lock');`) === 't'
    }
  } finally {
    first.finish('commit;\n')
  }
  results = await Promise.all([first.done, second.done])
  assert.ok(waiting, `The competing payment must wait on the first payment transaction: ${JSON.stringify(results)}`)
} finally {
  clearTimeout(timer)
}
assert.deepEqual(results.map(result => result.code).sort(), [0, 3], JSON.stringify(results))
assert.match(results.find(result => result.code === 3).output, /FINANCE_EXCEEDS_REMAINING/)
assert.equal(state(), 'partially_settled:600')
console.log('PASS concurrent overpayment prevention')

sql('create database finance_fresh;')
const bootstrap = readFileSync('supabase/tests/local_bootstrap.sql', 'utf8').replace(/^create role .*;\r?\n/gm, '')
sql(bootstrap, 'finance_fresh')
sql('\\i /workspace/supabase/deploy_fresh_database.sql', 'finance_fresh')
assert.equal(sql(`select to_regprocedure('public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid)') is not null;`, 'finance_fresh'), 't')
console.log('PASS fresh-install bundle')
