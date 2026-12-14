// Crash reports, the part both apps share: whether this device sends them and the one way
// to hand an error over. Only a device that is signed in sends any (Kevin, 2026-12-14): one
// with no account sends nothing anywhere, as the privacy page says. What a report may hold
// is core's `scrubEvent`; who sends it is the platform's (`apps/web/src/platform/report.ts`,
// `apps/mobile/src/report.ts`), handed in at start. With no reporter (a build with no key,
// the tests) all of this does nothing.
export interface Reporter {
  // The device is signed in: load what sends, and send what was waiting.
  start(): void
  // The device is signed out: forget what was waiting.
  stop(): void
  // An error, and a word for where it was caught ('window', 'promise'). Never a line's
  // words. Before `start` it waits, a few at most, and goes only if `start` comes.
  capture(error: unknown, where?: string): void
}

let reporter: Reporter | null = null
let on = false

export function configureReports(r: Reporter | null) {
  reporter = r
  on = false
}

// Whether a report may leave this device now. A reporter asks again as it sends.
export function reportsOn(): boolean {
  return reporter !== null && on
}

// The platform says so whenever it learns whether an account is signed in.
export function setReportsOn(signedIn: boolean) {
  if (!reporter || on === signedIn) return
  on = signedIn
  if (signedIn) reporter.start()
  else reporter.stop()
}

export function reportError(error: unknown, where?: string) {
  if (!reporter) return
  try {
    reporter.capture(error, where)
  } catch { /* a report that cannot be made is not worth a second error */ }
}
