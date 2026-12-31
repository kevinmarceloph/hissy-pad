// The Diary (Kevin, 2026-12-29: "free-form stream-of-consciousness writing to think through
// my priorities and my current tasks"; agos, built from within HissyPad). The one thing it
// is for is writing something new, so what was written is not edited: a paragraph is
// written in a box of its own and Enter locks it. Pure: no DOM, no storage, no clock.
//
// A row of the diary (`diary_entries` on the server, one row synced on its own, last write
// wins) is a paragraph or a comment:
//
//   para  a locked paragraph. `text` never changes again. `at` is when it was started,
//         which is its place in the diary. `about` is the earlier paragraph it answers
//         (a reply), `title` the title it starts (see `diaryGroups`), and `links` the
//         stretches of its words that are lines of the pads: an "@" reference typed while
//         it was written, or words selected afterwards and linked to a line.
//   note  a comment on a whole paragraph (`about`), which can be edited. An empty one is
//         removed. A note whose words start with `LOG_MARK` is a log instead (`logOf`):
//         something that was done to a line of the pads, `about` being that line.
//
// A paragraph's words are rich text since 2026-12-29 (diarydoc.ts): `styles` are stretches of
// the text, and a list's signs are in it.
//
// The paragraph being written is no row: it is a draft on its device (`DiaryDraft`) and is
// sent nowhere until it locks. Rows are never hard-deleted: `deletedAt` is the tombstone.

import { cleanStyles, docLines, docSplice, docTidy, docWords, stylesAt, type Doc, type DocSign, type DocStyle, type DocStyles } from './diarydoc'

export type DiaryKind = 'para' | 'note'

// A stretch of a paragraph's text, [from, to), that is a line of the pads (a row id of `nodes`).
export interface DiaryLink { from: number; to: number; line: string }

export interface DiaryRow {
  id: string
  kind: DiaryKind
  at: number
  text: string
  // A paragraph only: the styles of its words (diarydoc.ts).
  styles: DocStyles
  about: string | null
  // A paragraph only. null: it goes on under the title before it. Words: it starts a title,
  // which runs over the paragraphs after it. '': it ends the title before it and starts none.
  title: string | null
  links: DiaryLink[]
  deletedAt: number | null
  updatedAt: number
}

// A reference waiting in the paragraph being written: `words` as they are in its text (an
// "@" and a line's words, or the words that were selected), and about where (`from`), for
// words that are there more than once. It becomes a link when the paragraph locks, if the
// words are still there.
export interface DiaryRef { words: string; line: string; from: number }

export interface DiaryDraft {
  text: string
  styles: DocStyles
  // When its first letter was typed: the paragraph's `at`. 0 while it is empty.
  at: number
  about: string | null
  title: string | null
  refs: DiaryRef[]
  // The locked paragraph that was opened again (Backspace right after Enter): locking writes
  // that row again, and it is off the page until then.
  reopened: string | null
  // When its words last changed: a paragraph left alone for `DIARY_IDLE` is locked.
  touched: number
}

export const EMPTY_DRAFT: DiaryDraft = { text: '', styles: {}, at: 0, about: null, title: null, refs: [], reopened: null, touched: 0 }

export const DIARY_TEXT_MAX = 20_000
export const DIARY_TITLE_MAX = 120
const ID = /^[\w-]{1,64}$/

// ---- rows as stored ---------------------------------------------------------------------

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0

// Links in order, inside the text, apart from each other. One that does not fit is dropped.
export function cleanLinks(raw: unknown, size: number): DiaryLink[] {
  if (!Array.isArray(raw)) return []
  const out: DiaryLink[] = []
  const sorted = raw
    .filter((l): l is DiaryLink => !!l && whole((l as DiaryLink).from) && whole((l as DiaryLink).to) && typeof (l as DiaryLink).line === 'string' && ID.test((l as DiaryLink).line))
    .map((l) => ({ from: l.from, to: Math.min(l.to, size), line: l.line }))
    .sort((a, b) => a.from - b.from)
  let end = 0
  for (const l of sorted) {
    if (l.from < end || l.to <= l.from) continue
    out.push(l)
    end = l.to
  }
  return out
}

