// Suggestions (PLAN.md, "Suggestions"): Claude reads some of the lines and suggests what to
// do with them (a place, a day, a reminder, a next step, a question worth answering), and
// each suggestion is approved or dismissed, or refined by talking back. Asked for by hand
// (Sort's Suggest link, Settings > Suggestions…) or once a day for the Inbox, when the
// device's setting is on.
//
// The device writes the lines down as an outline, each under a short name (L1, L2…), with
// the places a line can go (P0, P1…), and sends that to the `suggest` function, which asks
// Claude (supabase/functions/suggest; its shape.ts has what is said to Claude and the wire's
// shapes, repeated here). Nothing is changed until a suggestion is approved, and an
// approval is an edit this device makes, one undo step, synced like any other: the server
// writes no line. What was suggested is kept on the device (its meta), never synced.
import { create } from 'zustand'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  boomerang, buildIndex, childrenOf, insertAt, isLive, isPadNode, isPlace, moveToPlace, remove, scopePad, setDone, setSlot, setState, setText,
  type OpCtx, type Place, type Rows,
} from '@hissypad/core'
import { applyAll, dayNow, getLocalStore, slotWords, usePad } from './store'
import { stopEditing } from './selection'
import { ensureLine, MAIN_PAD_NAME, padName, placeList } from './pads'
import { padOf } from './lists'
import { sortQueue, sortRows, sortScopeName } from './sort'
import { blocked } from './floor'
import { reportError } from './report'

// ---- the wire (supabase/functions/suggest/shape.ts) ---------------------------------------

export const SUGGEST_KINDS = ['think', 'add', 'move', 'schedule', 'later', 'done', 'cancel', 'archive', 'edit'] as const
export type SuggestKind = typeof SUGGEST_KINDS[number]

export interface Suggestion {
  kind: SuggestKind
  title: string
  why: string
  lines: string[]  // the outline's names: L3
  pad: string      // a place's name: P2
  day: string      // YYYY-MM-DD
  text: string
  texts: string[]
}
export type SuggestState = 'open' | 'approved' | 'dismissed'
export interface SuggestItem extends Suggestion { state: SuggestState }
export interface SuggestSaid { who: 'me' | 'claude'; text: string }

// ---- what is sent -------------------------------------------------------------------------

export const SUGGEST_MAX_LINES = 400   // lines of an outline, sub items counted
export const SUGGEST_MAX_DEPTH = 3     // levels under a top-level line
const LINE_CUT = 300                   // characters of one line's words
// Characters of the outline and of the list of places: under what the function takes
// (MAX_OUTLINE and MAX_PADS in its shape.ts, which a test holds these to), so a long pad is
// cut here, and said to be, and never refused there.
export const SUGGEST_MAX_CHARS = 56_000
export const SUGGEST_MAX_PAD_CHARS = 7_500

export interface SuggestOutline {
  lines: string                      // the outline
  pads: string                       // the places
  refs: Record<string, string>       // L3 -> a row's id
  places: Record<string, Place>      // P2 -> a place
  shown: number                      // top-level lines in the outline
  left: number                       // top-level lines that did not fit
}

const cut = (s: string): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > LINE_CUT ? `${one.slice(0, LINE_CUT - 1)}…` : one
}

// The lines `ids` (top-level lines of what is being looked at) and what is under each, as
// text Claude reads: a name, the words, then where the line is and what it has in brackets.
// Templates, pads' own rows and blank lines are left out; so is everything past
// the caps, and `left` says how many top-level lines that was (the screen says so too).
export function suggestOutline(all: Rows, ids: readonly string[]): SuggestOutline {
  const index = buildIndex(all)
  const refs: Record<string, string> = {}
  const out: string[] = []
  let n = 0
  let size = 0
  let shown = 0
  const full = () => n >= SUGGEST_MAX_LINES || size >= SUGGEST_MAX_CHARS
  const fits = (r: Rows[string] | undefined): r is Rows[string] => isLive(r) && !r.repeat && !isPadNode(r)
  const say = (r: Rows[string], depth: number, top: boolean) => {
    const name = `L${++n}`
    refs[name] = r.id
    const has: string[] = []
    if (top) has.push(`in ${padName(all, padOf(all, r.id))}`)
    if (r.header) has.push('a heading')
    if (r.done) has.push(r.cancelled ? 'cancelled' : 'done')
    else if (r.doing) has.push('being done')
    if (r.slot) has.push(`scheduled ${slotWords(r.slot)}`)
    if (r.due) has.push(`in Later until ${r.due}`)
    const line = `${'  '.repeat(depth)}${name} ${cut(r.text) || '(no words)'}${has.length ? ` [${has.join('; ')}]` : ''}`
    out.push(line)
    size += line.length + 1
    if (depth >= SUGGEST_MAX_DEPTH) return
    for (const c of childrenOf(index, r.id)) {
      if (full()) return
      if (fits(c) && (c.text.trim() !== '' || childrenOf(index, c.id).length > 0)) say(c, depth + 1, false)
    }
  }
  const tops = ids.map((id) => all[id]).filter(fits)
  for (const r of tops) {
    if (full()) break
    say(r, 0, true)
    shown++
  }
  const places: Record<string, Place> = {}
  const pads: string[] = []
  let padSize = 0
  placeList(all).forEach((p, i) => {
    const line = `P${i} ${cut(p.label)}`
    if (padSize + line.length + 1 > SUGGEST_MAX_PAD_CHARS) return
    padSize += line.length + 1
    places[`P${i}`] = { padId: p.padId, subId: p.subId }
    pads.push(line)
  })
  return { lines: out.join('\n'), pads: pads.join('\n'), refs, places, shown, left: tops.length - shown }
}

