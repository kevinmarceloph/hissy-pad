import { create } from 'zustand'
// Later: give lines a reminder for a day (core/boomerang.ts). The commands the toolbar and
// Later's view run, the picker's opener, and the day's turn: when a day starts (the hour
// set in Hours) the views follow it and the recurring items' instances are made.
import {
  unarchiveTo,
  boomerang, boomerangGroups, clearFresh, clearLater, dayStartAt, deliverRepeats, dueLabel, FOREVER, NOW, isBoomeranged, nextRepeatDay, type BoomerangGroup, type Rows,
} from '@hissypad/core'
import { dayOf, shiftDay } from '@hissypad/core/hours'

import { applyAll, applyQuiet, archiveShown, dayNow, getLocalStore, refreshDay, setAfterSettle, setDayClock, usePad } from './store'
import { clearSelection, holdEditing, stopEditing, targets } from './selection'
import { hoursIfOpen, openHours } from './hours'
import { blocked } from './floor'

// The hour a day starts at: Hours' setting, which follows the account.
async function dayStart(): Promise<number> {
  return (await openHours()).day.getState().start
}

// The day this moment belongs to, and the first day a line can be sent out until.
export function boomerangToday(start: number, now: Date = new Date()): string {
  return dayOf(now, start)
}

// Give the targets a reminder for `due`: they stay where they are, in their pads, and are
// listed in Later (core/boomerang.ts). They are let go of, so an Inbox line that now waits
// for a day leaves the Inbox. Returns how many lines it was asked about.
export function cmdBoomerang(due: string, ids: readonly string[] = targets()): number {
  if (ids.length === 0) return 0
  const before = usePad.getState().all
  const today = dayNow().day
  // From the Archive, a line given a reminder comes back alive first: Later is a way out of it.
  const leaving = archiveShown()
  const after = applyAll((all, ctx) => boomerang(leaving ? unarchiveTo(all, ctx, ids) : all, ctx, ids, due, today), { label: 'cmdBoomerang' })
  if (after === before) return 0
  const sent = new Set(ids.filter((id) => after[id]?.due === due))
  const { rows, selection, editing } = usePad.getState()
  if (selection.some((id) => !(id in rows) || sent.has(id))) clearSelection()
  if (editing && (!(editing.id in rows) || sent.has(editing.id))) stopEditing()
  return sent.size
}

// A reminder for now: the lines are in Later's Now, and underlined where they are (Kevin,
// 2026-12-09; until then "Back now" took a line that was out back to the Inbox).
export function cmdRemindNow(ids: readonly string[] = targets()): number {
  const today = dayNow().day
  const { all } = usePad.getState()
  const n = ids.filter((id) => all[id] && !all[id]!.pad && all[id]!.due !== FOREVER).length
  if (n) applyAll((rows, ctx) => boomerang(rows, ctx, ids, today, today), { label: 'cmdRemindNow' })
  return n
}
// The old name, for the callers of before.
export const cmdComeBack = cmdRemindNow

// No reminder: the lines are only in their pads again.
export function cmdClearLater(ids: readonly string[] = targets()): number {
  const n = ids.filter((id) => isBoomeranged(usePad.getState().all[id]) && usePad.getState().all[id]!.due !== FOREVER).length
  if (n) applyAll((all, ctx) => clearLater(all, ctx, ids), { label: 'cmdClearLater' })
  return n
}

// The dot before a line that came back was pressed: it has been seen.
export function cmdClearFresh(id: string) {
  applyAll((all, ctx) => clearFresh(all, ctx, [id]), { label: 'cmdClearFresh' })
}

// What Later lists under its own lines.
export function boomerangList(all: Rows = usePad.getState().all): BoomerangGroup[] {
  return boomerangGroups(all)
}