// A row from a device's storage or the server, in today's shape, or null for what is none.
export function cleanDiaryRow(raw: unknown): DiaryRow | null {
  const r = raw as Partial<DiaryRow> | null
  if (!r || typeof r.id !== 'string' || !ID.test(r.id) || typeof r.text !== 'string') return null
  const kind: DiaryKind = r.kind === 'note' ? 'note' : 'para'
  return {
    id: r.id,
    kind,
    at: whole(r.at) ? r.at : 0,
    text: r.text,
    styles: kind === 'para' ? cleanStyles(r.styles, r.text.length) : {},
    about: typeof r.about === 'string' && ID.test(r.about) ? r.about : null,
    title: kind === 'para' && typeof r.title === 'string' ? r.title.slice(0, DIARY_TITLE_MAX) : null,
    links: kind === 'para' ? cleanLinks(r.links, r.text.length) : [],
    deletedAt: whole(r.deletedAt) ? r.deletedAt : null,
    updatedAt: whole(r.updatedAt) ? r.updatedAt : 0,
  }
}

export function cleanDraft(raw: unknown): DiaryDraft {
  const d = raw as Partial<DiaryDraft> | null
  if (!d || typeof d.text !== 'string') return EMPTY_DRAFT
  const id = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : null)
  const refs = Array.isArray(d.refs)
    ? d.refs.filter((x): x is DiaryRef => !!x && typeof x.words === 'string' && x.words !== '' && typeof x.line === 'string' && ID.test(x.line)).map((x) => ({ words: x.words, line: x.line, from: whole(x.from) ? x.from : 0 }))
    : []
  const text = d.text.slice(0, DIARY_TEXT_MAX)
  return { text, styles: cleanStyles(d.styles, text.length), at: whole(d.at) ? d.at : 0, about: id(d.about), title: typeof d.title === 'string' ? d.title.slice(0, DIARY_TITLE_MAX) : null, refs, reopened: id(d.reopened), touched: whole(d.touched) ? d.touched : 0 }
}

// ---- reading the diary ------------------------------------------------------------------

export type DiaryRows = Readonly<Record<string, DiaryRow>>

const byTime = (a: DiaryRow, b: DiaryRow) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// The paragraphs, oldest first. `hidden`: one that is off the page (opened again).
export function diaryParas(rows: DiaryRows, hidden: string | null = null): DiaryRow[] {
  const out: DiaryRow[] = []
  for (const id in rows) {
    const r = rows[id]!
    if (r.kind === 'para' && r.deletedAt === null && r.id !== hidden) out.push(r)
  }
  return out.sort(byTime)
}

// Each paragraph's comments, oldest first.
export function diaryNotes(rows: DiaryRows): Map<string, DiaryRow[]> {
  const out = new Map<string, DiaryRow[]>()
  for (const id in rows) {
    const r = rows[id]!
    if (r.kind !== 'note' || r.deletedAt !== null || r.about === null || r.text.startsWith(LOG_MARK)) continue
    const list = out.get(r.about)
    if (list) list.push(r)
    else out.set(r.about, [r])
  }
  for (const list of out.values()) list.sort(byTime)
  return out
}

// Each paragraph's answers: the later paragraphs that reply to it. Nothing is stored on the
// answered one.
export function diaryAnswers(paras: readonly DiaryRow[]): Map<string, DiaryRow[]> {
  const out = new Map<string, DiaryRow[]>()
  for (const p of paras) {
    if (p.about === null) continue
    const list = out.get(p.about)
    if (list) list.push(p)
    else out.set(p.about, [p])
  }
  return out
}

// The paragraphs under their titles. A title is on one paragraph and reaches over the ones
// after it, up to the next paragraph that says something of its own: another title, or ''
// (the title was closed). Nothing is kept of where a title ends, so two devices never
// disagree on it. `title` is null for a stretch with none.
export interface DiaryGroup { title: string | null; head: string | null; paras: DiaryRow[] }
export function diaryGroups(paras: readonly DiaryRow[]): DiaryGroup[] {
  const out: DiaryGroup[] = []
  for (const p of paras) {
    const last = out[out.length - 1]
    if (p.title === null && last) last.paras.push(p)
    else out.push({ title: p.title ? p.title : null, head: p.title ? p.id : null, paras: [p] })
  }
  return out
}

// The title a new paragraph would go under: the last group's, or null for none.
export function runningTitle(paras: readonly DiaryRow[]): { title: string; head: string } | null {
  for (let i = paras.length - 1; i >= 0; i--) {
    const t = paras[i]!.title
    if (t === null) continue
    return t === '' ? null : { title: t, head: paras[i]!.id }
  }
  return null
}

