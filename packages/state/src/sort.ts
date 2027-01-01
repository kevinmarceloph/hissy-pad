// Sort: the lines of the pad shown, one card at a time. Left and right each send a line to a
// pad of the user's choice ("Later" and "Today" unless set otherwise, remembered per device),
// up to the right-hand pad crossed out, down to the bottom of the pad to be dealt again at the end
// (Cycle). Skip leaves a line where it is; Archive deletes it. The card can be edited and
// given sub items before it goes. This file holds the queue, the targets and the commands;
// the swipe itself is the app's.
import { create } from 'zustand'
import { nightKey, nightSlot, padOver,
  buildIndex, childrenOf, createPad, insertAt, isLive, isPadNode, listPads, isPlace, isSubPad, moveNodes, moveToPlace, remove, scopePad, setDone, setText,
  type OpCtx, type PadId, type Place, type Rows,
  isLegacyName, isAway, boomerang, clearLater, compareSiblings, dayKey, dueLabel, isBlank, laterGroup, scopeLater, scopeEverything, groupPad, scopeSlot, dayPlace, daySection, parseDayKey, shelveTimed, SECTION_TITLE, between, unscopeSlot, unscopeLater, setSlot, daySlot, daysBetween, shiftSlot, slotHoursLabel, slotLabel, slotStartDay,
} from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { cmdPickSlotSetting } from './hours/slots'
import { apply, applyAll, dayNow, getLocalStore, openEverything, openLater, openToday, setSortMode, setSortScope, sortRootScope, sortScope, usePad, zoomTo, type SortScope } from './store'
import { undo } from './history'
import { stopEditing } from './selection'
import { MAIN_PAD_NAME, ensureLine, placeName } from './pads'
import { padOf } from './lists'
import { cmdPickBoomerangDistance, dueWords, lastBoomerangDue, loadBoomerangDistance } from './boomerang'
import { log } from './log'

export type SortSide = 'left' | 'right'
export type SortDir = SortSide | 'up' | 'cycle' | 'skip' | 'archive'

// Where a side sends its lines: a pad's id, a sub-pad's row id, 'main', or null for the
// default (the Inbox on the left; on the right the pad named "Today", made the first time a
// line is sent to it). The
// right side was fixed to Today from 2026-11-24 until 2026-11-27, when its choice came back.
export type SortChoice = string | 'main' | null

export const SORT_DEFAULT_NAME: Record<SortSide, string> = { left: 'Later', right: 'Today' }
const KEY: Record<SortSide, string> = { left: 'sort.left', right: 'sort.right' }

export const useSort = create<Record<SortSide, SortChoice>>(() => ({ left: null, right: null }))

// Answers whether the Sort view's source was another one than the device had in hand (the
// view deals again then).
export async function loadSortTargets(): Promise<boolean> {
  const store = getLocalStore()
  const [left, right, , , source] = await Promise.all([store.getMeta(KEY.left), store.getMeta(KEY.right), loadSortSlot(), loadBoomerangDistance(), loadSortSource()])
  useSort.setState({ left: left || null, right: right || null })
  return source
}

export function setSortTarget(choice: SortChoice, side: SortSide = 'left') {
  useSort.setState({ [side]: choice } as Pick<Record<SortSide, SortChoice>, SortSide>)
  void getLocalStore().setMeta(KEY[side], choice ?? '').catch(() => {})
}

// A drag of (dx, dy) as a swipe, or null when it is too short to count. Up (done) and down
// (cycle) win only when the drag is more vertical than sideways.
export const SWIPE_DISTANCE = 90
export function swipeDir(dx: number, dy: number, threshold = SWIPE_DISTANCE): SortDir | null {
  if (dy < -threshold && -dy > Math.abs(dx)) return 'up'
  if (dy > threshold && dy > Math.abs(dx)) return 'cycle'
  if (dx > threshold) return 'right'
  if (dx < -threshold) return 'left'
  return null
}

// A new pad made from the sort screen and set as a side's target, without leaving the pad
// being sorted. Returns its id ('' for a blank name).
export function cmdSortNewTarget(name: string, side: SortSide = 'left'): string {
  const clean = name.trim()
  if (!clean || isLegacyName(clean)) return ''
  let id = ''
  applyAll((all, ctx) => {
    const made = createPad(all, ctx, clean)
    id = made.padId
    return made.rows
  }, { label: 'cmdSortNewTarget' })
  setSortTarget(id, side)
  return id
}

export interface SortTarget {
  padId: PadId      // null = the main pad
  subId: string | null // a sub-pad of that pad, or null for the pad itself
  name: string      // "Today", or "Work → Today" for a sub-pad
  exists: boolean   // always true since 2026-11-29 (a default was a pad made on the first send)
  isDefault: boolean
  // What a send does. 'pad': the line moves to the top of the place. The two defaults send
  // the line away without moving it to a pad (Kevin, 2026-11-29): 'boomerang' (left) sends
  // it out until `day`, as far as the last line was sent; 'today' (right) gives it to `day`,
  // today, with no hour.
  act: 'pad' | 'today' | 'boomerang'
  day?: string
  slot?: string | null // 'today' only: the hour the line is put in, by the side's setting; null for the day with no hour
}

