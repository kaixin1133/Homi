/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_FINANCE_INTEGRATION_PREVIEW?: string
  readonly VITE_CHORES_SUPABASE_ADAPTER?: string
  readonly VITE_HOMI_RELEASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
