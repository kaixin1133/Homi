import { build } from 'vite'

await build({
  build: { write: false },
  plugins: [{
    name: 'verify-development-preview-exclusion',
    generateBundle(_options, bundle) {
      const included = Object.values(bundle).filter(x => x.type === 'chunk').flatMap(x => Object.keys(x.modules))
      if (included.some(id => id.replaceAll('\\', '/').includes('/src/dev/'))) {
        throw Error('Development preview module found in production chunks')
      }
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk' && /HOMI_DEV_PREVIEW_ONLY|Feature preview directory|\/dev\/\*/.test(item.code)) {
          throw Error('Development preview content found in production JavaScript')
        }
      }
      console.log('PASS: production chunk module graph and JavaScript exclude development previews')
    },
  }],
})