// A side's target as things stand. A chosen pad that is gone (deleted here or on another
// device) falls back to the default.
export function sortTarget(all: Rows, side: SortSide, choice: SortChoice = useSort.getState()[side]): SortTarget {
  // 'main' is the root level, the Inbox.
  if (choice === 'main') return { padId: null, subId: null, name: MAIN_PAD_NAME, exists: true, isDefault: false, act: 'pad' }
  if (choice !== null && isPadNode(all[choice])) return { padId: choice, subId: null, name: all[choice].text || 'Untitled pad', exists: true, isDefault: false, act: 'pad' }
  if (choice !== null && isSubPad(all, all[choice])) {
    const place = { padId: padOver(all, all[choice]), subId: choice }
    return { ...place, name: placeName(all, place), exists: true, isDefault: false, act: 'pad' }
  }
  const { day, start } = dayNow()
  if (side === 'left') return { padId: null, subId: null, name: SORT_DEFAULT_NAME.left, exists: true, isDefault: true, act: 'boomerang', day: lastBoomerangDue(day) }
  // The right side's setting can be another day: the side is then named for it ("Tomorrow").
  const picked = sortSlotNow()
  const on = picked ? daySlot(picked) ?? nightSlot(picked) ?? slotStartDay(picked, start) ?? day : day
  const name = on === day ? SORT_DEFAULT_NAME.right : slotLabel(on, day, start)
  return { padId: null, subId: null, name, exists: true, isDefault: true, act: 'today', day: on, slot: picked && !daySlot(picked) ? picked : null }
}

// ---- each side's setting ------------------------------------------------------------------
// The defaults can be set (Kevin, 2026-11-30), each from the picker a line would use: the
// left side's day from the Later picker (how far a card is sent out: its last answer), the
// right side's from the hour picker (a day, with or without hours). The right side's pick is
// kept with the day it was picked on and moves with the days: "tomorrow 3pm" stays that.
// Kept per device.
const SLOT_KEY = 'sort.slot'
export const useSortSlot = create<{ slot: string | null; at: string }>(() => ({ slot: null, at: '' }))
export function setSortSlot(slot: string | null, at: string = dayNow().day) {
  useSortSlot.setState({ slot, at })
  void getLocalStore().setMeta(SLOT_KEY, slot ? JSON.stringify({ slot, at }) : '').catch(() => {})
}
async function loadSortSlot() {
  const raw = await getLocalStore().getMeta(SLOT_KEY).catch(() => null)
  try {
    const v = raw ? JSON.parse(raw) as { slot?: unknown; at?: unknown } : null
    if (v && typeof v.slot === 'string' && typeof v.at === 'string') return useSortSlot.setState({ slot: v.slot, at: v.at })
  } catch { /* an old setting: back to the default */ }
  useSortSlot.setState({ slot: null, at: '' })
}
// The right side's pick on today's terms: a day alone or hours, null for today with no hour.
export function sortSlotNow(): string | null {
  const { slot, at } = useSortSlot.getState()
  if (!slot || !at) return null
  const { day } = dayNow()
  const by = daysBetween(at, day)
  const only = daySlot(slot)
  const night = nightSlot(slot)
  return only ? shiftDay(only, by) : night ? nightKey(shiftDay(night, by)) : shiftSlot(slot, by)
}

// A side's setting in a few words, for the link over the side's button: the day a card is
// out until on the left; on the right the hours it is put in, or "No hour".
export function sortSettingLabel(target: SortTarget): string {
  if (target.act === 'boomerang' && target.day) return dueWords(target.day)
  if (target.act === 'today') return target.slot ? (nightSlot(target.slot) ? 'Night' : slotHoursLabel(target.slot)) : 'No hour'
  return 'Pad'
}
// The pickers' headings when they are opened for a side's setting.
export const SORT_PICKER_TITLE = { left: 'Until when does a left swipe send a card out?', right: 'Which day or hour does a right swipe put a card in?' } as const
// The picker for a side's setting. Either one sends the side back to its default.
export function cmdPickSortSetting(side: SortSide) {
  if (side === 'left') {
    setSortTarget(null, 'left')
    cmdPickBoomerangDistance()
    return
  }
  const now = sortSlotNow()
  cmdPickSlotSetting(now ?? dayNow().day, (slot) => {
    setSortTarget(null, 'right')
    // "Not scheduled" and today with no hour are the default.
    setSortSlot(slot && slot !== dayNow().day ? slot : null)
  })
}

// ---- what Sort deals -----------------------------------------------------------------------
// The open pad, or (Kevin, 2026-12-10) today's lines, or one of Later's groups: the scope,
// kept by the store beside its sort mode. Since 2026-12-16 also Future's lines, all of Remind's,
// and one section of the day or of the pad alone (SortScope in the store). A Sort button of Today's tab or of one of Later's
// headings says the scope and asks the app for the screen (each app's own switch: the
// opener); Close goes back to the tab it came from.
let openSort: (() => void) | null = null
export function setSortOpener(fn: (() => void) | null) {
  openSort = fn
}
export function cmdSortBegin(scope: SortScope) {
  stopEditing()
  setSortScope(scope)
  log('sort:begin', { scope: scope.kind })
  openSort?.()
}
// Sort is closed: off, and back to Today's tab or Later's when it dealt one of those.
export function cmdSortClose() {
  const scope = sortRootScope()
  if (usePad.getState().zoomId !== null) zoomTo(null)
  setSortMode(false)
  if (scope.kind === 'day') openToday()
  else if (scope.kind === 'later') openLater('remind')
  else if (scope.kind === 'future') openLater('future')
  else if (scope.kind === 'everything') openEverything()
}
// The scope a section's heading asks for (the Sort button at its right): a section of the
// day, of the pad on screen, Future's lines, or one of Remind's groups. Null for Recurring:
// a template is no card.
export function sectionSortScope(head: { section: string; group?: string }): SortScope | null {
  // (A pad's heading in All Items has no Sort of its own.)
  if (head.group !== undefined) return groupPad(head.group) !== undefined ? null : { kind: 'later', group: head.group }
  const s = head.section
  if (s === 'scheduled' || s === 'tonight' || s === 'stale') return { kind: 'day', section: s }
  if (s === 'timed' || s === 'away') return { kind: 'pad', section: s }
  if (s === 'upcoming') return { kind: 'future' }
  return null
}
const UNDER_NAME = 40
// What is being dealt, for Sort's title: the pad's name, "Today", "Future", "Remind" or
// "Remind, Tomorrow"; a section is said after its tab or its pad ("Today, Tonight").
// What the apps call the view of every pad's lines (the code's `everything`).
export const ALL_ITEMS = 'All Items'
export function sortScopeName(all: Rows = usePad.getState().all, padId: PadId = usePad.getState().padId, scope: SortScope = sortScope()): string {
  // A card's sub items: the card's own words, cut where a title would wrap.
  if (scope.kind === 'under') {
    const words = all[scope.id]?.text.trim() || 'Empty line'
    return words.length > UNDER_NAME ? `${words.slice(0, UNDER_NAME - 1).trimEnd()}…` : words
  }
  if (scope.kind === 'day') return scope.section ? `Today, ${SECTION_TITLE[scope.section]}` : 'Today'
  if (scope.kind === 'future') return 'Future'
  if (scope.kind === 'everything') return ALL_ITEMS
  if (scope.kind === 'mix') return `${sortSourceName(all)}${useSortSource.getState().random ? ', random' : ''}`
  if (scope.kind === 'later') return scope.group === undefined ? 'Later' : `Later, ${dueLabel(scope.group, dayNow().day)}`
  const name = placeName(all, { padId, subId: null })
  if (scope.take) return `${name}, Take ${TAKE}`
  return scope.section ? `${name}, ${SECTION_TITLE[scope.section]}` : name
}

