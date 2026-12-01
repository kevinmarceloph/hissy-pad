import { defineConfig } from 'vitest/config'

export default defineConfig({ test: { include: ['src/**/*.test.ts'], setupFiles: ['./src/hours/test-setup.ts'] } })
