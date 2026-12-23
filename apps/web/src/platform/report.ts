// Crash reports on the web and in the Mac app: an error nobody caught, a promise nobody
// handled and a render that threw go to Sentry, scrubbed (core's report.ts: no line's
// words, no account, no address beyond the screen's name). Only in a build with
// VITE_SENTRY_DSN, and only from a device that is signed in: with no account nothing is sent. The SDK is a chunk
// of its own, asked for after the app has started; what breaks before the
// account is known waits in a short queue, which a device with no account never sends.
import { eventIsNoise, scrubEvent, SITE, type ReportEvent } from '@hissypad/core'
import { configureReports, reportError, reportsOn, setReportsOn, type Reporter } from '@hissypad/state'
import { isMacApp } from './os'

type Sdk = typeof import('./sentry')

const QUEUE_MAX = 10

export interface ReportSetup {
  dsn: string
  release?: string | undefined
  environment: string
  surface: string
}

// What Sentry is started with. No default integrations: no breadcrumbs (clicks, console
// lines and requests name what is on screen), no sessions, no tracing, no replay.
export function sdkOptions(S: Pick<Sdk, 'dedupeIntegration' | 'linkedErrorsIntegration' | 'httpContextIntegration'>, setup: ReportSetup) {
  return {
    dsn: setup.dsn,
    ...(setup.release ? { release: setup.release } : {}),
    environment: setup.environment,
    defaultIntegrations: false as const,
    integrations: [S.dedupeIntegration(), S.linkedErrorsIntegration(), S.httpContextIntegration()],
    sendDefaultPii: false,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    tracesSampleRate: 0,
    initialScope: { tags: { surface: setup.surface } },
    beforeBreadcrumb: () => null,
    // Asked again here: signed out after the SDK was loaded, nothing goes.
    beforeSend: <E extends ReportEvent>(event: E): E | null =>
      !reportsOn() || eventIsNoise(event) ? null : scrubEvent(event, { site: SITE }),
  }
}

export function makeReporter(setup: ReportSetup, load: () => Promise<Sdk>): Reporter {
  let sdk: Sdk | null = null
  let loading = false
  const waiting: { error: unknown; where?: string | undefined }[] = []
  const send = (S: Sdk, error: unknown, where?: string) =>
    S.captureException(error, where ? { tags: { where } } : undefined)
  return {
    start() {
      if (sdk || loading) return
      loading = true
      void load().then((S) => {
        S.init(sdkOptions(S, setup) as Parameters<Sdk['init']>[0])
        sdk = S
        // Signed out while it loaded: beforeSend would drop them anyway.
        for (const w of waiting.splice(0)) send(S, w.error, w.where)
      }).catch(() => { loading = false })
    },
    stop() {
      waiting.length = 0
    },
    capture(error, where) {
      if (sdk) send(sdk, error, where)
      else if (waiting.length < QUEUE_MAX) waiting.push({ error, where })
    },
  }
}

// The errors the page itself hears of. Ours, not the SDK's global handlers: these are
// there from the first line, before the SDK is.
function listen() {
  window.addEventListener('error', (e) => {
    // A picture or a script that did not load has no error: the network's business.
    if (e.error !== undefined && e.error !== null) reportError(e.error, 'window')
  })
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise'))
}

// Called first thing by each page's script (main.tsx, capture/main.ts), which then says
// whether an account is signed in, whenever it learns (`setReportsOn`).
export function startReports(page: 'app' | 'capture' | 'connect' = 'app') {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined
  if (!dsn) return configureReports(null)
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
  configureReports(
    makeReporter(
      {
        dsn,
        release: (import.meta.env.VITE_RELEASE as string | undefined) || undefined,
        environment: local ? 'development' : 'production',
        surface: isMacApp() ? 'mac' : page === 'capture' ? 'capture' : 'web',
      },
      () => import('./sentry'),
    ),
  )
  listen()
}

export { setReportsOn }
