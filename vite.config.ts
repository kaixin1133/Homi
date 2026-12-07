/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/tests/setup.ts',
    css: false,
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/cypress/**',
      '**/.{idea,git,cache,output,temp}/**',
      // Root-anchored: excludes ONLY the nested duplicate checkout of this
      // repository that lives in the working tree (untracked, never committed).
      // A leading literal segment anchors the pattern to the project root, so
      // no legitimate test under src/ (or any other directory) can ever match.
      'Homi/**',
    ],
  },
})
