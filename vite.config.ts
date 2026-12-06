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
    // The nested untracked Homi/ directory is an identical duplicate checkout
    // kept in the working tree (its status is under review). Excluding it from
    // test discovery prevents its 19 duplicate suites from colliding with the
    // real ones in parallel worker runs.
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/cypress/**',
      '**/.{idea,git,cache,output,temp}/**',
      '**/Homi/**',
    ],
  },
})