// What there is to look at: what Sort would deal of what it is open on ('sort'), or of the
// Inbox ('inbox': its loose lines, the ones with no day, hour or reminder).
export function suggestSource(where: 'sort' | 'inbox'): { ids: string[]; scope: string } {
  if (where === 'sort') return { ids: sortQueue(sortRows()), scope: sortScopeName() }
  const { all } = usePad.getState()
  const { day } = dayNow()
  const rows = scopePad(all, null, false, day)
  const index = buildIndex(rows)
  const ids = childrenOf(index, null)
    .filter((r) => !r.pad && !r.done && !r.pinned && !r.slot && !r.repeat && (r.text.trim() !== '' || childrenOf(index, r.id).length > 0))
    .map((r) => r.id)
  return { ids, scope: MAIN_PAD_NAME }
}

// ---- reading an answer --------------------------------------------------------------------

const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [])

// A suggestion as this device can carry it out, or null when it cannot: a name the outline
// did not have, a line that is gone since, a day that has passed, nothing to do.
export interface Resolved { kind: SuggestKind; ids: string[]; place: Place | null; day: string; text: string; texts: string[] }

export function resolveSuggestion(all: Rows, s: Suggestion, refs: Record<string, string>, places: Record<string, Place>, today: string): Resolved | null {
  const ids = [...new Set(s.lines.map((l) => refs[l]).filter((id): id is string => typeof id === 'string'))]
    .filter((id) => { const r = all[id]; return isLive(r) && !r.repeat && !isPadNode(r) })
  // Every line it names has to be there still: half of a suggestion is not what was approved.
  if (ids.length !== new Set(s.lines).size) return null
  const named = s.pad ? places[s.pad] : undefined
  const place = named && isPlace(all, named) ? named : null
  if (s.pad && !place) return null
  const day = isDay(s.day) && s.day >= today ? s.day : ''
  const base = { kind: s.kind, ids, place, day, text: s.text.trim(), texts: s.texts.map((t) => t.trim()).filter(Boolean) }
  switch (s.kind) {
    case 'think': return s.title.trim() ? { ...base, text: s.title.trim() } : null
    case 'add': return base.texts.length ? base : null
    case 'move': return ids.length && place ? base : null
    case 'schedule': case 'later': return ids.length && day ? base : null
    case 'done': case 'cancel': case 'archive': return ids.length ? base : null
    case 'edit': return ids.length === 1 && base.text ? base : null
  }
}

// What the server answered, with the suggestions this device cannot carry out left out.
export function readSuggestions(answer: unknown, all: Rows, refs: Record<string, string>, places: Record<string, Place>, today: string): { note: string; items: SuggestItem[] } | null {
  if (typeof answer !== 'object' || answer === null) return null
  const o = answer as { note?: unknown; suggestions?: unknown }
  if (!Array.isArray(o.suggestions)) return null
  const items: SuggestItem[] = []
  for (const v of o.suggestions) {
    if (typeof v !== 'object' || v === null) continue
    const x = v as Record<string, unknown>
    const kind = SUGGEST_KINDS.find((k) => k === x.kind)
    if (!kind || typeof x.title !== 'string' || !x.title.trim()) continue
    const s: Suggestion = {
      kind, title: x.title.trim(), why: typeof x.why === 'string' ? x.why.trim() : '',
      lines: strings(x.lines), pad: typeof x.pad === 'string' ? x.pad.trim() : '',
      day: isDay(x.day) ? x.day : '', text: typeof x.text === 'string' ? x.text : '', texts: strings(x.texts),
    }
    if (resolveSuggestion(all, s, refs, places, today)) items.push({ ...s, state: 'open' })
  }
  return { note: typeof o.note === 'string' ? o.note.trim() : '', items }
}

