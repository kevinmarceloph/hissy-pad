import { describe, expect, it } from 'vitest'
import { paraWords, wordSpan, paraRuns, diaryTotals, monthDays, readGoal, logText, logOf, diaryLogs, diaryLines, lineDids, paraLogs, paraCount } from './diary'
import {
  EMPTY_DRAFT, atMention, cleanDiaryRow, cleanLinks, diaryAnswers, diaryGroups, diaryNotes, diaryParas, diaryText, linkPara, lockDraft, moveRefs, noteFolded, noteLong,
  paraLines, paraPieces, putMention, putRef, refLinks, reopenPara, runningTitle, titlePara, unlinkPara, writeDraft, type DiaryRow, type DiaryRows,
} from './diary'

const para = (id: string, at: number, text: string, more: Partial<DiaryRow> = {}): DiaryRow => ({ id, kind: 'para', at, text, styles: {}, about: null, title: null, links: [], deletedAt: null, updatedAt: at, ...more })
const note = (id: string, at: number, about: string, text: string): DiaryRow => ({ id, kind: 'note', at, text, styles: {}, about, title: null, links: [], deletedAt: null, updatedAt: at })
const table = (...rows: DiaryRow[]): DiaryRows => Object.fromEntries(rows.map((r) => [r.id, r]))

describe('the diary: locking', () => {
  it('Enter makes the draft a paragraph, started when its first letter was typed', () => {
    const draft = writeDraft(writeDraft(EMPTY_DRAFT, 'A', 100), 'A thought\n\n', 250)
    expect(draft.at).toBe(100)
    expect(lockDraft(draft, 'p1', 300)).toEqual(para('p1', 100, 'A thought', { updatedAt: 300 }))
  })

  it('a draft that says nothing locks into nothing', () => {
    expect(lockDraft(EMPTY_DRAFT, 'p1', 1)).toBeNull()
    expect(lockDraft(writeDraft(EMPTY_DRAFT, '  \n ', 1), 'p1', 2)).toBeNull()
  })

  it('a paragraph taken back is the same draft, and locks into the same row', () => {
    const row = para('p1', 100, 'See @Buy milk today', { about: 'p0', title: 'Errands', links: [{ from: 4, to: 13, line: 'L1' }] })
    const draft = reopenPara(row)
    expect(draft).toMatchObject({ text: row.text, at: 100, about: 'p0', title: 'Errands', reopened: 'p1' })
    expect(lockDraft(writeDraft(draft, 'So: see @Buy milk today', 500), draft.reopened!, 600)).toEqual({ ...row, text: 'So: see @Buy milk today', links: [{ from: 8, to: 17, line: 'L1' }], updatedAt: 600 })
  })
})

describe('the diary: references to lines', () => {
  it('finds the "@" being typed before the caret', () => {
    expect(atMention('call @den', 9)).toEqual({ from: 5, query: 'den' })
    expect(atMention('@', 1)).toEqual({ from: 0, query: '' })
    expect(atMention('mail me@home', 12)).toBeNull()
    expect(atMention('@ space first', 5)).toBeNull()
    expect(atMention('@one\ntwo', 8)).toBeNull()
    expect(atMention('@done and more', 3)).toEqual({ from: 0, query: 'do' })
  })

  it('a picked line takes the place of what was typed, and is a link once locked', () => {
    const typed = writeDraft(EMPTY_DRAFT, 'First @den then more', 10)
    const { draft, caret } = putMention(typed, { from: 6, query: 'den' }, 'Call the dentist', 'L1')
    expect(draft.text).toBe('First @Call the dentist then more')
    expect(caret).toBe('First @Call the dentist '.length)
    const row = lockDraft(draft, 'p1', 20)!
    expect(row.links).toEqual([{ from: 6, to: 23, line: 'L1' }])
    expect(paraPieces(row).map((p) => [p.text, p.line])).toEqual([['First ', null], ['@Call the dentist', 'L1'], [' then more', null]])
    expect(paraLines(row)).toEqual(['L1'])
  })

  it('a reference follows its words as the text changes around it, and goes when they do', () => {
    const refs = [{ words: '@Milk', line: 'L1', from: 4 }]
    expect(moveRefs(refs, 'Buy @Milk now', 'Go and buy @Milk now')).toEqual([{ words: '@Milk', line: 'L1', from: 11 }])
    expect(moveRefs(refs, 'Buy @Milk now', 'Buy @Milk now, soon')).toEqual(refs)
    expect(moveRefs(refs, 'Buy @Milk now', 'Buy @Mil now')).toEqual([])
  })

  it('words that are there twice are linked where they were picked', () => {
    const draft = putRef(writeDraft(EMPTY_DRAFT, 'milk and milk', 1), 9, 13, 'L1')
    expect(refLinks(draft.text, draft.refs)).toEqual([{ from: 9, to: 13, line: 'L1' }])
  })

  it('selected words of a locked paragraph are linked without changing them', () => {
    const row = para('p1', 1, 'I should call the dentist too')
    const linked = linkPara(row, 9, 25, 'L1', 50)
    expect(linked.text).toBe(row.text)
    expect(linked.links).toEqual([{ from: 9, to: 25, line: 'L1' }])
    expect(linked.updatedAt).toBe(50)
    // A link the new one runs into gives way; one apart stays.
    const two = linkPara(linkPara(linked, 0, 1, 'L0', 60), 14, 29, 'L2', 70)
    expect(two.links).toEqual([{ from: 0, to: 1, line: 'L0' }, { from: 14, to: 29, line: 'L2' }])
    expect(unlinkPara(two, 0, 80).links).toEqual([{ from: 14, to: 29, line: 'L2' }])
    expect(linkPara(row, 8, 9, 'L1', 50)).toBe(row)
  })

  it('links that do not fit the text are dropped as a row is read', () => {
    expect(cleanLinks([{ from: 5, to: 9, line: 'b' }, { from: 0, to: 6, line: 'a' }, { from: 9, to: 99, line: 'c' }, { from: 3, to: 3, line: 'd' }, 'x'], 12)).toEqual([{ from: 0, to: 6, line: 'a' }, { from: 9, to: 12, line: 'c' }])
    expect(cleanDiaryRow({ id: 'n', kind: 'note', text: 'hi', title: 'no', links: [{ from: 0, to: 1, line: 'a' }] })).toMatchObject({ kind: 'note', title: null, links: [] })
    expect(cleanDiaryRow({ id: 'bad id', text: 'x' })).toBeNull()
  })
})