// The pad being sorted as a pad of its own, whatever the store is zoomed into: the sort
// screen zooms into the card on screen (its sub items are the pad's own rows there), so
// `rows` in the store is then only what is under that card.
// For today's lines it is the day's view (the day's own, its hours, its night and the late
// ones; the archived ones left out), for one of Later's groups Later's: the lines of every
// pad, lifted to the top level.
export function sortRows(state: { all: Rows; padId: PadId } = usePad.getState()): Rows {
  const scope = sortScope()
  const { day, start } = dayNow()
  // A card's sub items are lines of any pad, wherever the card was dealt from: the table whole.
  // (So are the Sort view's own: lines of several pads, some of them under other lines.)
  if (scope.kind === 'under' || scope.kind === 'mix') return state.all
  if (scope.kind === 'day') {
    const v = scopeSlot(state.all, dayKey(day, start, 'today'))
    if (v.archived.size === 0) return v.rows
    const out: Record<string, Rows[string]> = {}
    const hidden = (id: string): boolean => {
      let cur = v.rows[id]
      for (let n = 0; cur && n < 1000; n++) {
        if (v.archived.has(cur.id)) return true
        cur = cur.parentId === null ? undefined : v.rows[cur.parentId]
      }
      return false
    }
    for (const id in v.rows) if (!hidden(id)) out[id] = v.rows[id]!
    return out
  }
  if (scope.kind === 'later') return scopeLater(state.all, day).rows
  if (scope.kind === 'future') return scopeLater(state.all, day, dayKey(day, start), 'future').rows
  // All Items: every pad's lines, pad after pad.
  if (scope.kind === 'everything') return scopeEverything(state.all).rows
  // One of the pad's two bottom sections: the pad as it is on screen, its away lines too.
  if (scope.section) return scopePad(state.all, state.padId, 'shown')
  return scopePad(state.all, state.padId, false, day)
}

// What there is to sort in the pad shown: its top-level lines, top to bottom, leaving out
// crossed-out ones, pinned ones (they stay at the top on purpose), blank
// spacers with nothing under them, and lines that have a day or an hour: those are sorted
// already (the right side's default gives a line to today and leaves it where it is).
// Of today's lines: every one still open, as the day lists them, whatever its hour. Of one
// of Later's groups: its lines still open. Of Future: the lines given to a later day, not
// the templates. Of a section: its own lines, as the day or the pad draws it.
export function sortQueue(rows: Rows = sortRows()): string[] {
  const index = buildIndex(rows)
  const scope = sortScope()
  const tops = childrenOf(index, null)
  const { day: today, start } = dayNow()
  const open = (r: Rows[string]) => !r.done && !r.repeat && (!isBlank(r) || childrenOf(index, r.id).length > 0)
  if (scope.kind === 'under') return sortableUnder(rows, scope.id)
  // Take 5: the lines that were taken, in the order they came out, while each is still open.
  if (scope.kind === 'pad' && scope.take) return scope.take.filter((id) => isLive(rows[id]) && !rows[id]!.done)
  // The Sort view's own deal: the lines it was dealt, in that order, while each is still open.
  if (scope.kind === 'mix') return scope.take.filter((id) => isLive(rows[id]) && !rows[id]!.done)
  if (scope.kind === 'pad' && scope.section) {
    const { shelved } = shelveTimed(rows, dayKey(today, start), today)
    return [...tops].sort(compareSiblings).filter((r) => open(r) && shelved.get(r.id) === scope.section).map((r) => r.id)
  }
  // All Items deals what each pad's own Sort would, pad after pad: a line that is away until
  // a reminder's day is sorted already, as one with a day or an hour is.
  if (scope.kind === 'pad' || scope.kind === 'everything') {
    return tops
      .filter((r) => !r.done && !r.pinned && !r.slot && !(scope.kind === 'everything' && (r.repeat || isAway(r, today))) && (r.text.trim() !== '' || childrenOf(index, r.id).length > 0))
      .map((r) => r.id)
  }
  const key = parseDayKey(dayKey(today, start, 'today'))
  const mine = (r: Rows[string]): boolean => {
    if (scope.kind === 'day') return !scope.section || (key !== null && daySection(r, key) === scope.section)
    if (scope.kind === 'later') return !!r.due && (scope.group === undefined || laterGroup(r.due, today) === scope.group)
    return true
  }
  return [...tops].sort(compareSiblings).filter((r) => open(r) && mine(r)).map((r) => r.id)
}

