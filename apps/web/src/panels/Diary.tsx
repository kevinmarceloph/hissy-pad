// The Diary (Kevin, 2026-12-29): free writing to think things through, a mode of its own.
// The one thing it is for is writing something new, so the box at the end has the caret
// whenever the screen opens and what is over it cannot be changed: Enter locks a paragraph
// (core's diary.ts, state's hours/diary.ts). A locked paragraph can be commented on,
// answered by a later one, put under a title, and its words linked to lines of the pads.
// Beside each paragraph is its stream: the cards of the lines it names, what was done to
// them since, then its comments. The box is rich text (../diary/pen.ts), a locked paragraph
// is drawn from its words and styles (`paraRuns`), and the head has the month: a square a
// day, with its words.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { useStore } from 'zustand'
import {
  atMention, diaryAnswers, diaryGist, diaryGroups, diaryLogs, diaryNotes, diaryParas, diaryTotals, docWords, groupSpan, monthDays, noteFolded, noteLong, paraCount, paraLines, paraLogs, paraRuns, refLinks, runningTitle,
  type DiaryGroup, type DiaryLog, type DiaryRow, type Rows,
} from '@hissypad/core'
import { dayDate, dayOf } from '@hissypad/core/hours'
import { dayNow, hitChips, hitKids, hitNote, lineHit, search, slotWords, usePad, type SearchHit } from '@hissypad/state'
import { cmdDiaryItem, openHours, type DiaryState, type DiaryStore, type HoursStores } from '@hissypad/state/hours'
import { CatMark } from '../pad/CatMark'
import { HitMark } from './Search'
import { showToast } from '../app/toast'
import { pen, type Pen } from '../diary/pen'

const PICK_MAX = 7
// How often the screen asks whether the paragraph in the box was left long enough to close.
const SETTLE_EVERY = 20_000

// What a shut stream says it holds.
const streamSays = (lines: number, notes: number, logs = 0) => [lines > 0 && `${lines} ${lines === 1 ? 'line' : 'lines'}`, logs > 0 && `${logs} ${logs === 1 ? 'change' : 'changes'}`, notes > 0 && `${notes} ${notes === 1 ? 'comment' : 'comments'}`].filter(Boolean).join(', ')
const words = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })

// What was done to a line, in words. A slot is said as the pads say it.
function logSays(log: DiaryLog): string {
  switch (log.did) {
    case 'done': return 'Done'
    case 'cancelled': return 'Cancelled'
    case 'doing': return 'Doing'
    case 'open': return 'Open again'
    case 'slot': return log.to ? `Given ${slotWords(log.to)}` : 'Given a time'
    case 'unslot': return 'Not scheduled any more'
    case 'later': return log.to ? `Remind ${shortDay(log.to)}` : 'Given a reminder'
    case 'unlater': return 'Reminder taken off'
  }
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// The lines a picker offers for some words: live ones, of every pad, no pad's own row.
function linesFor(all: Rows, query: string): SearchHit[] {
  if (query.trim() === '') return []
  return search(all, query, null, PICK_MAX * 2).groups.flatMap((g) => g.hits).filter((h) => !h.isPad && !h.archived).slice(0, PICK_MAX)
}

// A line as its card: its bullet and state, its pad's mark, its words, when it is for, how
// many lines are under it, and where it lives. What Search draws for a hit.
function LineFace({ hit }: { hit: SearchHit }) {
  return (
    <>
      <span className="line">
        <HitMark hit={hit} />
        <CatMark id={hit.category} />
        <span className="txt">{hit.parts.map((p) => p.text).join('')}</span>
        {hitChips(hit).map((c) => (
          <span key={c.kind} className={['slot', c.kind === 'repeat' && 'repeat', c.late && 'is-late'].filter(Boolean).join(' ')}>
            <span className="sr-only">, {c.said}</span>
            <span aria-hidden="true">{c.text}</span>
          </span>
        ))}
        {hitKids(hit) && <span className="kids" title={`${hit.children} ${hit.children === 1 ? 'line' : 'lines'} under it`}>{hitKids(hit)}</span>}
      </span>
      <span className="sub">{hitNote(hit)}</span>
    </>
  )
}

// A list of lines to pick one from: under the box for an "@", in the link picker.
function PickList({ hits, at, onAt, onPick, empty }: { hits: SearchHit[]; at: number; onAt: (i: number) => void; onPick: (h: SearchHit) => void; empty: string }) {
  if (hits.length === 0) return <p className="diary-pick-none" role="status">{empty}</p>
  return (
    <div className="diary-pick-list" role="listbox" aria-label="Lines found">
      {hits.map((h, i) => (
        <div
          key={h.id}
          role="option"
          id={`diary-pick-${h.id}`}
          aria-selected={i === at}
          className={['diary-card', h.done && 'is-done'].filter(Boolean).join(' ')}
          // The press must not take the caret out of the box.
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => { if (i !== at) onAt(i) }}
          onClick={() => onPick(h)}
        >
          <LineFace hit={h} />
        </div>
      ))}
    </div>
  )
}