// The start of some words, to point at them with.
export function gist(text: string, size = 80): string {
  const said = text.replace(/\s+/g, ' ').trim()
  return said.length <= size ? said : `${said.slice(0, size).replace(/\s+\S*$/, '')}…`
}

// A paragraph's text in the pieces it is drawn in: plain words, and the stretches that are
// lines of the pads. The pieces' texts, joined, are the paragraph's text.
export interface DiaryPiece { from: number; text: string; line: string | null }
export function paraPieces(row: Pick<DiaryRow, 'text' | 'links'>): DiaryPiece[] {
  const out: DiaryPiece[] = []
  let at = 0
  for (const l of row.links) {
    if (l.from > at) out.push({ from: at, text: row.text.slice(at, l.from), line: null })
    out.push({ from: l.from, text: row.text.slice(l.from, l.to), line: l.line })
    at = l.to
  }
  if (at < row.text.length || out.length === 0) out.push({ from: at, text: row.text.slice(at), line: null })
  return out
}

// A text as the words and the spaces between them, each with where it is: for a screen that
// has no selection to read (the phone) and lets words be tapped instead. Joined, the text.
export interface DiaryWord { from: number; to: number; text: string; word: boolean }
export function paraWords(text: string): DiaryWord[] {
  const out: DiaryWord[] = []
  const re = /\s+|\S+/g
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ from: m.index, to: m.index + m[0].length, text: m[0], word: m[0].trim() !== '' })
  return out
}

// The stretch two tapped words span, whichever was tapped first.
export function wordSpan(a: Pick<DiaryWord, 'from' | 'to'>, b: Pick<DiaryWord, 'from' | 'to'>): { from: number; to: number } {
  return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) }
}

// The lines a paragraph names, each once, in the order they come in its words: the cards
// beside it.
export function paraLines(row: Pick<DiaryRow, 'links'>): string[] {
  return [...new Set(row.links.map((l) => l.line))]
}

// A comment long enough to be folded until it is asked for (Kevin: "make long ones
// collapsed by default"): more than a few lines' worth of words, or of lines.
export const NOTE_FOLD_CHARS = 160
export const NOTE_FOLD_LINES = 3
export function noteLong(text: string): boolean {
  return text.length > NOTE_FOLD_CHARS || text.split('\n').length > NOTE_FOLD_LINES
}
// What a folded comment shows.
export function noteFolded(text: string): string {
  const lines = text.split('\n').slice(0, NOTE_FOLD_LINES).join('\n')
  return lines.length <= NOTE_FOLD_CHARS ? `${lines.trimEnd()}…` : `${lines.slice(0, NOTE_FOLD_CHARS).replace(/\s+\S*$/, '')}…`
}

// ---- writing ----------------------------------------------------------------------------

// The "@" reference being typed right before the caret: where its "@" is and what was typed
// after it, or null. An "@" counts at the start of the text or after a space, and the words
// after it are one line's worth with no second "@" (an email address is none).
export const MENTION_MAX = 40
export function atMention(text: string, caret: number): { from: number; query: string } | null {
  const before = text.slice(0, caret)
  const from = before.lastIndexOf('@')
  if (from < 0) return null
  if (from > 0 && !/\s/.test(before[from - 1]!)) return null
  const query = before.slice(from + 1)
  if (query.length > MENTION_MAX || /[\n@]/.test(query) || query.startsWith(' ')) return null
  return { from, query }
}

// What a line's words become in a paragraph: one line of them, not too long.
export function refWords(text: string): string {
  return gist(text.split('\n')[0] ?? '', 60) || 'a line'
}

// The draft with the "@…" being typed replaced by a reference to a line.
export function putMention(draft: DiaryDraft, mention: { from: number; query: string }, lineText: string, line: string): { draft: DiaryDraft; caret: number } {
  const words = `@${refWords(lineText)}`
  const end = mention.from + 1 + mention.query.length
  const after = draft.text.slice(end)
  const text = draft.text.slice(0, mention.from) + words + (after.startsWith(' ') ? '' : ' ') + after
  const moved = moveRefs(draft.refs, draft.text, text)
  const put = text.length - after.length - mention.from
  const { styles } = docSplice(draft, mention.from, end, 'x'.repeat(put))
  return { draft: { ...draft, text, styles, refs: [...moved, { words, line, from: mention.from }] }, caret: mention.from + words.length + 1 }
}

