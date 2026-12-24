// The app's side of everything that lives outside it on Apple devices (the home-screen
// widgets, Siri, the watch), without the phone: what they are given to draw (a snapshot
// of every pad's top lines) and what happens to what is done there (a queue of actions,
// applied the next time the app is in front). The widget is a
// separate process that cannot run this code, so the two only ever exchange these two
// JSON values through shared storage (apps/mobile/src/widget.ts writes and reads them,
// targets/widget/*.swift is the other end).
import {
  lookKey,
  buildIndex, childrenOf, countLines, shortLinks, padLines, descendantIds, insertAt, isBlank, isLive, isPadNode, setDone, setState, slotHours, slotKey,
  slotTops, stateOf, todayKey, dayKey, dayPlace, daySlot, nightSlot, parseSlot, scopeSlot, setSlot,
  type LineState, type NodeRow, type PadId, type Rows, type TreeIndex,
} from '@hissypad/core'
import { applyAll, dayNow, openPad, openToday, revealRow, setSortMode, todayShown, unfoldFor, usePad, zoomTo } from './store'
import { select, stopEditing } from './selection'
import { cmdOpenHit } from './search'
import { MAIN_PAD_NAME, padList } from './pads'
import { padOf } from './lists'
import { sendToTarget, sortTarget, useSort, type SortChoice } from './sort'
import { log } from './log'

// The root level's key in the snapshot, the Inbox (every other pad is keyed by its row id).
export const WIDGET_MAIN = 'main'
// Today in a snapshot: it is a view, not a pad, so it has a key of its own.
export const WIDGET_TODAY = 'today'
// The hour the clock is in: not in the snapshot's pads, only a place the Current hour
// widget's + adds to.
export const WIDGET_HOUR = 'hour'
export const WIDGET_INBOX_NAME = MAIN_PAD_NAME
const MAX_ITEMS = 25 // open lines per pad: the widget shows a handful; the watch lists them all
const MAX_LINES = 50 // lines per pad, the crossed-out ones among them included
const MAX_TEXT = 140
const MAX_HOUR_ITEMS = 30 // an hour's lines and what is under them
const MAX_DEPTH = 4 // how far the widget indents
const HOURS_AHEAD = 7 * 24 // the app may not run for days: the widget keeps turning the hour

export interface WidgetItem {
  id: string
  text: string // first line, cut to a length a widget can show
  subs: number // how many lines are under it, blank ones not counted
  state?: 'doing' | 'done' // left out for an open line
  depth?: number // in an hour: how far under one of the hour's lines; left out for the line itself
}

export interface WidgetPad {
  id: string // WIDGET_MAIN or a pad's row id
  name: string
  count: number // open top-level lines in the pad, which may be more than `items` holds
  // The pad's top-level lines as the pad reads, the crossed-out ones still in place (Kevin,
  // 2026-11-25: a line marked done stays on the widget). The watch and the Inbox widget's
  // top line take the open ones.
  items: WidgetItem[]
}

// A category as a widget can draw it: the widget has no palette of its own.
export interface WidgetCategory {
  label: string
  icon: string // one emoji, or ''
  light: string // its color, as hex, per scheme
  dark: string
}

// One hour of a day: the lines put in it, each followed by what is under it.
export interface WidgetHour {
  items: WidgetItem[]
  category?: WidgetCategory // the category of the hour's first line, if it has one
}

export interface WidgetSnapshot {
  v: 1
  pads: WidgetPad[]
  inbox: string // the pad a widget shows until one is picked: the Inbox, WIDGET_MAIN
  left: string  // where the left button sends a line, by name
  right: string // where the right and up buttons send it
  // The hours from this one on that have lines, by slot key ('YYYY-MM-DDTHH', device local
  // time). The widget picks the one the clock is in.
  hours: Record<string, WidgetHour>
  // The hour the day starts at, for what gives a line a day outside the app (Siri).
  start: number
}