// ---- carrying one out ---------------------------------------------------------------------

// The edit an approved suggestion is, on the whole table.
export function applySuggestion(all: Rows, ctx: OpCtx, r: Resolved, today: string): Rows {
  const under = (rows: Rows, parentId: string | null, texts: readonly string[], atEnd: boolean): { rows: Rows; made: string[] } => {
    let out = rows
    const made: string[] = []
    let afterId = atEnd ? childrenOf(buildIndex(out), parentId).at(-1)?.id ?? null : null
    for (const t of texts) {
      const res = insertAt(out, ctx, { parentId, afterId }, t)
      out = res.rows
      afterId = res.newId
      made.push(res.newId)
    }
    // Lines added under a folded line would be out of sight in its pad: open it.
    const p = parentId === null ? undefined : out[parentId]
    if (p?.collapsed) out = { ...out, [p.id]: { ...p, collapsed: false, updatedAt: ctx.now() } }
    return { rows: out, made }
  }
  const first = r.ids[0]
  switch (r.kind) {
    case 'think':
      return under(all, first ?? null, [r.text], first !== undefined).rows
    case 'add': {
      const res = first !== undefined ? under(all, first, r.texts, true) : under(all, r.place?.subId ?? r.place?.padId ?? null, r.texts, false)
      return r.day ? setSlot(res.rows, ctx, res.made, r.day) : res.rows
    }
    case 'move': return r.place ? moveToPlace(all, ctx, r.ids, r.place) : all
    // (Each takes the other off the line: scheduled or in Later, never both.)
    case 'schedule': return setSlot(all, ctx, r.ids, r.day)
    case 'later': return boomerang(all, ctx, r.ids, r.day, today)
    case 'done': return setDone(all, ctx, r.ids, true)
    case 'cancel': return setState(all, ctx, r.ids, 'cancelled')
    case 'archive': return remove(all, ctx, r.ids)
    case 'edit': return first !== undefined ? setText(all, ctx, first, r.text) : all
  }
}

// What approving one will do, in words, for its button's title.
export const SUGGEST_DOES: Record<SuggestKind, string> = {
  think: 'Add as a note', add: 'Add', move: 'Move', schedule: 'Schedule', later: 'Send to Later',
  done: 'Mark done', cancel: 'Mark cancelled', archive: 'Archive', edit: 'Change the words',
}

// ---- the store ----------------------------------------------------------------------------

export type SuggestStatus = 'idle' | 'asking' | 'ready' | 'failed'
export interface SuggestStore {
  status: SuggestStatus
  error: string                      // what went wrong, when failed
  scope: string                      // what was looked at: "Inbox", a pad's name
  day: string                        // the day it was asked on
  note: string
  items: SuggestItem[]
  said: SuggestSaid[]
  outline: SuggestOutline | null     // what Claude was shown, for a refinement and for the names
  fresh: boolean                     // the day's own run, not looked at yet
  daily: boolean                     // this device asks once a day by itself
  left: number | null                // asks left today, as the server last said
}

const EMPTY: SuggestStore = { status: 'idle', error: '', scope: '', day: '', note: '', items: [], said: [], outline: null, fresh: false, daily: false, left: null }
export const useSuggest = create<SuggestStore>(() => ({ ...EMPTY }))

const KEY = 'suggest'          // what was last suggested
const DAILY_KEY = 'suggest.daily'
const DAILY_DAY = 'suggest.day' // the day of the last run the device made by itself

function keep() {
  const s = useSuggest.getState()
  const kept = s.status === 'ready' ? { scope: s.scope, day: s.day, note: s.note, items: s.items, said: s.said, outline: s.outline, fresh: s.fresh } : null
  void getLocalStore().setMeta(KEY, kept ? JSON.stringify(kept) : '').catch(() => {})
}

// What this device kept: the last suggestions and whether it asks by itself.
export async function loadSuggest(): Promise<void> {
  const local = getLocalStore()
  const [raw, daily] = await Promise.all([local.getMeta(KEY).catch(() => null), local.getMeta(DAILY_KEY).catch(() => null)])
  let kept: Partial<SuggestStore> = {}
  try {
    const v = raw ? JSON.parse(raw) as Partial<SuggestStore> | null : null
    if (v && typeof v === 'object' && Array.isArray(v.items) && v.outline && typeof v.outline === 'object') {
      kept = { status: 'ready', scope: String(v.scope ?? ''), day: String(v.day ?? ''), note: String(v.note ?? ''), items: v.items, said: Array.isArray(v.said) ? v.said : [], outline: v.outline, fresh: v.fresh === true }
    }
  } catch { /* a bad value reads as nothing kept */ }
  // (An ask made while this was read is not written over.)
  if (useSuggest.getState().status === 'idle') useSuggest.setState({ ...EMPTY, ...kept, daily: daily === '1' })
  else useSuggest.setState({ daily: daily === '1' })
}