// The picker for words that were selected: find the line they are, starting from the words.
function LinkPicker({ all, words, onPick, onClose }: { all: Rows; words: string; onPick: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState(() => diaryGist(words, 60))
  const [at, setAt] = useState(0)
  const hits = useMemo(() => linesFor(all, query), [all, query])
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus(); input.current?.select() }, [])
  return (
    <div className="diary-pick" role="dialog" aria-label="Link to a line">
      <input
        ref={input}
        type="search"
        value={query}
        placeholder="Find a line"
        aria-label="Find a line to link to"
        aria-controls="diary-pick-list"
        onChange={(e) => { setQuery(e.target.value); setAt(0) }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
          else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(hits.length - 1, i + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)) }
          else if (e.key === 'Enter') { e.preventDefault(); const h = hits[at]; if (h) onPick(h.id) }
        }}
        onBlur={onClose}
      />
      <PickList hits={hits} at={at} onAt={setAt} onPick={(h) => onPick(h.id)} empty={query.trim() === '' ? 'Type a few words of the line.' : 'No line has those words.'} />
    </div>
  )
}

// The card of a line a paragraph names, in its stream.
function LineCard({ all, id, onOpen, onUnlink }: { all: Rows; id: string; onOpen: (id: string) => void; onUnlink?: () => void }) {
  const hit = useMemo(() => lineHit(all, id), [all, id])
  if (!hit) return <div className="diary-card is-gone"><span className="sub">A line that is not on this device.</span></div>
  return (
    <div className={['diary-card', hit.done && 'is-done', hit.archived && 'is-archived'].filter(Boolean).join(' ')}>
      <button type="button" className="diary-card-open" title="Go to this line" onClick={() => onOpen(id)}>
        <LineFace hit={hit} />
      </button>
      {onUnlink && <button type="button" className="diary-card-off" aria-label="Take the link off" title="Take the link off the paragraph. The line stays." onClick={onUnlink}>×</button>}
    </div>
  )
}

// A comment. A long one is folded until it is asked for.
function Note({ note, editing, onEdit, onSave }: { note: DiaryRow; editing: boolean; onEdit: () => void; onSave: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(note.text)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (!editing) setText(note.text) }, [note.text, editing])
  useEffect(() => {
    if (!editing) return
    const el = area.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing])
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text, editing])
  if (editing) {
    return (
      <div className="diary-note is-editing">
        <textarea
          ref={area}
          rows={2}
          value={text}
          aria-label="Comment"
          placeholder="A comment on this paragraph"
          onChange={(e) => setText(e.target.value)}
          onBlur={() => onSave(text)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur() }
          }}
        />
      </div>
    )
  }
  const long = noteLong(note.text)
  return (
    <div className={['diary-note', long && !open && 'is-folded'].filter(Boolean).join(' ')}>
      <p className="diary-note-text">{long && !open ? noteFolded(note.text) : note.text}</p>
      <div className="diary-note-foot">
        <time dateTime={new Date(note.at).toISOString()}>{dayDate(dayOf(new Date(note.at)))}, {clock(note.at)}</time>
        {long && <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
        <button type="button" className="link" onClick={onEdit}>Edit</button>
      </div>
    </div>
  )
}

// A title being given or changed, in place.
function TitleField({ value, onDone, extra }: { value: string; onDone: (title: string | null) => void; extra?: ReactNode }) {
  const [text, setText] = useState(value)
  const done = useRef(false)
  const finish = (title: string | null) => {
    if (done.current) return
    done.current = true
    onDone(title)
  }
  return (
    <div className="diary-title-field">
      <input
        autoFocus
        type="text"
        value={text}
        maxLength={120}
        placeholder="A title for this and what follows"
        aria-label="Title"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => finish(text.trim() === '' ? null : text)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); finish(text.trim() === '' ? null : text) }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(value === '' ? null : value) }
        }}
      />
      {extra}
    </div>
  )
}