// What the app knows that the rows do not say.
export interface WidgetExtras {
  now?: Date
  category?: (id: string) => WidgetCategory | undefined
}

// A button pressed on the widget, or a line added from outside the app (Siri, Shortcuts).
export type WidgetAction =
  | { dir: 'left' | 'right' | 'up'; id: string } // send the line `id`
  | { dir: 'done'; id: string } // cross the line out where it is (the watch)
  | { dir: 'state'; id: string; state: LineState } // a bullet tapped on a widget: open, doing or done
  // A new line, with the id it was given. `at` and `rank` come from a watch that syncs by
  // itself: the row it sends to the server (its updated_at in ms, its rank). `slot` and
  // `done` come from Siri when it was told a time (native/AppShortcuts.swift): the slot as
  // it was worked out when the line was said, and whether that time was over by then.
  | { dir: 'add'; id: string; pad: string; text: string; at?: number; rank?: string; slot?: string; done?: boolean }

// The key that means "the Inbox", from before the Inbox was the root level: the same as
// WIDGET_MAIN now. Siri and older widgets still send it.
export const WIDGET_INBOX = 'inbox'

const padKey = (id: PadId) => id ?? WIDGET_MAIN
const fromKey = (key: string): PadId => (key === WIDGET_MAIN ? null : key)

// What the widget draws from. Per pad: its open top-level lines, top first, without
// crossed-out lines and blank spacers (the same rule as the Sort queue).
export function widgetSnapshot(
  all: Rows = usePad.getState().all,
  choice: { left: SortChoice; right: SortChoice } = useSort.getState(),
  extras: WidgetExtras = {},
): WidgetSnapshot {
  const index = buildIndex(all)
  const item = (r: NodeRow, depth = 0): WidgetItem => {
    // Its links cut to their hosts, as the apps draw them (core's shortLinks).
    const line = shortLinks(r.text.split('\n')[0]!.trim())
    // The widgets know three states: a cancelled line is drawn done there.
    const s = stateOf(r)
    const state = s === 'cancelled' ? 'done' : s
    return {
      id: r.id,
      text: line.length > MAX_TEXT ? line.slice(0, MAX_TEXT - 1) + '…' : line,
      subs: countLines(descendantIds(index, r.id).map((d) => all[d])),
      ...(state === 'open' ? null : { state }),
      ...(depth > 0 ? { depth } : null),
    }
  }
  const { day, start } = dayNow()
  // The Inbox leaves out what Today holds, as its view in the app does (hideScheduled):
  // a line with a day or an hour is Today's to list.
  const held = (r: NodeRow) => dayPlace(r, { day, start, part: null }) !== null
  const pad = (id: PadId, name: string): WidgetPad => {
    const lines = id === null ? padLines(index, id, false, day).filter((r) => !held(r)) : padLines(index, id, false, day)
    const items: WidgetItem[] = []
    let open = 0
    for (const r of lines) {
      if (items.length >= MAX_LINES || open >= MAX_ITEMS) break
      if (!r.done) open++
      items.push(item(r))
    }
    return { id: padKey(id), name, count: lines.filter((r) => !r.done).length, items }
  }
  // Today is the lines given to the day, from every pad (its own first, then the ones with
  // an hour), as the Today tab lists them: never the Inbox's lines.
  const today = (): WidgetPad => {
    const view = scopeSlot(all, dayKey(day, start))
    const lines = Object.values(view.rows)
      .filter((r) => r.parentId === null && !view.archived.has(r.id) && !r.divider && !['upcoming', 'recurring'].includes(dayPlace(r, { day, start, part: null })?.part ?? '') && (!isBlank(r) || childrenOf(index, r.id).length > 0))
      .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
    const items: WidgetItem[] = []
    let open = 0
    for (const r of lines) {
      if (items.length >= MAX_LINES || open >= MAX_ITEMS) break
      if (!r.done) open++
      items.push(item(r))
    }
    return { id: WIDGET_TODAY, name: 'Today', count: lines.filter((r) => !r.done).length, items }
  }
  // The pads in tab order: Today, Inbox (the root), then the others.
  return {
    v: 1,
    pads: padList(all).filter((p) => p.fixed !== 'Later').map((p) => (p.fixed === 'Today' ? today() : pad(p.id, p.name))),
    inbox: WIDGET_MAIN,
    left: sortTarget(all, 'left', choice.left).name,
    right: sortTarget(all, 'right', choice.right).name,
    hours: widgetHours(all, index, item, extras),
    start,
  }
}

