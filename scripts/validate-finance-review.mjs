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

run('initdb', ['-D', data, '-U', 'homi_test_admin', '-A', 'scram-sha-256', '--pwfile', pwfile, '--encoding=UTF8', '--no-locale'])
writeFileSync(join(data,'postgresql.auto.conf'), "listen_addresses='127.0.0.1'\nport=55439\n")
let started=false
try {
 run('pg_ctl',['-D',data,'-l',join(root,'postgres.log'),'-w','start']);started=true
 sql('postgres','create database finance_review;')
 const db='finance_review';sql(db,readFileSync('supabase/tests/local_bootstrap.sql','utf8'))
 const {readdirSync}=await import('node:fs')
 for(const name of readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort()){
  sql(db,'begin;\n'+readFileSync('supabase/migrations/'+name,'utf8')+'\ncommit;')
  if(/^0001[012]_/.test(name)){
   const tables=name.startsWith('00010')?['finance_expenses','finance_expense_allocations']:name.startsWith('00011')?['finance_utility_bills','finance_utility_bill_participants','finance_utility_bill_allocations']:['finance_payments']
   for(const t of tables)sql(db,"do $$ begin if not (select relrowsecurity from pg_class where oid='public."+t+"'::regclass) or has_table_privilege('anon','public."+t+"','SELECT') then raise exception 'FINANCE_INTERMEDIATE_EXPOSURE'; end if; end $$;")
   console.log('PASS intermediate deny-by-default '+name)
  }
 }
 const [owner,member,outsider,house]=Array.from({length:4},()=>randomUUID())
 sql(db,"begin; insert into auth.users(id,email) values ('"+owner+"','owner@example.invalid'),('"+member+"','member@example.invalid'),('"+outsider+"','outsider@example.invalid'); insert into public.households(id,name,created_by) values('"+house+"','Finance local review','"+owner+"'); insert into public.household_members(household_id,user_id,role) values('"+house+"','"+owner+"','owner'),('"+house+"','"+member+"','member'); commit;")
 const scalar=(q)=>run('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',db],q).trim()
 const alloc=JSON.stringify([{userId:owner,allocatedSen:500,method:'equal'},{userId:member,allocatedSen:500,method:'equal'}])
 const expense=scalar(role(owner,"select public.create_finance_expense('"+house+"','"+owner+"','Local review expense',null,1000,'groceries','2026-12-07',null,'"+alloc+"'::jsonb)"))
 if(!/^[0-9a-f-]{36}$/.test(expense))throw Error('bad expense result')
 console.log('PASS transactional Finance expense creation and reconciliation')
 if(scalar(role(outsider,'select count(*) from public.finance_expenses'))!=='0')throw Error('RLS leak')
 const payment=scalar(role(member,"select public.record_finance_payment('expense','"+expense+"',500,'2026-12-07','"+member+"')"))
 if(!/^[0-9a-f-]{36}$/.test(payment))throw Error('bad payment result')
 console.log('PASS member payment and outsider RLS isolation')
 const deny=async(user,q,message)=>{const r=await session(db,role(user,q));if(r.code===0||!r.err.includes(message))throw Error('expected '+message+': '+r.err);console.log('PASS rejection '+message)}
 await deny(member,"select public.record_finance_payment('expense','"+expense+"',501,'2026-12-07','"+member+"')",'FINANCE_EXCEEDS_REMAINING')
 await deny(outsider,"select public.record_finance_payment('expense','"+expense+"',1,'2026-12-07','"+outsider+"')",'FINANCE_NOT_AUTHORISED')
 await deny(owner,"select public.delete_finance_payment('"+payment+"','"+house+"')",'only the original payer')
 sql(db,role(member,"select public.delete_finance_payment('"+payment+"','"+house+"')"))
 if(scalar('select count(*) from public.finance_payments')!=='0')throw Error('payment deletion')
 console.log('PASS authorised payment deletion')
} finally { if(started)run('pg_ctl',['-D',data,'-m','fast','-w','stop']);console.log('Local Finance validation cluster stopped') }