export function setSuggestDaily(on: boolean) {
  useSuggest.setState({ daily: on })
  void getLocalStore().setMeta(DAILY_KEY, on ? '1' : '').catch(() => {})
}

// The suggestions were looked at: the day's run is no longer new.
export function suggestSeen() {
  if (!useSuggest.getState().fresh) return
  useSuggest.setState({ fresh: false })
  keep()
}

// How many are still to be decided.
export const suggestOpen = (s: SuggestStore = useSuggest.getState()): number => s.items.filter((i) => i.state === 'open').length

// The lines a suggestion names, as they read now, for its card.
export function suggestLines(s: Suggestion, outline: SuggestOutline | null = useSuggest.getState().outline, all: Rows = usePad.getState().all): string[] {
  return s.lines.flatMap((l) => {
    const r = outline ? all[outline.refs[l] ?? ''] : undefined
    return r ? [r.text.trim() || 'Empty line'] : []
  })
}

// Where and when a suggestion points, in words, for its card: "to Cooking", "on Dec 27".
export function suggestTarget(s: Suggestion, outline: SuggestOutline | null = useSuggest.getState().outline, all: Rows = usePad.getState().all): string {
  const out: string[] = []
  const place = s.pad && outline ? outline.places[s.pad] : undefined
  if (place && (s.kind === 'move' || (s.kind === 'add' && s.lines.length === 0))) {
    out.push(`to ${placeList(all).find((p) => p.padId === place.padId && p.subId === place.subId)?.label ?? 'a pad'}`)
  }
  if (s.day && (s.kind === 'schedule' || s.kind === 'add')) out.push(`for ${slotWords(s.day)}`)
  if (s.day && s.kind === 'later') out.push(`until ${slotWords(s.day)}`)
  return out.join(', ')
}

// ---- asking -------------------------------------------------------------------------------

type Client = Pick<SupabaseClient, 'functions'>

export const SUGGEST_SIGN_IN = 'Sign in to get suggestions: Claude reads your lines through your account.'
export const SUGGEST_NOTHING = 'There is nothing loose to look at here.'
const OFFLINE = 'Could not reach Claude. Are you online?'

// The function's own words when it turned the ask away (a cap, a lapsed account, not set up).
async function refusal(error: unknown): Promise<{ error: string; left?: number } | null> {
  const res = (error as { context?: unknown } | null)?.context
  if (!res || typeof (res as Response).json !== 'function') return null
  try {
    const body = await (res as Response).json() as { error?: unknown; left?: unknown }
    return typeof body?.error === 'string' ? { error: body.error, ...(typeof body.left === 'number' ? { left: body.left } : {}) } : null
  } catch { return null }
}

async function ask(client: Client, outline: SuggestOutline, scope: string, said: SuggestSaid[], last: SuggestItem[]): Promise<{ note: string; items: SuggestItem[]; left: number | null } | { error: string; left?: number }> {
  const { all } = usePad.getState()
  const today = dayNow().day
  try {
    const { data, error } = await client.functions.invoke('suggest', {
      method: 'POST',
      body: { lines: outline.lines, pads: outline.pads, today, scope, left: outline.left, said, last },
    })
    if (error) return (await refusal(error)) ?? { error: OFFLINE }
    const read = readSuggestions(data, all, outline.refs, outline.places, today)
    if (!read) return { error: 'Claude could not answer just now. Try again in a moment.' }
    const left = (data as { left?: unknown } | null)?.left
    return { ...read, left: typeof left === 'number' ? left : null }
  } catch (e) {
    reportError(e, 'suggest')
    return { error: OFFLINE }
  }
}