// The hour a moment is in, as a slot key.
export function widgetHourKey(now: Date = new Date()): string {
  return slotKey(todayKey(now), now.getHours())
}

// Each hour from this one on that has lines: the lines put in it (in the hour's own order,
// slotTops), each followed by what is under it as the pad shows it (nothing under a
// collapsed line, no blank lines). Crossed-out lines stay. No summary and no flags: the
// widget is about the lines.
function widgetHours(all: Rows, index: TreeIndex, item: (r: NodeRow, depth?: number) => WidgetItem, extras: WidgetExtras): Record<string, WidgetHour> {
  const now = extras.now ?? new Date()
  const from = widgetHourKey(now)
  const to = widgetHourKey(new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + HOURS_AHEAD))
  const keys = new Set<string>()
  for (const id in all) {
    const r = all[id]!
    if (r.slot === null || !isLive(r) || r.pad) continue
    for (const key of slotHours(r.slot)) if (key >= from && key <= to) keys.add(key)
  }
  const out: Record<string, WidgetHour> = {}
  for (const key of [...keys].sort()) {
    const tops = slotTops(all, key).filter((r) => isLive(r))
    if (tops.length === 0) continue
    const items: WidgetItem[] = []
    const take = (r: NodeRow, depth: number) => {
      if (items.length >= MAX_HOUR_ITEMS) return
      items.push(item(r, Math.min(depth, MAX_DEPTH)))
      if (r.collapsed) return
      for (const child of childrenOf(index, r.id)) if (!isBlank(child) || childrenOf(index, child.id).length > 0) take(child, depth + 1)
    }
    for (const top of tops) take(top, 0)
    const topKey = lookKey(all, tops[0]!.id)
    const category = topKey ? extras.category?.(topKey) : undefined
    out[key] = category ? { items, category } : { items }
  }
  return out
}

// A slot as something outside the app may hand one over: a day, a night or one hour.
const oneSlot = (slot: string) => daySlot(slot) !== null || nightSlot(slot) !== null || parseSlot(slot)?.hours === 1

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Apply what happened outside the app since it was last in front, oldest first: buttons
// pressed on the widget, lines added through Siri. Each is one undo step. A line that is
// gone, a press repeated, or anything malformed is skipped. Returns how many were applied.
export function cmdWidgetActions(actions: readonly WidgetAction[]): number {
  let n = 0
  for (const a of actions) {
    if (!a || typeof a.id !== 'string') continue
    const { all } = usePad.getState()
    if (a.dir === 'add') {
      // The id was made outside the app so the widget could show the line at once; use it
      // only if it is a real, unused uuid.
      const id = UUID.test(a.id) && !all[a.id] ? a.id : undefined
      if (typeof a.text !== 'string' || (UUID.test(a.id) && all[a.id])) continue
      const made = id && typeof a.at === 'number' && Number.isFinite(a.at) && typeof a.rank === 'string' && a.rank ? { at: a.at, rank: a.rank } : undefined
      const when = typeof a.slot === 'string' && oneSlot(a.slot) ? { slot: a.slot, done: a.done === true } : undefined
      if (cmdAddToPad(typeof a.pad === 'string' ? a.pad : WIDGET_INBOX, a.text, id, when ? undefined : made, when)) n++
      continue
    }
    if (a.dir === 'done') {
      if (!isLive(all[a.id]) || all[a.id]!.done) continue
      const { id } = a
      applyAll((rows, ctx) => setDone(rows, ctx, [id], true), { label: 'widget:done' })
      n++
      continue
    }
    if (a.dir === 'state') {
      const { id, state } = a
      if (!isLive(all[id]) || !['open', 'doing', 'done'].includes(state) || stateOf(all[id]!) === state) continue
      applyAll((rows, ctx) => setState(rows, ctx, [id], state), { label: `widget:${state}` })
      n++
      continue
    }
    if (!isLive(all[a.id]) || !['left', 'right', 'up'].includes(a.dir)) continue
    const here = padOf(all, a.id)
    const target = sortTarget(all, a.dir === 'left' ? 'left' : 'right')
    // Already where it was sent, and nothing else to do: a second press of the same button.
    if (target.act === 'pad' && target.subId === null && target.padId === here && (a.dir !== 'up' || all[a.id]!.done)) continue
    const { id, dir } = a
    // A press that changes nothing (the line is given to today already, or out already) is not counted.
    const before = usePad.getState().all
    applyAll((rows, ctx) => sendToTarget(rows, ctx, id, dir, target, here).rows, { label: `widget:${dir}` })
    if (usePad.getState().all !== before) n++
  }
  if (n) log('widget:actions', { n, of: actions.length })
  return n
}

