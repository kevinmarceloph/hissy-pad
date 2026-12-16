// Crash reports on the phone: a JS error nobody caught and, in a build that has Sentry's
// native half, a native crash go to Sentry, scrubbed (core's report.ts: no line's words, no
// account). Only in a build with EXPO_PUBLIC_SENTRY_DSN, and only while an account is
// signed in: Sentry is started on sign-in and closed on sign-out, since its native half
// sends a crash on the next launch by itself, and a device with no account sends nothing.
//
// The SDK's JS is in every update; its native half only in a build made after 2026-12-14.
// In a build from before it reports JS errors alone, so this ships as an update.
import { Platform } from 'react-native'
import { eventIsNoise, scrubEvent, type ReportEvent } from '@hissypad/core'
import { configureReports, reportsOn, setReportsOn, usePad, type Reporter } from '@hissypad/state'

type Sdk = typeof import('@sentry/react-native')

// What names what is on screen, or what the app asked the server: never loaded.
const LEFT_OUT = ['Breadcrumbs', 'HttpClient', 'Screenshot', 'ViewHierarchy', 'ExpoUpdatesListener', 'UserInteraction', 'MobileReplay', 'LogEnricher']

export function sdkOptions(dsn: string, dev: boolean) {
  return {
    dsn,
    enabled: !dev,
    environment: dev ? 'development' : 'production',
    sendDefaultPii: false,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableAutoSessionTracking: false,
    enableCaptureFailedRequests: false,
    enableAutoPerformanceTracing: false,
    enableUserInteractionTracing: false,
    initialScope: { tags: { surface: Platform.OS } },
    integrations: (defaults: { name: string }[]) => defaults.filter((i) => !LEFT_OUT.includes(i.name)),
    beforeBreadcrumb: () => null,
    beforeSend: <E extends ReportEvent>(event: E): E | null =>
      !reportsOn() || eventIsNoise(event) ? null : scrubEvent(event),
  }
}

function load(): Sdk | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@sentry/react-native') as Sdk
  } catch {
    return null
  }
}

function makeReporter(dsn: string): Reporter {
  let sdk: Sdk | null = null
  return {
    start() {
      if (sdk) return
      const S = load()
      if (!S) return
      try {
        S.init(sdkOptions(dsn, __DEV__) as Parameters<Sdk['init']>[0])
        sdk = S
      } catch { /* a build it cannot start in: no reports from it */ }
    },
    stop() {
      const S = sdk
      sdk = null
      void S?.close().catch(() => {})
    },
    capture(error, where) {
      sdk?.captureException(error, where ? { tags: { where } } : undefined)
    },
  }
}

// Called by setupApp once the store is bound to the account.
export function startReports() {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN
  if (!dsn) return configureReports(null)
  configureReports(makeReporter(dsn))
  setReportsOn(usePad.getState().session !== null)
  usePad.subscribe((st, was) => {
    if (st.session !== was.session) setReportsOn(st.session !== null)
  })
}