// The draft with a stretch of its words made a reference to a line (words that were selected).
export function putRef(draft: DiaryDraft, from: number, to: number, line: string): DiaryDraft {
  const words = draft.text.slice(from, to)
  if (words.trim() === '') return draft
  const apart = draft.refs.filter((r) => { const at = placeOf(draft.text, r); return at === null || at + r.words.length <= from || at >= to })
  return { ...draft, refs: [...apart, { words, line, from }] }
}

// Where a reference's words are in the text now: the place nearest to where they were, or null.
function placeOf(text: string, ref: DiaryRef): number | null {
  let best: number | null = null
  for (let at = text.indexOf(ref.words); at >= 0; at = text.indexOf(ref.words, at + 1)) {
    if (best === null || Math.abs(at - ref.from) < Math.abs(best - ref.from)) best = at
  }
  return best
}

// The references after the text changed: each follows its words, by as much as the text
// before them grew or shrank, and one whose words are gone is dropped.
export function moveRefs(refs: readonly DiaryRef[], before: string, after: string): DiaryRef[] {
  if (refs.length === 0) return []
  // What the two texts share at their start: a change after a reference leaves it where it is.
  let same = 0
  while (same < before.length && same < after.length && before[same] === after[same]) same++
  const by = after.length - before.length
  const out: DiaryRef[] = []
  for (const r of refs) {
    const guess = r.from >= same ? Math.max(0, r.from + by) : r.from
    const at = placeOf(after, { ...r, from: guess })
    if (at !== null) out.push({ ...r, from: at })
  }
  return out
}

// The draft with its text as typed (a plain field: the styles move with the words), or with
// the words a rich box has (`styles` given).
export function writeDraft(draft: DiaryDraft, text: string, now: number, styles?: DocStyles): DiaryDraft {
  const said = text.slice(0, DIARY_TEXT_MAX)
  if (said === draft.text && (styles === undefined || sameStyles(styles, draft.styles))) return draft
  const next = styles !== undefined ? cleanStyles(styles, said.length) : moved(draft, said)
  return { ...draft, text: said, styles: next, at: draft.at || (said === '' ? 0 : now), touched: now, refs: said === draft.text ? draft.refs : moveRefs(draft.refs, draft.text, said) }
}
const sameStyles = (a: DocStyles, b: DocStyles) => JSON.stringify(a) === JSON.stringify(b)
// The styles after a plain change to the text: what is between what stayed made way.
function moved(doc: Doc, text: string): DocStyles {
  if (Object.keys(doc.styles).length === 0) return doc.styles
  let from = 0
  const most = Math.min(doc.text.length, text.length)
  while (from < most && doc.text[from] === text[from]) from++
  let end = 0
  while (end < most - from && doc.text[doc.text.length - 1 - end] === text[text.length - 1 - end]) end++
  return docSplice(doc, from, doc.text.length - end, text.slice(from, text.length - end)).styles
}

// The links a draft's references make in its text as it locks: each at its words, none over
// another.
export function refLinks(text: string, refs: readonly DiaryRef[]): DiaryLink[] {
  const out: DiaryLink[] = []
  for (const r of refs) {
    const at = placeOf(text, r)
    if (at !== null) out.push({ from: at, to: at + r.words.length, line: r.line })
  }
  return cleanLinks(out, text.length)
}

// Enter: the draft as a locked paragraph, or null while it says nothing. Empty lines at its
// end are not kept. `id` is a new row's id, or the reopened row's. `tidy`: the words were
// typed in a plain field (the phone's), so their Markdown and lists are read now.
export function lockDraft(draft: DiaryDraft, id: string, now: number, tidy = false): DiaryRow | null {
  const cut = draft.text.replace(/\s+$/, '')
  if (cut.trim() === '') return null
  const doc = tidy && Object.keys(draft.styles).length === 0 ? docTidy(cut) : { text: cut, styles: cleanStyles(draft.styles, cut.length) }
  const links = refLinks(doc.text, moveRefs(draft.refs, draft.text, doc.text))
  return { id, kind: 'para', at: draft.at || now, text: doc.text, styles: doc.styles, about: draft.about, title: draft.title, links, deletedAt: null, updatedAt: now }
}

// A paragraph with words that nobody typed in for this long is closed by itself (Kevin,
// 2026-12-31): what was left in the box is a paragraph, not a draft that waits for ever.
export const DIARY_IDLE = 10 * 60_000
export function draftIdle(draft: DiaryDraft, now: number): boolean {
  const since = draft.touched || draft.at
  return draft.text.trim() !== '' && since > 0 && now - since >= DIARY_IDLE
}