// The day picker is a screen of each app's (the shared BoomerangPicker in packages/ui, in a
// dialog on web and a modal on the phone), as the hour picker is: the toolbar's action only
// asks for it. The lines are taken when the picker opens, since the picker taking focus
// ends the edit before the answer comes back.
// Opened for a setting (Sort's left side: how far a card is sent out), it has no lines: the
// answer only sets how far, and `setting` is passed so the app can word the picker for it.
export type PickerSetting = { value: string | null }
let openPicker: ((ids: readonly string[], setting?: PickerSetting) => void) | null = null
let picked: string[] = []
let forSetting = false
export function setBoomerangPickerOpener(open: ((ids: readonly string[], setting?: PickerSetting) => void) | null) {
  openPicker = open
}
export function cmdPickBoomerang(ids: readonly string[] = targets()) {
  if (ids.length === 0 || !openPicker) return
  holdEditing()
  picked = [...ids]
  forSetting = false
  openPicker(picked)
}
// The picker for how far Sort's left side sends a card out.
export function cmdPickBoomerangDistance() {
  if (!openPicker) return
  picked = []
  forSetting = true
  openPicker([], { value: null })
}

// The day the targets are out until, when they share one: what the picker opens on.
export function targetDue(ids: readonly string[] = targets()): string | null {
  const { all } = usePad.getState()
  const days = new Set(ids.map((id) => all[id]?.due ?? null))
  const day = days.size === 1 ? [...days][0]! : null
  // A recurring item's template is out for good, which is no day to open on.
  return day === FOREVER ? null : day
}

// Whether any of the targets is out on a boomerang: the picker offers Back now then, even when
// they are out until different days (a recurring item's template is out for good, not out).
export function targetsOut(ids: readonly string[] = targets()): boolean {
  const { all } = usePad.getState()
  return ids.some((id) => isBoomeranged(all[id]) && all[id]!.due !== FOREVER)
}

// The day a line is out until, in words, counted from the day this moment belongs to: the
// chip on a card (Sort's, the new item's).
export function dueWords(due: string, now: Date = new Date()): string {
  return dueLabel(due, dayOf(now, hoursIfOpen()?.day.getState().start ?? 0))
}

// What the picker's answer does, with the line the app shows afterwards. `today` is the day
// the picker counted from. NOW is the picker's "Now"; null is its "No reminder", offered
// for lines that have one.
export function cmdApplyBoomerang(due: string | null, today: string): string {
  if (forSetting) {
    forSetting = false
    if (due !== null) rememberDistance(today, due)
    return ''
  }
  const ids = picked.length ? picked : targets()
  picked = []
  // A template picked with them keeps its rule.
  if (due === null) return cmdClearLater(ids) ? 'No reminder.' : ''
  if (due === NOW) {
    const n = cmdRemindNow(ids)
    return n ? `${n} ${n === 1 ? 'line is' : 'lines are'} in Later, under Now.` : ''
  }
  rememberDistance(today, due)
  const n = cmdBoomerang(due, ids)
  void armDelivery()
  if (n === 0) return ''
  const label = dueLabel(due, today)
  return `${n} ${n === 1 ? 'line is' : 'lines are'} in Later until ${label === 'Tomorrow' ? 'tomorrow' : label}.`
}

// The picker's one-tap days (Kevin, 2026-12-04; four fixed distances before): the days lines
// are out until now, earliest first, each with how many lines come back then, so a line can
// join a day that is already there. Recurring templates (FOREVER) and a day not yet ahead
// (one the delivery has still to make) are left out.
export function boomerangChoices(today: string, all: Rows = usePad.getState().all): { due: string; count: number }[] {
  return boomerangGroups(all)
    .filter((g) => g.due !== FOREVER && g.due > today)
    .map((g) => ({ due: g.due, count: g.lines.length }))
}

