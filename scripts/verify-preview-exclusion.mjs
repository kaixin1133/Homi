import { build } from 'vite'

for (const release of ['0', '1']) {
  process.env.VITE_HOMI_RELEASE = release
  await build({
    build: { write: false },
    plugins: [{
      name: 'verify-development-preview-exclusion',
      generateBundle(_options, bundle) {
        const included = Object.values(bundle).filter(x => x.type === 'chunk').flatMap(x => Object.keys(x.modules)).map(id => id.replaceAll('\\', '/'))
        if (included.some(id => id.includes('/src/dev/'))) throw Error('Development preview module found in production chunks')
        const finance = included.some(id => id.includes('/features/finance/FinancePage.tsx'))
        if (finance !== (release === '1')) throw Error('Unexpected Finance release graph')
        for (const item of Object.values(bundle)) {
          if (item.type !== 'chunk') continue
          if (['HOMI_DEV_PREVIEW_ONLY', 'Feature preview directory', '/dev/*'].some(marker => item.code.includes(marker))) throw Error('Development preview content found in production JavaScript')
          if (release === '0' && /record_finance_payment|create_finance_expense|extract-finance-document/.test(item.code)) throw Error('Gated Finance invocation found in production JavaScript')
        }
        console.log('PASS: production preview exclusion, release=' + release)
      },
    }],
  })
}