// ---- a card's sub items -------------------------------------------------------------------------
// Sort can step into the card on screen and deal the lines under it, one level down (Kevin,
// 2026-12-24: "jump into a line with sub-items and sort through the sub-items too"), and into
// one of those in turn. What is dealt of them is what Sort deals of a pad: left out are the
// lines crossed out, the blank ones with nothing under them, and the ones that
// have a day or an hour or wait for a reminder's day, which are sorted already. (A pinned
// line is not left out: under a line nothing is kept at the top.)
export function sortableUnder(all: Rows, id: string, today: string = dayNow().day): string[] {
  if (!isLive(all[id])) return []
  const index = buildIndex(all)
  return childrenOf(index, id)
    .filter((r) => isLive(r) && !r.done && !r.repeat && !r.slot && !isAway(r, today) && (!isBlank(r) || childrenOf(index, r.id).some(isLive)))
    .map((r) => r.id)
}
// What Sort goes back to from a card's sub items, for the way out's words ("Up to Inbox"):
// the name of what it was dealing when it stepped in. Null when it is in no card.
export function sortOuterName(all: Rows = usePad.getState().all, padId: PadId = usePad.getState().padId): string | null {
  const scope = sortScope()
  return scope.kind === 'under' ? sortScopeName(all, padId, scope.from) : null
}

// ---- Take 5 ---------------------------------------------------------------------------------
// A few of a pad's lines, picked at random, to sort (Kevin, 2026-12-23: a pad of bookmarks or
// of videos to watch, five of them at a time). What can be taken is not what Sort deals: a
// folder of bookmarks is a line with the bookmarks under it, so a line that has open lines
// under it is passed for those, however deep, and is an item again once they are all done. Left out with all that is under them: a line
// that is crossed out, pinned, a recurring item, or has a day or an hour, or a
// reminder whose day is still ahead. A header with nothing to take under it is no item either.
export const TAKE = 5
export function takeable(rows: Rows = sortRows()): string[] {
  const index = buildIndex(rows)
  const today = dayNow().day
  const out: string[] = []
  const walk = (parentId: string | null) => {
    for (const r of childrenOf(index, parentId)) {
      if (!isLive(r) || r.pad || r.done || r.pinned || r.repeat || r.slot || isAway(r, today)) continue
      // A line with open lines under it is passed for them, even when none can be taken
      // (a folder whose bookmarks all have a day); one with none left is an item itself.
      const kids = childrenOf(index, r.id).filter((k) => isLive(k) && !k.done && !isBlank(k))
      if (kids.length > 0) walk(r.id)
      else if (!r.header && !isBlank(r)) out.push(r.id)
    }
  }
  walk(null)
  return out
}
// `n` of them, each as likely as any other, in the order they are drawn.
export function takeSome(ids: readonly string[], n: number = TAKE, random: () => number = Math.random): string[] {
  const pool = [...ids]
  const out: string[] = []
  while (out.length < n && pool.length > 0) out.push(pool.splice(Math.min(pool.length - 1, Math.floor(random() * pool.length)), 1)[0]!)
  return out
}
// Whether Sort is dealing lines taken at random.
export const sortTaking = (): boolean => {
  const scope = sortScope()
  return scope.kind === 'pad' && scope.take !== undefined
}
// Whether Take 5 is offered: Sort is dealing the open pad, whole or a few of it.
export const sortCanTake = (): boolean => {
  const scope = sortScope()
  return scope.kind === 'pad' && scope.section === undefined
}
// What a taken card is under, for its first line ("Recipes › Soups"): a line taken out of a
// folder says which. Nothing for a top-level line, or for a card that was not taken.
// A card of the Sort view's own deal starts with its pad: the cards are of several.
export function sortCardUnder(id: string, all: Rows = usePad.getState().all): string {
  const mixing = sortScope().kind === 'mix'
  if (!sortTaking() && !mixing) return ''
  const out: string[] = []
  let cur = all[id]?.parentId ?? null
  for (let n = 0; cur !== null && n < 1000; n++) {
    const r = all[cur]
    if (!r || r.pad) break
    out.unshift(r.text.trim() || '…')
    cur = r.parentId
  }
  if (mixing) out.unshift(placeName(all, { padId: padOf(all, id), subId: null }))
  return out.join(' › ')
}
// Take 5 of the open pad: Sort comes up dealing them, or deals them next when it is up
// already (its screen starts a new session then). Returns how many were taken; with none
// to take Sort says so.
export function cmdTake(random: () => number = Math.random): number {
  stopEditing()
  if (usePad.getState().zoomId !== null) zoomTo(null)
  // The pad whole, whatever Sort was dealing: the scope is the pad's before the lines are read.
  setSortScope({ kind: 'pad' })
  const take = takeSome(takeable(), TAKE, random)
  setSortScope({ kind: 'pad', take })
  log('sort:take', { n: take.length })
  openSort?.()
  return take.length
}

