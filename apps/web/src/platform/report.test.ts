import { describe, expect, it, vi } from 'vitest'
import { configureReports, reportError, setReportsOn } from '@hissypad/state'
import { makeReporter, sdkOptions } from './report'

const setup = { dsn: 'https://k@o1.ingest.sentry.io/1', release: 'abc', environment: 'production', surface: 'web' }

function fakeSdk() {
  const S = {
    init: vi.fn(),
    captureException: vi.fn(),
    dedupeIntegration: () => ({ name: 'Dedupe' }),
    linkedErrorsIntegration: () => ({ name: 'LinkedErrors' }),
    httpContextIntegration: () => ({ name: 'HttpContext' }),
  }
  return S as unknown as typeof import('./sentry') & typeof S
}

describe('the web\'s crash reporter', () => {
  it('starts Sentry with no breadcrumbs, no sessions and no tracing', () => {
    const o = sdkOptions(fakeSdk(), setup)
    expect(o.defaultIntegrations).toBe(false)
    expect(o.integrations.map((i) => i.name)).toEqual(['Dedupe', 'LinkedErrors', 'HttpContext'])
    expect(o.sendDefaultPii).toBe(false)
    expect(o.maxBreadcrumbs).toBe(0)
    expect(o.tracesSampleRate).toBe(0)
    expect(o.beforeBreadcrumb()).toBe(null)
    expect(o.initialScope.tags.surface).toBe('web')
  })

  it('what broke before the account was known is sent once a signed-in device has the SDK', async () => {
    const S = fakeSdk()
    let ready!: (s: typeof S) => void
    const r = makeReporter(setup, () => new Promise((res) => { ready = res }))
    configureReports(r)
    const early = new Error('early')
    reportError(early, 'render')
    expect(S.captureException).not.toHaveBeenCalled()
    setReportsOn(true)
    ready(S)
    await Promise.resolve()
    await Promise.resolve()
    expect(S.init).toHaveBeenCalledTimes(1)
    expect(S.captureException).toHaveBeenCalledWith(early, { tags: { where: 'render' } })
    reportError(new Error('late'))
    expect(S.captureException).toHaveBeenCalledTimes(2)
  })

  it('a device with no account loads nothing, and forgets what waited when told it is signed out', async () => {
    const S = fakeSdk()
    const load = vi.fn(() => Promise.resolve(S))
    const r = makeReporter(setup, load)
    configureReports(r)
    reportError(new Error('signed out'))
    await Promise.resolve()
    expect(load).not.toHaveBeenCalled()
    r.stop()
    setReportsOn(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(S.init).toHaveBeenCalledTimes(1)
    expect(S.captureException).not.toHaveBeenCalled()
  })

  it('an event is scrubbed on its way out, noise is dropped, and nothing goes once signed out', async () => {
    const S = fakeSdk()
    configureReports(makeReporter(setup, () => Promise.resolve(S)))
    setReportsOn(true)
    const o = sdkOptions(S, setup)
    const event = { user: { id: 'u' }, exception: { values: [{ type: 'Error', value: 'bad "secret"' }] } }
    expect(o.beforeSend(event)).toEqual({ exception: { values: [{ type: 'Error', value: 'bad "…"' }] } })
    expect(o.beforeSend({ exception: { values: [{ type: 'TypeError', value: 'Failed to fetch' }] } })).toBe(null)
    setReportsOn(false)
    expect(o.beforeSend(event)).toBe(null)
  })
})