// Ask for suggestions about what `where` holds. `daily` is the device's own run of the day:
// its answer is marked new, and a failure leaves what was there.
export async function cmdSuggest(client: Client | null, where: 'sort' | 'inbox' = 'inbox', daily = false): Promise<SuggestStatus> {
  const before = useSuggest.getState()
  if (before.status === 'asking') return 'asking'
  const fail = (error: string): SuggestStatus => {
    if (!daily) useSuggest.setState({ status: 'failed', error })
    return 'failed'
  }
  if (!client || usePad.getState().session === null) return fail(SUGGEST_SIGN_IN)
  const { ids, scope } = suggestSource(where)
  const outline = suggestOutline(usePad.getState().all, ids)
  if (outline.shown === 0) return fail(SUGGEST_NOTHING)
  if (!daily) useSuggest.setState({ ...EMPTY, daily: before.daily, left: before.left, status: 'asking', scope })
  const got = await ask(client, outline, scope, [], [])
  if ('error' in got) {
    if (!daily) useSuggest.setState({ status: 'failed', error: got.error, ...(got.left !== undefined ? { left: got.left } : {}) })
    return 'failed'
  }
  useSuggest.setState({ status: 'ready', error: '', scope, day: dayNow().day, note: got.note, items: got.items, said: [], outline, fresh: daily, left: got.left })
  keep()
  return 'ready'
}

// Say something back: Claude answers in the chat and gives the suggestions again as they
// should now stand. The approved and dismissed ones stay listed as they are.
export async function cmdSuggestSay(client: Client | null, text: string): Promise<SuggestStatus> {
  const s = useSuggest.getState()
  const words = text.trim()
  if (!words || s.status !== 'ready' || !s.outline) return s.status
  if (!client || usePad.getState().session === null) {
    useSuggest.setState({ error: SUGGEST_SIGN_IN })
    return s.status
  }
  // The chat starts with what Claude first made of the lines.
  const soFar: SuggestSaid[] = s.said.length === 0 && s.note ? [{ who: 'claude', text: s.note }] : s.said
  const said: SuggestSaid[] = [...soFar, { who: 'me', text: words }]
  useSuggest.setState({ status: 'asking', said, error: '' })
  const got = await ask(client, s.outline, s.scope, said, s.items)
  if ('error' in got) {
    // The words stay in the chat, so they can be sent again as they are.
    useSuggest.setState({ status: 'ready', error: got.error, ...(got.left !== undefined ? { left: got.left } : {}) })
    return 'ready'
  }
  const settled = s.items.filter((i) => i.state !== 'open')
  useSuggest.setState({
    status: 'ready', error: '', note: got.note, left: got.left,
    items: [...got.items, ...settled],
    said: got.note ? [...said, { who: 'claude', text: got.note }] : said,
  })
  keep()
  return 'ready'
}

// Approve one: its edit, as one undo step. False when it can no longer be done (its line
// was changed or removed since), and it is then set aside as dismissed.
export function cmdSuggestApprove(index: number): boolean {
  const s = useSuggest.getState()
  const item = s.items[index]
  if (!item || item.state !== 'open' || !s.outline || blocked()) return false
  const today = dayNow().day
  const resolved = resolveSuggestion(usePad.getState().all, item, s.outline.refs, s.outline.places, today)
  const set = (state: SuggestState) => {
    useSuggest.setState({ items: useSuggest.getState().items.map((i, n) => (n === index ? { ...i, state } : i)) })
    keep()
  }
  if (!resolved) {
    set('dismissed')
    return false
  }
  stopEditing()
  const before = usePad.getState().all
  const after = applyAll((all, ctx) => applySuggestion(all, ctx, resolved, today), { label: `cmdSuggestApprove:${item.kind}` })
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  ensureLine() // the last line may have just left the pad
  set('approved')
  return after !== before
}

export function cmdSuggestDismiss(index: number) {
  const s = useSuggest.getState()
  if (s.items[index]?.state !== 'open') return
  useSuggest.setState({ items: s.items.map((i, n) => (n === index ? { ...i, state: 'dismissed' } : i)) })
  keep()
}

// Forget what was suggested.
export function cmdSuggestClear() {
  const { daily, left } = useSuggest.getState()
  useSuggest.setState({ ...EMPTY, daily, left })
  keep()
}

// The device's own run: once a day, for the Inbox, when its setting is on and an account is
// signed in. Called when the app starts and comes back to the front. Answers whether it
// has new suggestions to say.
export async function cmdSuggestDaily(client: Client | null): Promise<boolean> {
  const s = useSuggest.getState()
  const { session, joining } = usePad.getState()
  if (!s.daily || !client || session === null || joining || blocked() || s.status === 'asking') return false
  const today = dayNow().day
  const local = getLocalStore()
  if ((await local.getMeta(DAILY_DAY).catch(() => today)) === today) return false
  // Marked before it is asked: a run that fails is not tried again all day.
  await local.setMeta(DAILY_DAY, today).catch(() => {})
  return (await cmdSuggest(client, 'inbox', true)) === 'ready' && suggestOpen() > 0
}
