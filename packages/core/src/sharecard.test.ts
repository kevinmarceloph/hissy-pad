import { describe, expect, it } from 'vitest'
import { setCollapsed, setKind, setState } from './ops'
import { shareLines, sharePieces } from './sharecard'
import { idOf, pad, testCtx } from './testing'

const said = (rows: Parameters<typeof shareLines>[0], ids: string[]) =>
  shareLines(rows, ids).map((l) => `${'  '.repeat(l.depth)}${l.number !== null ? `${l.number}.` : ''}[${l.kind} ${l.state}] ${l.text}`).join('\n')

describe('shareLines', () => {
  it('holds each picked line and what is under it, from depth 0', () => {
    const rows = pad('a\n  b\n    c\nd\n  e')
    expect(said(rows, [idOf(rows, 'b'), idOf(rows, 'd')])).toBe('[plain open] b\n  [plain open] c\n[plain open] d\n  [plain open] e')
  })

  it('takes a line picked with the line it is under once', () => {
    const rows = pad('a\n  b')
    expect(shareLines(rows, [idOf(rows, 'a'), idOf(rows, 'b')])).toHaveLength(2)
  })

  it('leaves out what a folded line hides, and blank lines', () => {
    const ctx = testCtx()
    let rows = pad('a\n  b\nc\n  d', ctx)
    rows = setCollapsed(rows, ctx, idOf(rows, 'a'), true)
    rows = { ...rows, [idOf(rows, 'd')]: { ...rows[idOf(rows, 'd')]!, text: ' ' } }
    expect(said(rows, [idOf(rows, 'a'), idOf(rows, 'c')])).toBe('[plain open] a\n[plain open] c')
  })

  it('says the kind, the state and a numbered line\'s number', () => {
    const ctx = testCtx()
    let rows = pad('head\none\ntwo\nrule\ngone', ctx)
    rows = setKind(rows, ctx, [idOf(rows, 'head')], 'header')
    rows = setKind(rows, ctx, [idOf(rows, 'rule')], 'divider')
    // Numbering spreads to the plain lines beside, so the last is a list of its own after the rule.
    rows = setKind(rows, ctx, [idOf(rows, 'one'), idOf(rows, 'two')], 'numbered')
    rows = setState(rows, ctx, [idOf(rows, 'two')], 'done')
    rows = setState(rows, ctx, [idOf(rows, 'gone')], 'cancelled')
    rows = setState(rows, ctx, [idOf(rows, 'head')], 'doing')
    expect(said(rows, Object.keys(rows))).toBe('[header doing] head\n1.[numbered open] one\n2.[numbered done] two\n[divider open] rule\n1.[numbered cancelled] gone')
    // Alone, the second of the list still says 2.
    expect(said(rows, [idOf(rows, 'two')])).toBe('2.[numbered done] two')
  })
})

describe('sharePieces', () => {
  it('cuts a link to its host and keeps the marks', () => {
    const pieces = sharePieces('see **this** https://www.example.com/a/b?c=1 and `https://x.dev`')
    expect(pieces.map((p) => [p.text, p.link, p.bold, p.code])).toEqual([
      ['see ', false, false, false],
      ['**this**', false, true, false],
      [' ', false, false, false],
      ['example.com', true, false, false],
      [' and ', false, false, false],
      ['`https://x.dev`', false, false, true],
    ])
  })
})
