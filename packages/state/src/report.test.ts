import { describe, expect, it } from 'vitest'
import { configureReports, reportError, reportsOn, setReportsOn } from './report'

function fake() {
  const calls: string[] = []
  return { calls, reporter: { start: () => { calls.push('start') }, stop: () => { calls.push('stop') }, capture: (_e: unknown, where?: string) => { calls.push('capture:' + (where ?? '')) } } }
}

describe('crash reports', () => {
  it('a build with no reporter sends nothing', () => {
    configureReports(null)
    reportError(new Error('x'))
    setReportsOn(true)
    expect(reportsOn()).toBe(false)
  })

  it('only a signed-in device may send, and signing out stops it', () => {
    const f = fake()
    configureReports(f.reporter)
    expect(reportsOn()).toBe(false)
    reportError(new Error('a'), 'window')
    setReportsOn(true)
    setReportsOn(true)
    expect(reportsOn()).toBe(true)
    setReportsOn(false)
    expect(reportsOn()).toBe(false)
    expect(f.calls).toEqual(['capture:window', 'start', 'stop'])
  })

  it('a reporter that throws does not break the caller', () => {
    configureReports({ start: () => {}, stop: () => {}, capture: () => { throw new Error('no') } })
    expect(() => reportError(new Error('x'))).not.toThrow()
  })
})
