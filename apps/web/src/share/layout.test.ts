import { describe, expect, it } from 'vitest'
import type { ShareLine } from '@hissypad/core'
import { CARD, layoutCard, type Measure } from './layout'

// Every character as wide as half its size: enough to see where a line breaks.
const measure: Measure = (text, f) => text.length * f.size * 0.5
const line = (text: string, over: Partial<ShareLine> = {}): ShareLine => ({ id: text, depth: 0, kind: 'plain', state: 'open', text, number: null, ...over })
const words = (rows: ReturnType<typeof layoutCard>['rows']) => rows.map((r) => r.lines.map((l) => l.map((run) => run.text).join('')))

describe('layoutCard', () => {
  it('puts each line under the last and the name under them all', () => {
    const card = layoutCard([line('one'), line('two', { depth: 1 })], measure)
    expect(card.rows.map((r) => r.top)).toEqual([CARD.top, CARD.top + CARD.line])
    expect(card.rows[1]!.left - card.rows[0]!.left).toBe(CARD.indent)
    expect(card.foot).toBe(CARD.top + 2 * CARD.line + CARD.footGap)
    expect(card.height).toBe(card.foot + CARD.footHeight)
  })

  it('wraps a long line at a space, inside the picture', () => {
    const text = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ')
    const card = layoutCard([line(text), line('after')], measure)
    const [first] = card.rows
    expect(first!.lines.length).toBeGreaterThan(1)
    expect(words(card.rows)[0]!.join(' ')).toBe(text)
    for (const l of first!.lines) expect(l.at(-1)!.x + l.at(-1)!.w).toBeLessThanOrEqual(first!.right)
    expect(card.rows[1]!.top).toBe(CARD.top + first!.lines.length * CARD.line)
  })

  it('cuts a word wider than the line', () => {
    const card = layoutCard([line('x'.repeat(200))], measure)
    expect(card.rows[0]!.lines.length).toBeGreaterThan(1)
    expect(words(card.rows)[0]!.join('')).toBe('x'.repeat(200))
  })

  it('draws a link as its host in a pill, and a header in bold', () => {
    const card = layoutCard([line('read https://www.example.com/a/long/path', { kind: 'header' })], measure)
    const runs = card.rows[0]!.lines[0]!
    expect(runs.map((r) => [r.text, r.pill])).toEqual([['read', false], [' ', false], ['example.com', true]])
    expect(runs.every((r) => r.font.bold)).toBe(true)
  })

  it('centers a divider\'s words, in capitals', () => {
    const card = layoutCard([line('later', { kind: 'divider' }), line('', { kind: 'divider' })], measure)
    const run = card.rows[0]!.lines[0]![0]!
    expect(run.text).toBe('LATER')
    expect(run.x + run.w / 2).toBeCloseTo(CARD.width / 2)
    expect(card.rows[1]!.lines).toEqual([])
  })

  it('keeps room for the words of a line however deep it is', () => {
    const card = layoutCard([line('deep down', { depth: 40 })], measure)
    expect(card.rows[0]!.right - card.rows[0]!.left).toBeGreaterThan(100)
  })
})