// ---- the Sort view ----------------------------------------------------------------------------
// Sort is a screen of the nav again (Kevin, 2026-12-31: "since we have many configurable views
// now, let's bring back the dedicated Sort view (keep the sort buttons) + add a Random Sort
// mode (pull from everywhere or selected pads)"). The view deals lines of every pad, or of
// the pads picked for it, and in one of two orders:
//   in order: what each pad's own Sort would deal, pad after pad (All Items' deal);
//   at random: what Take 5 can take of those pads (the lines inside folders too), all of
//     them, shuffled.
// What it deals from and whether at random is the source, kept per device. The lines dealt
// are `take` on the scope, so the queue is the same however often it is read.
export interface SortSource {
  pads: readonly string[] | null // null: everywhere. Else pad row ids, SOURCE_INBOX for the Inbox
  random: boolean
}
export const SOURCE_INBOX = 'inbox'
export const EVERYWHERE = 'Everywhere'
const SOURCE_KEY = 'sort.source'
const SOURCE_DEFAULT: SortSource = { pads: null, random: false }
export const useSortSource = create<SortSource>(() => SOURCE_DEFAULT)
const sameSource = (a: SortSource, b: SortSource) => a.random === b.random && (a.pads === null ? b.pads === null : b.pads !== null && a.pads.length === b.pads.length && a.pads.every((k) => b.pads!.includes(k)))
export function setSortSource(source: SortSource) {
  useSortSource.setState(source, true)
  void getLocalStore().setMeta(SOURCE_KEY, JSON.stringify(source)).catch(() => {})
}
// Returns whether what was kept is another source than the one in hand.
async function loadSortSource(): Promise<boolean> {
  const raw = await getLocalStore().getMeta(SOURCE_KEY).catch(() => null)
  let kept = SOURCE_DEFAULT
  try {
    const v = raw ? JSON.parse(raw) as { pads?: unknown; random?: unknown } : null
    if (v) kept = { pads: Array.isArray(v.pads) && v.pads.every((k) => typeof k === 'string') && v.pads.length > 0 ? v.pads as string[] : null, random: v.random === true }
  } catch { /* an old setting: back to the default */ }
  const changed = !sameSource(kept, useSortSource.getState())
  if (changed) useSortSource.setState(kept, true)
  return changed
}
export const sourceKey = (padId: PadId): string => padId ?? SOURCE_INBOX
// The pads a source names that are still pads, in the order the list of pads has them. Null
// for everywhere, and for a source whose pads are all gone.
function pickedPads(all: Rows, source: SortSource): PadId[] | null {
  if (source.pads === null) return null
  const picked = ([null, ...listPads(all).map((p) => p.id)] as PadId[]).filter((id) => source.pads!.includes(sourceKey(id)))
  return picked.length > 0 ? picked : null
}
// The pads the view deals from: the Inbox first, then the pads as their list has them.
export function sortSourcePads(all: Rows = usePad.getState().all, source: SortSource = useSortSource.getState()): PadId[] {
  return pickedPads(all, source) ?? [null, ...listPads(all).map((p) => p.id)]
}
// The source in a few words: "Everywhere", "Work", "Work and Home", "Work and 2 more".
export function sortSourceName(all: Rows = usePad.getState().all, source: SortSource = useSortSource.getState()): string {
  const picked = pickedPads(all, source)
  if (!picked) return EVERYWHERE
  const names = picked.map((padId) => placeName(all, { padId, subId: null }))
  return names.length === 1 ? names[0]! : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} more`
}
// Every pad there is to tick, for the list the view picks from, with whether it is ticked.
export function sortSourceChoices(all: Rows = usePad.getState().all, source: SortSource = useSortSource.getState()): { key: string; name: string; on: boolean }[] {
  const picked = pickedPads(all, source)
  return ([null, ...listPads(all).map((p) => p.id)] as PadId[]).map((padId) => ({ key: sourceKey(padId), name: placeName(all, { padId, subId: null }), on: picked !== null && picked.includes(padId) }))
}
// A pad ticked or unticked in the source (null: everywhere). With none left it is everywhere.
export function toggleSourcePad(source: SortSource, key: string | null): SortSource {
  if (key === null) return { ...source, pads: null }
  const had = source.pads ?? []
  const pads = had.includes(key) ? had.filter((k) => k !== key) : [...had, key]
  return { ...source, pads: pads.length > 0 ? pads : null }
}
// What the view deals of a source, in the order it deals them.
export function mixQueue(all: Rows = usePad.getState().all, source: SortSource = useSortSource.getState(), random: () => number = Math.random): string[] {
  const today = dayNow().day
  const pads = sortSourcePads(all, source)
  if (source.random) {
    const pool = pads.flatMap((padId) => takeable(scopePad(all, padId, false, today)))
    return takeSome(pool, pool.length, random)
  }
  return pads.flatMap((padId) => {
    const rows = scopePad(all, padId, false, today)
    const index = buildIndex(rows)
    return childrenOf(index, null)
      .filter((r) => !r.pad && !r.done && !r.pinned && !r.slot && !r.repeat && !isAway(r, today) && (r.text.trim() !== '' || childrenOf(index, r.id).length > 0))
      .map((r) => r.id)
  })
}
// Whether Sort is the view of the nav, dealing its own source (whatever card it stepped into).
export const sortMixing = (): boolean => sortRootScope().kind === 'mix'
function dealMix(random: () => number): number {
  stopEditing()
  if (usePad.getState().zoomId !== null) zoomTo(null)
  const take = mixQueue(usePad.getState().all, useSortSource.getState(), random)
  setSortScope({ kind: 'mix', take })
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  log('sort:mix', { n: take.length, random: useSortSource.getState().random })
  return take.length
}
// The nav's Sort: the view comes up dealing its source. Returns how many lines were dealt.
export function cmdSortMix(random: () => number = Math.random): number {
  const n = dealMix(random)
  openSort?.()
  return n
}
// The source is changed from the view (a pad ticked, Random turned on or off), or dealt
// again as it is: Sort deals it from the start. Its screen starts a new session then.
export function cmdSortSource(next: SortSource = useSortSource.getState(), random: () => number = Math.random): number {
  if (next !== useSortSource.getState()) setSortSource(next)
  return dealMix(random)
}

export interface SortResult {
  dir: SortDir
  pad: string       // the name of the pad the line is in afterwards
  moved: boolean    // false when it was already there (sorting the Today pad itself)
  undoDepth: number // the undo stack's length before this card; cmdSortBack returns to it
}

// The send itself, on the whole table: `id` goes to the top of the target (a pad or a
// sub-pad) unless it is already in it, or is sent out on a boomerang, or is given to today,
// and is crossed out when the direction is up. `here` is the pad the line is in now.
export function sendToTarget(all: Rows, ctx: OpCtx, id: string, dir: Exclude<SortDir, 'skip' | 'cycle' | 'archive'>, target: SortTarget, here: PadId): { rows: Rows; moved: boolean } {
  let out = all
  let moved = false
  if (target.act === 'boomerang' && target.day) {
    // Up crosses the line out: a line that is done has nothing to come back for.
    if (dir !== 'up') {
      out = boomerang(out, ctx, [id], target.day, dayNow().day)
      moved = out !== all
    }
  } else if (target.act === 'today' && target.day) {
    // The line is given to the day in place of its reminder, if it has one (out of one of
    // Later's groups it always has): scheduled or in Later, never both.
    out = clearLater(out, ctx, [id])
    // A line that has hours in the day keeps them: it is in Today already.
    const { start } = dayNow()
    const place = dayPlace(out[id], { day: target.day, start, part: null })
    if (target.slot) {
      // The side's setting is an hour: the line goes in it.
      out = setSlot(out, ctx, [id], target.slot)
    } else if (!place || place.late !== 0 || place.part === 'upcoming') {
      out = setSlot(out, ctx, [id], target.day)
    }
    moved = out !== all
  } else {
    // A sub-pad takes the line under its header; it is not sent into itself or sent again.
    const parent = target.subId ?? target.padId
    const there = target.subId !== null ? id === target.subId || out[id]?.parentId === target.subId : target.padId === here
    if (!there) {
      out = moveNodes(out, ctx, [id], { parentId: parent, afterId: null })
      moved = true
    }
  }
  if (dir === 'up') out = setDone(out, ctx, [id], true)
  return { rows: out, moved }
}

// Cycle where Sort deals a view's lines, not a pad's: the line goes last among the lines it
// is listed with, as a move by hand in that view would put it.
//   The day: last of its section (the day's own, the night's, Leftovers), in the day's own
//     order (`slotRank`, written by unscopeSlot); a line with an hour goes last of that hour,
//     since Hourly Items is in the order of the hours.
//   Remind: last of its group (Now, or its day), in Later's order (unscopeLater).
//   A pad's Scheduled or Later section: last of its pad, which is the section's order.
//   All Items: last of its pad.
//   The Sort view's own deal: last of the lines it is under, or of its pad.
//   A card's sub items: last of the lines under that card.
//   Future: nowhere. Its lines are in the order of their days, and the card only comes
//     round again.
export function cycleInView(all: Rows, ctx: OpCtx, id: string, scope: SortScope): Rows {
  const { day: today, start } = dayNow()
  const write = (changed: readonly Rows[string][]): Rows => {
    if (changed.length === 0) return all
    const out: Record<string, Rows[string]> = { ...all }
    for (const r of changed) out[r.id] = r
    return out
  }
  // The card with a rank after the last of `same` in the view's order, or null when it is
  // the last of them already.
  const moved = (rows: Rows, same: (r: Rows[string]) => boolean): Rows[string] | null => {
    const me = rows[id]
    if (!me || me.parentId !== null) return null
    const tops = Object.values(rows).filter((r) => r.parentId === null).sort(compareSiblings)
    const mine = tops.filter((r) => r.id !== id && same(r))
    const last = mine.at(-1)
    if (!last || compareSiblings(last, me) < 0) return null
    const after = tops[tops.indexOf(last) + 1]
    return { ...me, rank: between(last.rank, after && after.id !== id ? after.rank : null) }
  }
  if (scope.kind === 'day') {
    const key = dayKey(today, start, 'today')
    const at = parseDayKey(key)
    const view = scopeSlot(all, key)
    const me = view.rows[id]
    if (!at || !me) return all
    const section = daySection(me, at)
    const put = moved(view.rows, (r) => daySection(r, at) === section && (section !== 'scheduled' || r.slot === me.slot))
    return put ? write(unscopeSlot(all, key, view, [put])) : all
  }
  if (scope.kind === 'later') {
    const view = scopeLater(all, today)
    const me = view.rows[id]
    if (!me?.due) return all
    const group = laterGroup(me.due, today)
    const put = moved(view.rows, (r) => !!r.due && laterGroup(r.due, today) === group)
    return put ? write(unscopeLater(all, view, [put], today, ctx.now)) : all
  }
  if ((scope.kind === 'pad' || scope.kind === 'everything' || scope.kind === 'mix' || scope.kind === 'under') && all[id]) {
    const parentId = all[id]!.parentId
    const last = childrenOf(buildIndex(all), parentId).filter((r) => !r.pad).at(-1)
    return !last || last.id === id ? all : moveNodes(all, ctx, [id], { parentId, afterId: last.id })
  }
  return all
}

// Send one card on its way: one undo step, the default pad made on the spot if needed.
// The line goes to the top of its new pad, so the card sorted last is the first line there.
export function cmdSortSend(id: string, dir: SortDir): SortResult | null {
  // The card on screen is zoomed into: back to the pad, where the line itself is.
  if (usePad.getState().zoomId !== null) zoomTo(null)
  const state = usePad.getState()
  // (Today's lines and Later's are lines of every pad: the whole table has them. A pad's
  // bottom section is dealt the same way: its lines are out of the pad's own order.)
  const scope = sortScope()
  // (And lines taken at random, which can be under other lines.)
  const scoped = scope.kind !== 'pad' || scope.section !== undefined || scope.take !== undefined
  if (!isLive(scoped ? state.all[id] : state.rows[id])) return null
  const undoDepth = state.past.length
  // (Of All Items, the pad the card is in.)
  const root = sortRootScope().kind
  const here = root === 'everything' || root === 'mix' ? padOf(state.all, id) : state.padId
  if (dir === 'skip') return { dir, pad: '', moved: false, undoDepth }
  stopEditing()
  if (dir === 'cycle') {
    // Cycle: the line goes to the bottom of the pad it is in (one undo step), and the
    // session deals it again at the end of the queue.
    let moved = false
    // Of today's lines, Remind's or a pad's bottom section, it goes last among the lines it
    // is listed with (Kevin, 2026-12-19; the card only came round again before).
    if (scoped) {
      const before = state.all
      moved = applyAll((all, ctx) => cycleInView(all, ctx, id, scope), { label: 'cmdSortSend:cycle' }) !== before
    } else apply((rows, ctx) => {
      const last = childrenOf(buildIndex(rows), null).filter((r) => !r.pad).at(-1)
      if (!last || last.id === id) return rows
      moved = true
      return moveNodes(rows, ctx, [id], { parentId: null, afterId: last.id })
    }, { label: 'cmdSortSend:cycle' })
    usePad.setState({ selection: [], anchorId: null, focusId: null })
    log('sort:send', { id: id.slice(0, 8), dir, moved })
    return { dir, pad: '', moved, undoDepth }
  }
  if (dir === 'archive') {
    // Archive deletes: the line and what is under it go to the Archive, one undo step, so Back
    // (or the Archive itself) brings them back.
    if (scoped) applyAll((all, ctx) => remove(all, ctx, [id]), { label: 'cmdSortSend:archive' })
    else apply((rows, ctx) => remove(rows, ctx, [id]), { label: 'cmdSortSend:archive' })
    usePad.setState({ selection: [], anchorId: null, focusId: null })
    ensureLine()
    log('sort:send', { id: id.slice(0, 8), dir })
    return { dir, pad: '', moved: false, undoDepth }
  }
  const side: SortSide = dir === 'left' ? 'left' : 'right'
  const target = sortTarget(state.all, side)
  let moved = false
  applyAll((all, ctx) => {
    const res = sendToTarget(all, ctx, id, dir, target, here)
    moved = res.moved
    return res.rows
  }, { label: `cmdSortSend:${dir}` })
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  ensureLine() // the last line may have just left the pad
  log('sort:send', { id: id.slice(0, 8), dir, to: target.name, moved })
  return { dir, pad: target.name, moved, undoDepth }
}

// The card's Move to… button: the line goes to the top of any pad or sub-pad, with what is
// under it, as the floating Move to… does in the pad. It leaves the pad's top level, so the
// session deals the next card; it is not one of Sort's sends (undo in the pad takes it back).
// Returns false when nothing moved.
export function cmdSortMoveTo(id: string, place: Place): boolean {
  if (usePad.getState().zoomId !== null) zoomTo(null)
  const before = usePad.getState().all
  if (!isLive(before[id]) || !isPlace(before, place)) return false
  stopEditing()
  const after = applyAll((all, ctx) => moveToPlace(all, ctx, [id], place), { label: 'cmdSortMoveTo' })
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  ensureLine()
  return after !== before
}

// Take back the last card: undo everything since it came up (the send, and any edits made
// to the card after it).
export function cmdSortBack(result: SortResult) {
  if (usePad.getState().zoomId !== null) zoomTo(null)
  let guard = 0
  while (usePad.getState().past.length > result.undoDepth && guard++ < 500) undo()
  usePad.setState({ selection: [], anchorId: null, focusId: null })
}

// ---- editing the card ---------------------------------------------------------------

export function cmdSortSetText(id: string, text: string) {
  // On the whole table: the card's own line is outside the view while it is zoomed into.
  applyAll((rows, ctx) => (isLive(rows[id]) ? setText(rows, ctx, id, text) : rows), { label: 'cmdSortSetText', coalesce: `text:${id}` })
}

// A new sub item at the bottom of `parentId`'s children. Returns its id ('' when the
// text is blank).
export function cmdSortAddSub(parentId: string, text: string): string {
  const clean = text.trim()
  if (!clean) return ''
  let id = ''
  applyAll((rows, ctx) => {
    if (!isLive(rows[parentId])) return rows
    const last = childrenOf(buildIndex(rows), parentId).at(-1)
    const res = insertAt(rows, ctx, { parentId, afterId: last?.id ?? null }, clean)
    id = res.newId
    // Sub items under a collapsed line would be hidden back in the pad: open it.
    return res.rows[parentId]!.collapsed ? { ...res.rows, [parentId]: { ...res.rows[parentId]!, collapsed: false, updatedAt: ctx.now() } } : res.rows
  }, { label: 'cmdSortAddSub' })
  return id
}

export function cmdSortRemoveSub(id: string) {
  applyAll((rows, ctx) => (isLive(rows[id]) ? remove(rows, ctx, [id]) : rows), { label: 'cmdSortRemoveSub' })
}

// ---- a sort session -----------------------------------------------------------------
//
// What a sort screen holds while it is open: the queue as it was when it opened, where
// the user is in it and what has been sent so far. Plain values and functions, so web
// and the phone keep one in component state and share every rule about it.

// `index` is the card's place in the queue when it was sent, where Back shows it again.
export interface SortSent extends SortResult { id: string; index: number }

// `outer`: the session Sort was in when it stepped into a card's sub items, which the way
// out goes back to as it was (sortSessionInto, sortSessionOut).
export interface SortSession {
  queue: readonly string[]
  pos: number
  sent: readonly SortSent[]
  outer?: SortSession
}

export function sortSessionStart(rows: Rows = sortRows()): SortSession {
  return { queue: sortQueue(rows), pos: 0, sent: [] }
}

// The card to show: the next queued line that is still a top-level line of this pad (a
// sync or an undo can take one away mid-sort). `index` is its place in the queue, which
// is queue.length when nothing is left.
export function sortSessionCard(session: SortSession, rows: Rows = sortRows()): { id: string | null; index: number } {
  let i = session.pos
  const scope = sortScope()
  const taken = (scope.kind === 'pad' && scope.take !== undefined) || scope.kind === 'mix'
  while (i < session.queue.length) {
    const r = rows[session.queue[i]!]
    // (A line taken at random can be under another: Take 5. A card's sub items are under it.)
    if (isLive(r) && (scope.kind === 'under' ? r.parentId === scope.id : r.parentId === null || taken)) return { id: r.id, index: i }
    i++
  }
  return { id: null, index: session.queue.length }
}

// Send the current card and move on. Returns the session unchanged when there is no card.
// A cycled card is queued again at the end, so it comes round once the rest are seen.
export function sortSessionSend(session: SortSession, dir: SortDir): SortSession {
  const { id, index } = sortSessionCard(session)
  if (!id) return session
  const res = cmdSortSend(id, dir)
  if (!res) return session
  const queue = dir === 'cycle' ? [...session.queue, id] : session.queue
  return { ...session, queue, pos: index + 1, sent: [...session.sent, { ...res, id, index }] }
}

// How many of the lines under the card there are to sort: the step-in button's number, and
// whether there is one (none at 0).
export function sortSubCount(id: string | null, all: Rows = usePad.getState().all): number {
  return id ? sortableUnder(all, id).length : 0
}
// Step into the card on screen: Sort deals the lines under it, and comes back to this card
// when the way out is taken. Returns the session unchanged when the card has none to sort.
export function sortSessionInto(session: SortSession): SortSession {
  const { id } = sortSessionCard(session)
  if (!id || sortSubCount(id) === 0) return session
  stopEditing()
  if (usePad.getState().zoomId !== null) zoomTo(null)
  setSortScope({ kind: 'under', id, from: sortScope() })
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  log('sort:into', { id: id.slice(0, 8) })
  return { ...sortSessionStart(), outer: session }
}
// The way out of a card's sub items: back to the session it was stepped into from, on the
// card it was on. Back there takes its own last card back, and with it whatever was done to
// the sub items since: every send is a step of the same undo stack.
export function sortSessionOut(session: SortSession): SortSession {
  const scope = sortScope()
  if (!session.outer || scope.kind !== 'under') return session
  stopEditing()
  if (usePad.getState().zoomId !== null) zoomTo(null)
  setSortScope(scope.from)
  usePad.setState({ selection: [], anchorId: null, focusId: null })
  return session.outer
}

// Pick a new target for a side and send the current card there in the same go. With no card
// left it only sets the target.
export function sortSessionSendTo(session: SortSession, side: SortSide, choice: SortChoice): SortSession {
  setSortTarget(choice, side)
  return sortSessionSend(session, side)
}
export const sortSessionSendLeftTo = (session: SortSession, choice: SortChoice) => sortSessionSendTo(session, 'left', choice)

// The same with a pad made on the spot; the session is unchanged for a blank name.
export function sortSessionSendToNew(session: SortSession, side: SortSide, name: string): SortSession {
  if (!cmdSortNewTarget(name, side)) return session
  return sortSessionSend(session, side)
}
export const sortSessionSendLeftToNew = (session: SortSession, name: string) => sortSessionSendToNew(session, 'left', name)

// Take the last card back and show it again. Backs come off in the order the sends went
// on, so a cycled card's copy is the last one queued.
export function sortSessionBack(session: SortSession): SortSession {
  const last = session.sent.at(-1)
  if (!last) return session
  cmdSortBack(last)
  const queue = last.dir === 'cycle' ? session.queue.slice(0, -1) : session.queue
  return { ...session, queue, pos: last.index, sent: session.sent.slice(0, -1) }
}

// Where the sort stands, counted in lines rather than queue places: a cycled line is in the
// queue twice but is one line still to go. `at` is the card's number ("2 of 5"), `total`
// the lines dealt, `left` the lines not yet sent, skipped or deleted.
export function sortSessionProgress(session: SortSession, rows: Rows = sortRows()): { at: number; total: number; left: number } {
  const { index } = sortSessionCard(session, rows)
  const total = new Set(session.queue).size
  const left = new Set(session.queue.slice(index)).size
  return { at: total - left + 1, total, left }
}

// "2 to Today, 1 done, 1 to Later, 1 to Someday, 1 archived, 1 skipped", for the end of a
// sort. Sends are counted by the pad each went to, since the left target can change
// mid-sort. Cycles are not counted: a cycled card comes round again.
export function sortSummary(session: SortSession): string {
  const n = (dir: SortDir) => session.sent.filter((s) => s.dir === dir).length
  const byPad = (dir: SortDir) => {
    const counts = new Map<string, number>()
    for (const s of session.sent) if (s.dir === dir) counts.set(s.pad, (counts.get(s.pad) ?? 0) + 1)
    return [...counts].map(([pad, c]) => `${c} to ${pad}`)
  }
  return [
    ...byPad('right'),
    n('up') && `${n('up')} done`,
    ...byPad('left'),
    n('archive') && `${n('archive')} archived`,
    n('skip') && `${n('skip')} skipped`,
  ].filter(Boolean).join(', ')
}
