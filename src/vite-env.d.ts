/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_FINANCE_INTEGRATION_PREVIEW?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
