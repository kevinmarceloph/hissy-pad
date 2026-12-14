// The part of Sentry's SDK the reporter uses, named one by one so the build leaves the rest
// (replay, feedback, tracing) out of the chunk. Asked for by report.ts, never at start.
export { init, captureException, dedupeIntegration, linkedErrorsIntegration, httpContextIntegration } from '@sentry/browser'