// A locked paragraph back in the box (Backspace right after Enter).
export function reopenPara(row: DiaryRow, now = 0): DiaryDraft {
  return { text: row.text, styles: row.styles, at: row.at, about: row.about, title: row.title, refs: row.links.map((l) => ({ words: row.text.slice(l.from, l.to), line: l.line, from: l.from })), reopened: row.id, touched: now }
}

// A stretch of a locked paragraph's words linked to a line. Its words stay as they are: a
// link is on them, not in them. A link the stretch runs into gives way.
export function linkPara(row: DiaryRow, from: number, to: number, line: string, now: number): DiaryRow {
  const a = Math.max(0, Math.min(from, to))
  const b = Math.min(row.text.length, Math.max(from, to))
  if (b <= a || row.text.slice(a, b).trim() === '') return row
  const apart = row.links.filter((l) => l.to <= a || l.from >= b)
  return { ...row, links: cleanLinks([...apart, { from: a, to: b, line }], row.text.length), updatedAt: now }
}

// The link at a place taken off again.
export function unlinkPara(row: DiaryRow, from: number, now: number): DiaryRow {
  const links = row.links.filter((l) => l.from !== from)
  return links.length === row.links.length ? row : { ...row, links, updatedAt: now }
}

// A paragraph's title: words start one, '' ends the one before, null joins the one before.
export function titlePara(row: DiaryRow, title: string | null, now: number): DiaryRow {
  const said = title === null ? null : title.replace(/\s+/g, ' ').trim().slice(0, DIARY_TITLE_MAX)
  return said === row.title ? row : { ...row, title: said, updatedAt: now }
}

// When the paragraphs of a group were written, from the first to the last started.
export function groupSpan(group: DiaryGroup): { from: number; to: number } {
  const first = group.paras[0]!
  const last = group.paras[group.paras.length - 1]!
  return { from: first.at, to: last.at }
}

// A paragraph as it is drawn: its lines, each with how it starts (a list's sign, a heading)
// and its words in runs that share their styles and their link. The runs' texts and the
// signs, joined by line breaks, are the paragraph's text; `from` is a run's place in it.
export interface DiaryRun { from: number; text: string; styles: DocStyle[]; line: string | null }
export interface DiaryRunLine extends DocSign { from: number; runs: DiaryRun[] }
export function paraRuns(row: Pick<DiaryRow, 'text' | 'styles' | 'links'>): DiaryRunLine[] {
  const linkAt = (at: number) => row.links.find((l) => l.from <= at && l.to > at)?.line ?? null
  return docLines(row.text).map((line) => {
    const runs: DiaryRun[] = []
    for (let at = line.start; at < line.to; ) {
      const on = stylesAt(row.styles, at)
      const link = linkAt(at)
      let end = at + 1
      while (end < line.to && linkAt(end) === link && stylesAt(row.styles, end).join() === on.join()) end++
      runs.push({ from: at, text: row.text.slice(at, end), styles: on, line: link })
      at = end
    }
    return { kind: line.kind, size: line.size, depth: line.depth, n: line.n, from: line.from, runs }
  })
}

// ---- word counts ------------------------------------------------------------------------
// A paragraph's words count; a title, a comment and a list's signs do not (as in agos).

export const DIARY_GOAL = 750
export const paraCount = (row: Pick<DiaryRow, 'text'>): number => docWords(row.text)

// Every day's words. `dayOf` says which day a moment is of (Hours' day, with its day start).
export function diaryTotals(paras: readonly DiaryRow[], dayOf: (at: number) => string): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of paras) {
    const day = dayOf(p.at)
    out.set(day, (out.get(day) ?? 0) + paraCount(p))
  }
  return out
}

