import '@testing-library/jest-dom/vitest'
import { createMemoryBackend } from '@hissypad/core/hours'
import { configureHoursBackend } from '@hissypad/state/hours'

// Hours waits for the app to say where its rows are kept. Under test: in memory.
configureHoursBackend(createMemoryBackend())
