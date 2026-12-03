import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { 'react-native': 'react-native-web' }, dedupe: ['react', 'react-dom', 'react-native-web', 'zustand'] },
  test: {
    environment: 'jsdom',
    // A test that opens Hours loads its chunk first: slow on a CI runner (a 5s limit failed there).
    testTimeout: 15000,
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