// The days of a day's month, 'YYYY-MM-DD' each.
export function monthDays(day: string): string[] {
  const [y, m] = day.split('-').map(Number) as [number, number]
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length: n }, (_, i) => `${day.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)
}

// A goal as kept in a setting: a whole number of words, or the usual one.
export function readGoal(value: string | null): number {
  const n = Number(value)
  return value !== null && Number.isInteger(n) && n > 0 && n <= 100_000 ? n : DIARY_GOAL
}

// ---- logs -------------------------------------------------------------------------------
// What was done to a line that the diary names (Kevin, 2026-12-29: "marking lines as
// doing/done, assigning to hour/day/later ... as small logs on the comment stream"). A log is
// a note row whose `about` is the line and whose words are `LOG_MARK` and what happened, so a
// build from before, which knows no logs, draws nothing for it: no paragraph has that id.

export const LOG_MARK = '~log '
export type DiaryDid = 'done' | 'cancelled' | 'doing' | 'open' | 'slot' | 'unslot' | 'later' | 'unlater'
const DIDS: readonly DiaryDid[] = ['done', 'cancelled', 'doing', 'open', 'slot', 'unslot', 'later', 'unlater']
// `to`: the slot a line was given, or the day of its reminder.
export interface DiaryLog { id: string; at: number; line: string; did: DiaryDid; to: string | null }

export function logText(did: DiaryDid, to: string | null = null): string {
  return `${LOG_MARK}${did}${to ? ` ${to}` : ''}`
}
export function logOf(row: DiaryRow): DiaryLog | null {
  if (row.kind !== 'note' || row.about === null || row.deletedAt !== null || !row.text.startsWith(LOG_MARK)) return null
  const [did, to] = row.text.slice(LOG_MARK.length).split(' ')
  if (!DIDS.includes(did as DiaryDid)) return null
  return { id: row.id, at: row.at, line: row.about, did: did as DiaryDid, to: to || null }
}

// Every line's logs, oldest first.
export function diaryLogs(rows: DiaryRows): Map<string, DiaryLog[]> {
  const out = new Map<string, DiaryLog[]>()
  for (const id in rows) {
    const log = logOf(rows[id]!)
    if (!log) continue
    const list = out.get(log.line)
    if (list) list.push(log)
    else out.set(log.line, [log])
  }
  for (const list of out.values()) list.sort((a, b) => a.at - b.at)
  return out
}

// The lines the diary names, in any paragraph: the ones whose changes are logged.
export function diaryLines(rows: DiaryRows): Set<string> {
  const out = new Set<string>()
  for (const id in rows) {
    const r = rows[id]!
    if (r.kind === 'para' && r.deletedAt === null) for (const l of r.links) out.add(l.line)
  }
  return out
}

// What changed on a line between two of its rows, as the logs to write: its state, the day or
// hour it is given, its reminder. A line that left the pads or came into them says nothing.
export interface LoggedLine { done: boolean; cancelled: boolean; doing: boolean; slot: string | null; due: string | null; deletedAt: unknown }
export function lineDids(was: LoggedLine | undefined, now: LoggedLine | undefined, forever: string): { did: DiaryDid; to: string | null }[] {
  if (!was || !now || was.deletedAt !== null || now.deletedAt !== null) return []
  const out: { did: DiaryDid; to: string | null }[] = []
  const state = (r: LoggedLine): DiaryDid => (r.done ? (r.cancelled ? 'cancelled' : 'done') : r.doing ? 'doing' : 'open')
  if (state(was) !== state(now)) out.push({ did: state(now), to: null })
  if (was.slot !== now.slot) out.push(now.slot ? { did: 'slot', to: now.slot } : { did: 'unslot', to: null })
  const due = (r: LoggedLine) => (r.due === forever ? null : r.due)
  if (due(was) !== due(now)) out.push(due(now) ? { did: 'later', to: due(now) } : { did: 'unlater', to: null })
  return out
}

// The logs a paragraph's stream shows: of the lines it names, from when it was written on.
export function paraLogs(row: Pick<DiaryRow, 'at' | 'links'>, logs: ReadonlyMap<string, DiaryLog[]>): DiaryLog[] {
  const out: DiaryLog[] = []
  for (const line of paraLines(row)) for (const log of logs.get(line) ?? []) if (log.at >= row.at) out.push(log)
  return out.sort((a, b) => a.at - b.at)
}

// The diary as text to read elsewhere: a heading per title, a reply and a comment as quotes.
export function diaryText(rows: DiaryRows): string {
  const paras = diaryParas(rows)
  const notes = diaryNotes(rows)
  const byId = new Map(paras.map((p) => [p.id, p]))
  const out: string[] = []
  for (const g of diaryGroups(paras)) {
    if (g.title) out.push(`## ${g.title}`)
    for (const p of g.paras) {
      const to = p.about === null ? undefined : byId.get(p.about)
      if (to) out.push(`> Reply to: ${gist(to.text)}`)
      out.push(p.text)
      for (const n of notes.get(p.id) ?? []) out.push(`> ${n.text.replaceAll('\n', '\n> ')}`)
    }
  }
  return out.length ? `${out.join('\n\n')}\n` : ''
}