// ---- how far the last line was sent --------------------------------------------------------------
// Sort's left button sends a card out without asking for a day (Kevin, 2026-11-29): as far
// as the picker's last answer was from its today (tomorrow until one is given). Kept per device.
const DISTANCE_KEY = 'boomerang.days'
let distance = 1
// The same number for a screen to follow (Sort's left setting).
export const useBoomerangDistance = create<{ days: number }>(() => ({ days: 1 }))
// Sort's left setting sets it by hand.
export function setBoomerangDistance(days: number) {
  if (!(days >= 1)) return
  distance = Math.round(days)
  useBoomerangDistance.setState({ days: distance })
  void getLocalStore().setMeta(DISTANCE_KEY, String(distance)).catch(() => {})
}
function rememberDistance(today: string, due: string) {
  const at = (d: string) => {
    const [y = 1970, m = 1, n = 1] = d.split('-').map(Number)
    return Date.UTC(y, m - 1, n)
  }
  const days = Math.round((at(due) - at(today)) / 86_400_000)
  setBoomerangDistance(days)
}
export async function loadBoomerangDistance(): Promise<void> {
  const days = Number(await getLocalStore().getMeta(DISTANCE_KEY).catch(() => null))
  distance = days >= 1 ? Math.round(days) : 1
  useBoomerangDistance.setState({ days: distance })
}
// The day that distance comes to from `today`.
export function lastBoomerangDue(today: string): string {
  return shiftDay(today, distance)
}
export const lastBoomerangDays = () => distance

// ---- delivery ---------------------------------------------------------------------------------

// When a day starts: the views that go by the day follow it (a reminder whose day has come
// is in Later's Now with nothing written), and the instances of the recurring items whose
// day has come are made (core/repeat.ts). Run after load, after every sync merge, when the
// app comes to the front (refresh) and by a timer set for the next day start that has
// something due. Left out of undo: it is not an edit. Returns 0: no line "comes back" any
// more (until 2026-12-09 this moved the lines that were out back to the Inbox).
export async function deliverBoomerangs(now: Date = new Date()): Promise<number> {
  // A build the server has said is too old makes nothing of rows it may read wrongly.
  if (blocked()) return 0
  refreshDay()
  if (boomerangGroups(usePad.getState().all).length === 0) return 0
  const start = await dayStart()
  const today = boomerangToday(start, now)
  applyQuiet((all, ctx) => deliverRepeats(all, ctx, today, start), 'repeat:deliver')
  refreshDay()
  arm(start, now)
  return 0
}

// One timer, for the moment the earliest day still out starts: a boomerang's day, or the
// day a recurring item is next due. With a template in the table it never waits past the
// next day start, since crossing an instance out can make the day after one. A timer cannot
// wait longer than about 24 days, so a day further off is looked at again when that runs out.
let timer: ReturnType<typeof setTimeout> | null = null
const LONGEST = 2 ** 31 - 1
function arm(start: number, now: Date = new Date()) {
  if (timer !== null) clearTimeout(timer)
  timer = null
  const { all } = usePad.getState()
  const groups = boomerangGroups(all)
  const days = [groups.find((g) => g.due !== FOREVER && g.due > boomerangToday(start, now))?.due, nextRepeatDay(all, start), groups.some((g) => g.due === FOREVER) ? shiftDay(boomerangToday(start, now), 1) : null]
  // Only a day still ahead: what is due already was just delivered, or cannot be.
  const today = boomerangToday(start, now)
  const first = days.filter((d): d is string => !!d && d > today).sort()[0]
  if (!first) return
  const wait = Math.max(1000, dayStartAt(first, start).getTime() - Date.now() + 500)
  timer = setTimeout(() => {
    timer = null
    void deliverBoomerangs()
  }, Math.min(wait, LONGEST))
}
export async function armDelivery() {
  if (boomerangGroups(usePad.getState().all).length) arm(await dayStart())
}

// Tests: no timer left behind.
export function stopBoomerangTimer() {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

// Hours is opened here, after load, and never when this module is imported: an import runs
// before the app has configured Hours' backend and chimes, and the stores would open on the
// in-memory backend with nothing that can chime (2026-11-29 to 2026-12-01, on both apps).
setAfterSettle(() => {
    void deliverBoomerangs().catch(() => {})
})

// The store asks here which day it is: Hours' day, by its day start (midnight until Hours'
// settings are read). A day that is on screen is looked at again every minute.
setDayClock(() => {
  const start = hoursIfOpen()?.day.getState().start ?? 0
  return { day: boomerangToday(start), start }
})
const tick = setInterval(() => refreshDay(), 60_000) as unknown as { unref?: () => void }
tick.unref?.()