// A new line at the top of a pad: the widget's + (which opens the app to type it), the
// home-screen Add button, Siri. `key` is a snapshot pad id; WIDGET_MAIN, WIDGET_INBOX and a
// pad that is gone all mean the Inbox (the root). `id` fixes the new row's id. Returns the
// new line's id, or '' for blank text.
// `made` is for a line the watch also sends to the server itself: the row is written as the
// watch made it, with its rank and its stamp, not as a newer one. So the two are the same
// write, whichever reaches the server first, and anything done to the line since (which
// this device may not have pulled yet) is the newer write and wins. Not for a pad that is
// gone, where the line lands somewhere the watch did not put it.
// `when` is for a line Siri was told a time for: the line goes to the pad `key` names (time
// and pad are two things) with that slot, and is done as it is made when the time was over
// by then (the past is for what was done).
export function cmdAddToPad(key: string, text: string, id?: string, made?: { at: number; rank: string }, when?: { slot: string; done?: boolean }): string {
  const clean = text.trim()
  if (!clean) return ''
  let newId = ''
  applyAll((all, ctx) => {
    // Today's + makes a line of the Inbox given to the day, the Current hour's one given
    // to the hour it is now: the first of the Inbox's lines, so the first of the hour's.
    const slot = when ? when.slot : key === WIDGET_TODAY ? dayNow().day : key === WIDGET_HOUR ? widgetHourKey() : null
    const wanted = key === WIDGET_TODAY || key === WIDGET_HOUR ? null : fromKey(key)
    const padId = wanted !== null && isPadNode(all[wanted]) ? wanted : null
    const res = insertAt(all, id ? { ...ctx, newId: () => id } : ctx, { parentId: padId, afterId: null }, clean)
    newId = res.newId
    if (made && slot === null && padId === wanted) {
      return { ...res.rows, [newId]: { ...res.rows[newId]!, rank: made.rank, updatedAt: new Date(made.at).toISOString() } }
    }
    if (slot === null) return res.rows
    const given = setSlot(res.rows, ctx, [newId], slot)
    return when?.done ? setDone(given, ctx, [newId], true) : given
  }, { label: 'widget:add' })
  return newId
}

// The name to show for a snapshot pad key, for the app's "Add to …" prompt.
export function widgetPadName(key: string, all: Rows = usePad.getState().all): string {
  if (key === WIDGET_TODAY) return 'Today'
  if (key === WIDGET_HOUR) return 'This hour'
  const id = fromKey(key)
  return id !== null && isPadNode(all[id]) ? all[id].text.trim() || 'Untitled pad' : MAIN_PAD_NAME
}

