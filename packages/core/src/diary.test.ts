import { describe, expect, it } from 'vitest'
import { paraWords, wordSpan } from './diary'
import {
  EMPTY_DRAFT, atMention, cleanDiaryRow, cleanLinks, diaryAnswers, diaryGroups, diaryNotes, diaryParas, diaryText, linkPara, lockDraft, moveRefs, noteFolded, noteLong,
  paraLines, paraPieces, putMention, putRef, refLinks, reopenPara, runningTitle, titlePara, unlinkPara, writeDraft, type DiaryRow, type DiaryRows,
} from './diary'

const para = (id: string, at: number, text: string, more: Partial<DiaryRow> = {}): DiaryRow => ({ id, kind: 'para', at, text, about: null, title: null, links: [], deletedAt: null, updatedAt: at, ...more })
const note = (id: string, at: number, about: string, text: string): DiaryRow => ({ id, kind: 'note', at, text, about, title: null, links: [], deletedAt: null, updatedAt: at })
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
})
