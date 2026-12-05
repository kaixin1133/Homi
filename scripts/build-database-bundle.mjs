import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const paths = readdirSync('supabase/migrations').filter(x => /^\d+.*\.sql$/.test(x)).sort()
const bundle = '-- GENERATED deployment bundle; DO NOT EDIT. Migrations are the source of truth.\nBEGIN;\n' + paths.map(x => `\n-- MIGRATION ${x}\n${readFileSync(`supabase/migrations/${x}`, 'utf8').replace(/\r\n/g, '\n')}`).join('\n') + '\nCOMMIT;\n'
if (process.argv.includes('--check')) {
  // Compare line-ending-agnostically: git checkout renders the committed LF
  // bundle as CRLF on Windows (core.autocrlf), so raw byte equality is
  // platform-dependent. Genuine content drift still fails this check.
  const lf = (s) => s.replace(/\r\n/g, '\n')
  if (lf(readFileSync('supabase/deploy_fresh_database.sql', 'utf8')) !== lf(bundle)) throw Error('Bundle differs from migration sources')
} else writeFileSync('supabase/deploy_fresh_database.sql', bundle)
console.log('Database bundle verified: ' + paths.length + ' migrations')