// The month, as 750 Words has it: a square a day. Filled is how far the day got toward the
// goal, a tick is a day that reached it, a bar under it is today and a frame the day on
// screen. Nothing rests on the color: the tick, the bar and the frame are shapes.
function Month({ day, today, seen, totals, extra, goal, onDay }: { day: string; today: string; seen: string | null; totals: ReadonlyMap<string, number>; extra: number; goal: number; onDay: (day: string) => void }) {
  const name = new Date(`${day}T12:00:00`).toLocaleDateString([], { month: 'long', year: 'numeric' })
  return (
    <div className="diary-month" role="group" aria-label={name}>
      <span className="diary-month-name">{name}</span>
      <div className="diary-days">
        {monthDays(day).map((d) => {
          const n = (totals.get(d) ?? 0) + (d === today ? extra : 0)
          const met = n >= goal
          const says = `${shortDay(d)}: ${n === 0 ? 'nothing written' : words(n)}${met ? ', the goal' : ''}${d === today ? ', today' : ''}`
          return (
            <button key={d} type="button" className={['diary-sq', met && 'is-met', d === today && 'is-today', d === seen && 'is-seen', d > today && 'is-ahead'].filter(Boolean).join(' ')} disabled={!totals.has(d)} title={says} aria-label={says} aria-current={d === today ? 'date' : undefined} onClick={() => onDay(d)}>
              <span className="diary-sq-fill" style={{ height: `${Math.min(100, Math.round((n / goal) * 100))}%` }} />
              {met && <span className="diary-sq-tick" aria-hidden="true">✓</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Where a selection is in a paragraph's words, or null when it is not all inside one.
function selectionIn(): { id: string; from: number; to: number; rect: DOMRect } | null {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  const el = (node: Node | null) => (node instanceof Element ? node : node?.parentElement ?? null)?.closest<HTMLElement>('.diary-text') ?? null
  const text = el(range.startContainer)
  if (!text || text !== el(range.endContainer)) return null
  const id = text.dataset.id
  if (!id) return null
  // A place in the paragraph's text: each run says where it starts (`data-from`), since
  // a list's sign is in the text and not on the page.
  const place = (node: Node, offset: number): number | null => {
    const run = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-from]')
    if (!run || !text.contains(run)) return null
    const before = document.createRange()
    before.selectNodeContents(run)
    before.setEnd(node, offset)
    return Number(run.dataset.from) + before.toString().length
  }
  const from = place(range.startContainer, range.startOffset)
  const to = place(range.endContainer, range.endOffset)
  if (from === null || to === null) return null
  if (to <= from || range.toString().trim() === '') return null
  return { id, from, to, rect: range.getBoundingClientRect() }
}

// The streams are sidenotes (Kevin, 2026-12-29: "like Tufte CSS / sidenotes.js", so that
// "the comment lengths/counts doesn't affect / add padding to the main stream"). Where the
// column is wide a paragraph's stream is out of the flow, in the margin beside it, and this
// puts each one at its paragraph's top or, when the one before it is still in the way,
// right under that one: `--push` is how far down it had to go. A paragraph is as tall as
// its own words whatever is said about it. Measured here, not CSS anchor positioning: the
// Mac app's WebKit does not have it on every macOS it runs on.
const NOTE_GAP = 8
function layStreams(root: HTMLElement) {
  let floor = -Infinity
  let top = 0
  for (const para of root.querySelectorAll<HTMLElement>('.diary-para')) {
    const aside = para.querySelector<HTMLElement>(':scope > .diary-stream')
    if (!aside) continue
    if (getComputedStyle(aside).position !== 'absolute' || aside.childElementCount === 0) {
      aside.style.removeProperty('--push')
      continue
    }
    const main = para.querySelector<HTMLElement>(':scope > .diary-main') ?? para
    top = main.getBoundingClientRect().top
    const push = Math.max(0, Math.ceil(floor - top))
    aside.style.setProperty('--push', `${push}px`)
    aside.classList.toggle('is-pushed', push > 0)
    floor = top + push + aside.offsetHeight + NOTE_GAP
  }
  // The last streams may reach under the last paragraph: the page keeps room for them.
  const end = root.querySelector<HTMLElement>('.diary-end')
  const over = end ? Math.max(0, Math.ceil(floor - end.getBoundingClientRect().top)) : 0
  root.style.setProperty('--tail', `${over}px`)
  // A title floats under the head, however tall the head is.
  const head = root.querySelector<HTMLElement>('.diary-head')
  if (head && head.offsetHeight > 0) root.style.setProperty('--head', `${head.offsetHeight}px`)
}

type Picked = { id: string | null; from: number; to: number; words: string; top: number; left: number }

function DiaryPage({ stores, onLine }: { stores: HoursStores; onLine: (id: string) => void }) {
  const store: DiaryStore = stores.diary
  const rows = useStore(store, (s: DiaryState) => s.rows)
  const draft = useStore(store, (s: DiaryState) => s.draft)
  const all = usePad((s) => s.all)
  const start = useStore(stores.day, (s) => s.start)
  const act = store.getState()

  const paras = useMemo(() => diaryParas(rows, draft.reopened), [rows, draft.reopened])
  const groups = useMemo(() => diaryGroups(paras), [paras])
  const notes = useMemo(() => diaryNotes(rows), [rows])
  const answers = useMemo(() => diaryAnswers(paras), [paras])
  const byId = useMemo(() => new Map(paras.map((p) => [p.id, p])), [paras])
  const running = useMemo(() => runningTitle(paras), [paras])

  const logs = useMemo(() => diaryLogs(rows), [rows])
  const goal = useStore(store, (s: DiaryState) => s.goal)
  const today = dayNow().day
  const totals = useMemo(() => diaryTotals(paras, (at) => dayOf(new Date(at), start)), [paras, start])
  // The day on screen: the month in the head is its month, and its square has a frame.
  const [seen, setSeen] = useState<string | null>(null)
  const [goaling, setGoaling] = useState(false)

  const box = useRef<HTMLDivElement>(null)
  const quill = useRef<Pen | null>(null)
  const page = useRef<HTMLElement>(null)
  // The streams a narrow column shows: there a stream is shut until it is asked for.
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())
  const show = (id: string, on: boolean) => setShown((was) => { const next = new Set(was); if (on) next.add(id); else next.delete(id); return next })
  const [caret, setCaret] = useState(0)
  const [range, setRange] = useState<[number, number]>([0, 0])
  const [pickAt, setPickAt] = useState(0)
  // The "@" list was closed with Esc for the words as they were then.
  const [shut, setShut] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [titling, setTitling] = useState<string | null>(null) // a paragraph's id, or 'draft'
  const [picked, setPicked] = useState<Picked | null>(null)
  const [linking, setLinking] = useState<Picked | null>(null)
  const caretTo = useRef<number | null>(null)

  const mention = shut === draft.text ? null : atMention(draft.text, caret)
  const asked = mention ? mention.query : null
  const mentionHits = useMemo(() => (asked === null ? [] : linesFor(all, asked)), [all, asked])

  // The box is the pen's: it draws the words and says what was written. The store has the
  // paragraph, so whatever changes it from elsewhere (a line named, a paragraph taken back,
  // another tab's lock) is shown in the box again.
  const read = useCallback(() => {
    const at = quill.current?.selection() ?? null
    setCaret(at ? at[1] : 0)
    setRange(at ?? [0, 0])
  }, [])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const d = store.getState().draft
    const made = pen(el, {
      lock: (doc) => { store.getState().lockDoc(doc) },
      said: () => { const doc = made.doc; store.getState().write(doc.text, doc.styles); setPickAt(0); read() },
    })
    made.show({ text: d.text, styles: d.styles })
    quill.current = made
    const moved = () => { if (document.activeElement === el) read() }
    document.addEventListener('selectionchange', moved)
    return () => { document.removeEventListener('selectionchange', moved); made.close(); quill.current = null }
  }, [store, read])
  // A paragraph left in the box is closed by itself: asked as the screen opens, then now and then.
  useEffect(() => {
    const settle = () => { store.getState().settle() }
    settle()
    const timer = setInterval(settle, SETTLE_EVERY)
    return () => clearInterval(timer)
  }, [store])
  useLayoutEffect(() => {
    const q = quill.current
    if (!q) return
    if (q.doc.text !== draft.text || JSON.stringify(q.doc.styles) !== JSON.stringify(draft.styles)) q.show({ text: draft.text, styles: draft.styles }, caretTo.current ?? draft.text.length)
    caretTo.current = null
    read()
  }, [draft.text, draft.styles, read])

  // The day on screen is the day of the first paragraph under the head.
  useEffect(() => {
    const root = page.current
    if (!root) return
    let frame = 0
    const look = () => {
      const top = (root.querySelector('.diary-head')?.getBoundingClientRect().bottom ?? 0) + 8
      let day: string | null = null
      for (const el of root.querySelectorAll<HTMLElement>('.diary-para[data-day]')) {
        day = el.dataset.day ?? null
        if (el.getBoundingClientRect().bottom > top) break
      }
      setSeen(day)
    }
    const on = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(look) }
    look()
    document.addEventListener('scroll', on, true)
    return () => { cancelAnimationFrame(frame); document.removeEventListener('scroll', on, true) }
  }, [paras.length])

  // The sidenotes are laid again after every render, and when anything in the page changes
  // its size (a comment unfolded, the window, a font that arrived).
  useLayoutEffect(() => {
    const root = page.current
    if (root) layStreams(root)
  })
  useEffect(() => {
    const root = page.current
    if (!root || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const seen = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => layStreams(root))
    })
    seen.observe(root)
    for (const el of root.querySelectorAll('.diary-stream, .diary-main')) seen.observe(el)
    return () => { cancelAnimationFrame(frame); seen.disconnect() }
  }, [rows, draft.refs.length])

  // The screen opens on the box: writing something new comes first.
  const toBox = useCallback((smooth = false) => {
    const el = box.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.scrollIntoView?.({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
  }, [])
  // With the commit, not after it: the caret is there as soon as the box is.
  useLayoutEffect(() => { toBox() }, [toBox])

  const root = () => page.current ?? document.body
  const go = (id: string) => {
    const el = document.getElementById(`diary-${id}`)
    if (!el) return
    el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    el.classList.remove('is-flashed')
    void el.offsetWidth
    el.classList.add('is-flashed')
  }

  // Words selected in a locked paragraph: the two things to do with them.
  useEffect(() => {
    const read = () => {
      if (linking) return
      const s = selectionIn()
      if (!s) return setPicked(null)
      const row = store.getState().rows[s.id]
      if (!row) return setPicked(null)
      setPicked({ id: s.id, from: s.from, to: s.to, words: row.text.slice(s.from, s.to), top: s.rect.bottom + 6, left: Math.max(8, Math.min(s.rect.left, window.innerWidth - 260)) })
    }
    document.addEventListener('selectionchange', read)
    return () => document.removeEventListener('selectionchange', read)
  }, [store, linking])

  const pickMention = (h: SearchHit) => {
    if (!mention) return
    caretTo.current = act.mention(mention, h.parts.map((p) => p.text).join(''), h.id)
    setPickAt(0)
    quill.current?.focus()
  }

  // Link the words that were picked, in a locked paragraph or in the box, to a line.
  const linkTo = (p: Picked, line: string) => {
    if (p.id === null) act.refDraft(p.from, p.to, line)
    else act.link(p.id, p.from, p.to, line)
    setLinking(null)
    setPicked(null)
    window.getSelection()?.removeAllRanges()
    if (p.id === null) toBox()
  }
  const newItem = (p: Picked) => {
    const id = cmdDiaryItem(p.words)
    if (!id) return
    linkTo(p, id)
    showToast('Added to the Inbox, and linked.')
  }

  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return
    if (mention && mentionHits.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); return setPickAt((i) => Math.min(mentionHits.length - 1, i + 1)) }
      if (e.key === 'ArrowUp') { e.preventDefault(); return setPickAt((i) => Math.max(0, i - 1)) }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return pickMention(mentionHits[Math.min(pickAt, mentionHits.length - 1)]!) }
    }
    if (mention && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return setShut(draft.text) }
    // Nothing but spaces: nothing to lock, and a paragraph that was taken back and emptied is gone.
    if (e.key === 'Enter' && !e.shiftKey && draft.text.trim() === '') { e.preventDefault(); act.lock(); return }
    if (e.key === 'Backspace' && draft.text === '') {
      // Right after Enter the paragraph can still be taken back; else an empty box lets go
      // of what it was going to answer.
      if (act.reopen()) { e.preventDefault(); caretTo.current = store.getState().draft.text.length; return }
      if (draft.about !== null) { e.preventDefault(); act.replyTo(null) }
      return
    }
    // Enter, the lists, the styles and undo are the pen's.
    if (quill.current?.key(e.nativeEvent)) { if (e.key === 'Enter') requestAnimationFrame(() => toBox()); return }
    if (e.key === 'Escape') e.currentTarget.blur()
  }

  const draftSel = range[1] > range[0] && draft.text.slice(range[0], range[1]).trim() !== '' ? { id: null, from: range[0], to: range[1], words: draft.text.slice(range[0], range[1]), top: 0, left: 0 } : null
  const draftLines = useMemo(() => [...new Set(refLinks(draft.text, draft.refs).map((l) => l.line))], [draft.text, draft.refs])
  const replyTo = draft.about === null ? undefined : byId.get(draft.about)

  const para = (p: DiaryRow, prev: DiaryRow | undefined, group: DiaryGroup) => {
    const day = dayOf(new Date(p.at), start)
    const newDay = !prev || dayOf(new Date(prev.at), start) !== day
    const to = p.about === null ? undefined : byId.get(p.about)
    const said = notes.get(p.id) ?? []
    const back = answers.get(p.id) ?? []
    const lines = paraLines(p)
    const done = paraLogs(p, logs)
    const beside = lines.length + said.length + done.length
    return (
      <article key={p.id} id={`diary-${p.id}`} className="diary-para" data-day={day} aria-label={`Paragraph, ${clock(p.at)}`}>
        {newDay && <div className="diary-day"><span>{dayDate(day)}</span><span className="diary-day-n">{words(totals.get(day) ?? 0)}</span></div>}
        <div className="diary-main">
          {titling === p.id && (
            <TitleField
              value={p.title ?? ''}
              onDone={(title) => { act.title(p.id, title); setTitling(null) }}
              extra={group.title !== null && group.head !== p.id ? <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={() => { act.title(p.id, ''); setTitling(null) }}>No title from here</button> : undefined}
            />
          )}
          {p.about !== null && (
            <button type="button" className="diary-reply-to" disabled={!to} onClick={() => to && go(to.id)}>
              <span aria-hidden="true">↩ </span>{to ? diaryGist(to.text, 70) : 'A paragraph that is not here'}
            </button>
          )}
          <div className="diary-text" data-id={p.id}>
            {paraRuns(p).map((ln) => (
              <div key={ln.from} className={ln.kind ? `diary-line is-${ln.kind}` : 'diary-line'} data-from={ln.runs[0]?.from ?? ln.from} data-depth={ln.depth || undefined} data-n={ln.kind === 'number' ? `${ln.n}.` : undefined}>
                {ln.runs.length === 0 && <br />}
                {ln.runs.map((run) => {
                  const cls = run.styles.map((st) => `is-${st}`)
                  if (run.line === null) return <span key={run.from} data-from={run.from} className={cls.join(' ') || undefined}>{run.text}</span>
                  const line = all[run.line]
                  return (
                    <span key={run.from} data-from={run.from} role="link" tabIndex={0} className={['diary-ref', ...cls, line?.done && 'is-done', !line && 'is-gone'].filter(Boolean).join(' ')} title={line ? 'A line of your pads. Its card is beside the paragraph.' : 'A line that is not on this device'} onClick={() => { if (window.getSelection()?.isCollapsed !== false) onLine(run.line!) }} onKeyDown={(e) => { if (e.key === 'Enter') onLine(run.line!) }}>
                      {run.text}
                    </span>
                  )
                })}
              </div>
            ))}
          </div>
          <div className="diary-tools">
            <time dateTime={new Date(p.at).toISOString()}>{clock(p.at)}</time>
            <button type="button" className="link" onClick={() => { act.replyTo(p.id); toBox(true) }}>Reply</button>
            <button type="button" className="link" onClick={() => setTitling(p.id)}>Title</button>
            <button type="button" className="link" aria-label={said.length ? `Comment. ${said.length} so far` : 'Comment'} onClick={() => { show(p.id, true); setEditing(act.addNote(p.id)) }}>Comment{said.length > 0 && <span className="diary-count"> {said.length}</span>}</button>
            {beside > 0 && (
              <button type="button" className="link diary-more" aria-expanded={shown.has(p.id)} onClick={() => show(p.id, !shown.has(p.id))}>{shown.has(p.id) ? 'Hide' : streamSays(lines.length, said.length, done.length)}</button>
            )}
            {back.map((r, i) => (
              <button key={r.id} type="button" className="link diary-answer" title={diaryGist(r.text, 120)} onClick={() => go(r.id)}>{back.length === 1 ? '1 reply' : `Reply ${i + 1}`}</button>
            ))}
          </div>
        </div>
        <aside className={shown.has(p.id) ? 'diary-stream' : 'diary-stream is-shut'} aria-label="Lines and comments" data-of={diaryGist(p.text, 40)}>
          {lines.map((id) => (
            <LineCard key={id} all={all} id={id} onOpen={onLine} onUnlink={() => { for (const l of p.links) if (l.line === id) store.getState().unlink(p.id, l.from) }} />
          ))}
          {done.map((l) => (
            <p key={l.id} className="diary-log">
              <span className="diary-log-did">{logSays(l)}</span>
              {lines.length > 1 && all[l.line] && <span className="diary-log-line">{diaryGist(all[l.line]!.text, 32)}</span>}
              <time dateTime={new Date(l.at).toISOString()}>{dayOf(new Date(l.at), start) === day ? clock(l.at) : `${shortDay(dayOf(new Date(l.at), start))}, ${clock(l.at)}`}</time>
            </p>
          ))}
          {said.map((n) => (
            <Note key={n.id} note={n} editing={editing === n.id} onEdit={() => setEditing(n.id)} onSave={(text) => { act.setNote(n.id, text); setEditing((e) => (e === n.id ? null : e)) }} />
          ))}
        </aside>
      </article>
    )
  }

  return (
    <section ref={page} className="diary" aria-label="Diary">
      <div className="diary-head">
        <h2>Diary</h2>
        <span className="diary-n">
          {words((totals.get(today) ?? 0) + docWords(draft.text))} today
          {goaling ? (
            <input className="diary-goal" type="number" min={1} max={100000} defaultValue={goal} aria-label="Words a day" autoFocus onBlur={(e) => { const n = Math.round(Number(e.target.value)); if (n > 0) act.setGoal(n); setGoaling(false) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') e.currentTarget.value = String(goal); e.currentTarget.blur(); toBox() } }} />
          ) : (
            <> of <button type="button" className="link" title="Change how many words a day you are after" onClick={() => setGoaling(true)}>{goal.toLocaleString()}</button></>
          )}
        </span>
        <Month day={seen ?? today} today={today} seen={seen} totals={totals} extra={docWords(draft.text)} goal={goal} onDay={(d) => root().querySelector<HTMLElement>(`.diary-para[data-day="${d}"]`)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })} />
      </div>
      {paras.length === 0 && draft.text === '' && (
        <p className="hint diary-none">Write what is on your mind. Enter locks a paragraph: after that it can be answered and commented on, not changed, so the next thing to do is always to write on.</p>
      )}
      {groups.map((g, gi) => {
        const span = groupSpan(g)
        const flat = groups.slice(0, gi).flatMap((x) => x.paras)
        return (
          <div key={g.paras[0]!.id} className={g.title !== null ? 'diary-group is-titled' : 'diary-group'} role="group" aria-label={g.title ?? undefined}>
            {g.title !== null && (
              <header className="diary-title">
                <button type="button" title="Change the title" onClick={() => setTitling(g.head)}>{g.title}</button>
                <span className="diary-times">{clock(span.from) === clock(span.to) ? clock(span.from) : `${clock(span.from)} to ${clock(span.to)}`}, {words(g.paras.reduce((n, p) => n + paraCount(p), 0))}</span>
              </header>
            )}
            {g.paras.map((p, i) => para(p, i > 0 ? g.paras[i - 1] : flat[flat.length - 1], g))}
          </div>
        )
      })}

      <div className={draft.title ? 'diary-group is-titled is-draft' : running && draft.title === null ? 'diary-group is-titled is-draft is-running' : 'diary-group is-draft'}>
        {titling === 'draft' ? (
          <TitleField value={draft.title ?? ''} onDone={(title) => { act.titleDraft(title); setTitling(null); toBox() }} />
        ) : draft.title ? (
          <header className="diary-title">
            <button type="button" title="Change the title" onClick={() => setTitling('draft')}>{draft.title}</button>
            <button type="button" className="link" onClick={() => { act.titleDraft(null); toBox() }}>Take it off</button>
          </header>
        ) : null}
        <div className="diary-para is-draft">
          <div className="diary-main">
            {draft.about !== null && (
              <div className="diary-reply-to is-draft">
                <span><span aria-hidden="true">↩ </span>{replyTo ? diaryGist(replyTo.text, 70) : 'A paragraph that is not here'}</span>
                <button type="button" className="link" aria-label="Not a reply" onClick={() => { act.replyTo(null); toBox() }}>×</button>
              </div>
            )}
            <div
              ref={box}
              className="diary-box"
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              tabIndex={0}
              spellCheck
              aria-label="Write"
              aria-describedby="diary-how"
              aria-controls={mention ? 'diary-mention' : undefined}
              data-empty={draft.text === '' ? '' : undefined}
              data-placeholder={paras.length === 0 ? 'Write…' : 'Go on…'}
              onKeyDown={onKey}
            />
            {mention && (
              <div className="diary-pick is-mention" id="diary-mention">
                <PickList hits={mentionHits} at={Math.min(pickAt, Math.max(0, mentionHits.length - 1))} onAt={setPickAt} onPick={pickMention} empty={mention.query.trim() === '' ? 'Type a few words of a line to name it here.' : 'No line has those words.'} />
              </div>
            )}
            <div className="diary-tools is-draft">
              <span id="diary-how" className="diary-how">Enter locks it. Shift+Enter is a new line. “- ” starts a list. @ names a line.</span>
              {draftSel && !linking && (
                <>
                  <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={() => setLinking(draftSel)}>Link to a line…</button>
                  <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={() => newItem(draftSel)}>Make it an item</button>
                </>
              )}
              {!draft.title && titling !== 'draft' && <button type="button" className="link" onClick={() => setTitling('draft')}>Title</button>}
              {running && draft.title === null && <button type="button" className="link" title={`New paragraphs are under “${running.title}” until it is closed`} onClick={() => { act.titleDraft(''); toBox() }}>Close title</button>}
              {draft.title === '' && <button type="button" className="link" onClick={() => { act.titleDraft(null); toBox() }}>Keep the title</button>}
            </div>
            {linking && linking.id === null && <LinkPicker all={all} words={linking.words} onPick={(line) => linkTo(linking, line)} onClose={() => setLinking(null)} />}
          </div>
          <aside className="diary-stream" aria-label="Lines named so far">
            {draftLines.map((id) => <LineCard key={id} all={all} id={id} onOpen={onLine} />)}
          </aside>
        </div>
      </div>

      <div className="diary-end" aria-hidden="true" />

      {picked && picked.id !== null && !linking && (
        <div className="diary-selbar" role="toolbar" aria-label="The selected words" style={{ top: picked.top, left: picked.left }} onMouseDown={(e) => e.preventDefault()}>
          <button type="button" onClick={() => setLinking(picked)}>Link to a line…</button>
          <button type="button" onClick={() => newItem(picked)}>Make it an item</button>
        </div>
      )}
      {linking && linking.id !== null && (
        <div className="diary-selbar is-picking" style={{ top: linking.top, left: linking.left }}>
          <LinkPicker all={all} words={linking.words} onPick={(line) => linkTo(linking, line)} onClose={() => setLinking(null)} />
        </div>
      )}
    </section>
  )
}

// The rows are the hours' (one local store, one sync): the page waits for them to open.
export function Diary({ onLine }: { onLine: (id: string) => void }) {
  const [stores, setStores] = useState<HoursStores | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let on = true
    openHours().then((s) => { if (on) setStores(s) }, () => { if (on) setFailed(true) })
    return () => { on = false }
  }, [])
  if (failed) return <section className="diary" aria-label="Diary"><p className="hint">The diary could not be opened on this device.</p></section>
  if (!stores) return <section className="diary" aria-label="Diary"><p className="hint" aria-busy="true">Opening your diary…</p></section>
  return <DiaryPage stores={stores} onLine={onLine} />
}
