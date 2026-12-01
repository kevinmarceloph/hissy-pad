import { createMemoryBackend } from '@hissypad/core/hours'
import { configureHoursBackend } from './index'

// Hours waits for the app to say where its rows are kept. Under test: in memory.
configureHoursBackend(createMemoryBackend())