describe('the diary: titles, replies and comments', () => {
  const a = para('a', 1, 'one')
  const b = para('b', 2, 'two', { title: 'Plans' })
  const c = para('c', 3, 'three')
  const d = para('d', 4, 'four', { title: '' })
  const e = para('e', 5, 'five', { title: 'Later', about: 'b' })

  it('a title runs over the paragraphs after it, up to the next title or where it was closed', () => {
    const groups = diaryGroups([a, b, c, d, e])
    expect(groups.map((g) => [g.title, g.head, g.paras.map((p) => p.id)])).toEqual([[null, null, ['a']], ['Plans', 'b', ['b', 'c']], [null, null, ['d']], ['Later', 'e', ['e']]])
    expect(runningTitle([a, b, c])).toEqual({ title: 'Plans', head: 'b' })
    expect(runningTitle([a, b, c, d])).toBeNull()
    expect(runningTitle([a])).toBeNull()
  })

  it('a title is set, changed and taken off on its paragraph alone', () => {
    expect(titlePara(c, '  Next   steps ', 9)).toMatchObject({ title: 'Next steps', updatedAt: 9 })
    expect(titlePara(b, null, 9).title).toBeNull()
    expect(titlePara(b, 'Plans', 9)).toBe(b)
  })

  it('a paragraph shows its answers and its comments, oldest first, without the deleted ones', () => {
    const rows = table(a, b, c, d, e, note('n2', 20, 'b', 'second'), note('n1', 10, 'b', 'first'), { ...note('n3', 30, 'b', 'gone'), deletedAt: 40 }, { ...para('z', 0, 'gone'), deletedAt: 1 })
    const paras = diaryParas(rows)
    expect(paras.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(diaryParas(rows, 'c').map((p) => p.id)).toEqual(['a', 'b', 'd', 'e'])
    expect(diaryAnswers(paras).get('b')?.map((p) => p.id)).toEqual(['e'])
    expect(diaryNotes(rows).get('b')?.map((n) => n.text)).toEqual(['first', 'second'])
  })

  it('a long comment is folded, a short one is not', () => {
    expect(noteLong('short')).toBe(false)
    expect(noteLong('a\nb\nc\nd')).toBe(true)
    const long = 'word '.repeat(80)
    expect(noteLong(long)).toBe(true)
    expect(noteFolded(long).length).toBeLessThan(170)
    expect(noteFolded(long).endsWith('…')).toBe(true)
  })

  it('reads as text with its titles, replies and comments', () => {
    expect(diaryText(table(a, b, e, note('n1', 10, 'b', 'a comment')))).toBe('one\n\n## Plans\n\ntwo\n\n> a comment\n\n## Later\n\n> Reply to: two\n\nfive\n')
  })

  it('splits a text into words that can be tapped, each with its place', () => {
    const text = 'Call  the dentist\nsoon'
    const words = paraWords(text)
    expect(words.map((w) => w.text).join('')).toBe(text)
    expect(words.filter((w) => w.word).map((w) => text.slice(w.from, w.to))).toEqual(['Call', 'the', 'dentist', 'soon'])
    const [call, , , , dentist] = words
    expect(wordSpan(dentist!, call!)).toEqual({ from: 0, to: 17 })
    expect(paraWords('')).toEqual([])
  })

  it('locks rich words as they are, and reads the Markdown of words typed in a plain field', () => {
    const rich = lockDraft({ ...EMPTY_DRAFT, text: 'a bold word', styles: { bold: [[2, 6]] } }, 'r', 5)!
    expect(rich.styles).toEqual({ bold: [[2, 6]] })
    const draft = writeDraft({ ...EMPTY_DRAFT, refs: [] }, 'see **this** and @Buy milk now', 1)
    const plain = lockDraft({ ...draft, refs: [{ words: '@Buy milk', line: 'L1', from: 17 }] }, 'p', 5, true)!
    expect(plain.text).toBe('see this and @Buy milk now')
    expect(plain.styles).toEqual({ bold: [[4, 8]] })
    expect(plain.links).toEqual([{ from: 13, to: 22, line: 'L1' }])
    // A plain change to styled words moves the styles with them.
    expect(writeDraft({ ...EMPTY_DRAFT, text: 'a bold word', styles: { bold: [[2, 6]] } }, 'So a bold word', 9).styles).toEqual({ bold: [[5, 9]] })
  })

  it('draws a paragraph as lines of runs: signs, styles and links', () => {
    const row = { text: 'Plan:\n- call the dentist\n  1. today', styles: { bold: [[13, 24] as [number, number]] }, links: [{ from: 8, to: 24, line: 'L1' }] }
    const lines = paraRuns(row)
    expect(lines.map((l) => [l.kind, l.depth, l.n])).toEqual([[null, 0, 0], ['bullet', 0, 0], ['number', 1, 1]])
    expect(lines[1]!.runs).toEqual([
      { from: 8, text: 'call ', styles: [], line: 'L1' },
      { from: 13, text: 'the dentist', styles: ['bold'], line: 'L1' },
    ])
    expect(lines[2]!.runs.map((r) => r.text)).toEqual(['today'])
  })

  it('counts words by day, without signs, and knows a month', () => {
    expect(paraCount({ text: '- one two\n  2. three' })).toBe(3)
    const totals = diaryTotals([para('a', 1, 'one two'), para('b', 2, 'three'), para('c', 90, 'four five six')], (at) => (at < 50 ? '2026-12-28' : '2026-12-29'))
    expect([...totals]).toEqual([['2026-12-28', 3], ['2026-12-29', 3]])
    expect(monthDays('2026-02-11')).toHaveLength(28)
    expect(monthDays('2026-12-29')[30]).toBe('2026-12-31')
    expect([readGoal(null), readGoal('500'), readGoal('x'), readGoal('-3')]).toEqual([750, 500, 750, 750])
  })

  it('keeps what was done to a line as logs, shown from the paragraph that names it on', () => {
    const line = { done: false, cancelled: false, doing: false, slot: null, due: null, deletedAt: null }
    expect(lineDids(line, { ...line, done: true }, '9999-12-31')).toEqual([{ did: 'done', to: null }])
    expect(lineDids({ ...line, done: true }, { ...line, done: true, cancelled: true }, '9999-12-31')).toEqual([{ did: 'cancelled', to: null }])
    expect(lineDids(line, { ...line, doing: true, slot: '2026-12-29T14' }, '9999-12-31')).toEqual([{ did: 'doing', to: null }, { did: 'slot', to: '2026-12-29T14' }])
    expect(lineDids({ ...line, due: '2026-12-31' }, line, '9999-12-31')).toEqual([{ did: 'unlater', to: null }])
    expect(lineDids(line, { ...line, due: '9999-12-31' }, '9999-12-31')).toEqual([])
    expect(lineDids(line, { ...line, done: true, deletedAt: 5 }, '9999-12-31')).toEqual([])
    const p = para('p', 10, 'call the dentist', { links: [{ from: 0, to: 4, line: 'L1' }] })
    const rows = table(p, note('n0', 5, 'L1', logText('doing')), note('n1', 20, 'L1', logText('slot', '2026-12-29T14')), note('n2', 30, 'L2', logText('done')), note('n3', 40, 'p', 'a comment'))
    expect([...diaryLines(rows)]).toEqual(['L1'])
    expect(logOf(rows.n1!)).toEqual({ id: 'n1', at: 20, line: 'L1', did: 'slot', to: '2026-12-29T14' })
    expect(logOf(rows.n3!)).toBeNull()
    expect(paraLogs(p, diaryLogs(rows)).map((l) => l.id)).toEqual(['n1'])
    // A log is no comment.
    expect([...diaryNotes(rows).keys()]).toEqual(['p'])
  })
})