// ---- a tap on a widget -----------------------------------------------------------------
//
// A widget opens the app with a link, and the app goes to the screen the widget was showing
// (Kevin, 2026-12-10). The links, as targets/widget/*.swift writes them:
//   hissypad://pad?pad=<key>            the widget itself: that pad, or Today
//   hissypad://hours                    the Current hour widget: Hours, on the hour it is now
//   hissypad://line?id=<id>&pad=<key>   a line of a widget's list: that line, selected
//   hissypad://add?pad=<key>            a widget's +: the new item's card, over that screen
// <key> is a snapshot pad id: WIDGET_MAIN (or WIDGET_INBOX), WIDGET_TODAY, WIDGET_HOUR or a
// pad's row id. With no key it is the Inbox.
export type WidgetLink =
  | { to: 'pad'; pad: string }
  | { to: 'hours' }
  | { to: 'line'; id: string; pad: string }
  | { to: 'add'; pad: string }

// The screen of the app a link ends on. The app's shell switches to it: the store knows
// which pad or day is shown, not which mode is.
export type WidgetScreen = 'hours' | 'today' | 'pad'

// Null for a link that is not a widget's (a sign-in's way back, a share).
export function widgetLink(url: string): WidgetLink | null {
  const m = /^hissypad:\/\/(add|pad|hours|line)(?![\w-])/.exec(url)
  if (!m) return null
  const param = (name: string): string | null => {
    const raw = new RegExp(`[?&]${name}=([^&#]*)`).exec(url)?.[1]
    if (!raw) return null
    try {
      return decodeURIComponent(raw)
    } catch {
      return null
    }
  }
  const pad = param('pad') ?? WIDGET_MAIN
  if (m[1] === 'hours') return { to: 'hours' }
  if (m[1] === 'line') {
    const id = param('id')
    // A line's link with no line is the widget's own.
    return id ? { to: 'line', id, pad } : { to: 'pad', pad }
  }
  return { to: m[1] as 'add' | 'pad', pad }
}

// Show what a snapshot pad key names, as itself: nothing zoomed into, no Sort over it.
function showPlace(key: string): WidgetScreen {
  if (key === WIDGET_HOUR) return 'hours'
  stopEditing()
  if (usePad.getState().zoomId !== null) zoomTo(null)
  setSortMode(false)
  if (key === WIDGET_TODAY) {
    openToday()
    return 'today'
  }
  // A pad that is gone, like the old "inbox", is the Inbox.
  const id = fromKey(key)
  openPad(id !== null && isPadNode(usePad.getState().all[id]) ? id : null)
  return 'pad'
}

// Follow a widget's link in the store and say which screen the app is to show. An add ends
// on the screen the new item will be on; the app opens the card over it.
export function cmdWidgetGo(link: WidgetLink): WidgetScreen {
  log('widget:go', { to: link.to, pad: 'pad' in link ? link.pad.slice(0, 8) : undefined })
  if (link.to === 'hours') return 'hours'
  if (link.to !== 'line') return showPlace(link.pad)
  // A line of the Current hour is in the hour on screen there already.
  if (link.pad === WIDGET_HOUR) return 'hours'
  if (link.pad === WIDGET_TODAY) {
    // Today's line stays in Today, whichever pad it lives in.
    showPlace(WIDGET_TODAY)
    unfoldFor(link.id)
    if (link.id in usePad.getState().rows) {
      select([link.id], link.id)
      revealRow(link.id)
    }
    return 'today'
  }
  // A pad's line: where Search would take it (its pad; Today for one the Inbox leaves out).
  // One that is gone since the widget was drawn leaves the widget's pad.
  if (!cmdOpenHit(link.id)) return showPlace(link.pad)
  return todayShown() ? 'today' : 'pad'
}
