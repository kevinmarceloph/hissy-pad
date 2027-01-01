// Recurring items, after Things (Kevin, 2026-11-27). A line made recurring gets a template:
// a copy of it, with everything under it, kept at the root for good in a section of its own:
// below the days of the boomerangs by rank, and drawn last in Today and in Hours' Schedule
// (since 2026-12-01; in the Inbox until then). The template carries the rule in `repeat` (JSON) and is
// "out" forever (`due` is FOREVER), so no pad's own lines count it and Sort never deals it,
// the way they leave out a boomerang. What the user works on are instances: copies of the
// template's tree, each with `origin` set to the template's id. The line that was made
// recurring is the first one.
//
// Two kinds of rule:
//   every  a new instance every n days (weeks, months, years), whatever happened to the
//          last. `keep` says what becomes of one that is still open: 'reuse' brings it back
//          as the new one, 'replace' archives it for a fresh copy, 'add' leaves both.
//          'reuse' keeps a day to one instance: with the day's own made ahead, or several
//          open, only one is the day's and the others stay where they are, late.
//   after  a new instance n days after the last one was crossed out (or archived).
//
// Instances are made when a day starts (deliverRepeats, run with the boomerangs' delivery).
// Every device makes them, so what is made has to be the same everywhere: an instance's ids
// come from the template's ids and the day (derivedId), and its rows are stamped with the
// moment that day started, as a boomerang's delivery is.
import type { NodeRow, OpCtx, Rows } from './types'
import { buildIndex, byOutline, descendantIds, isLive, topmost } from './tree'
import { insertAt, lastPinned, remove } from './ops'
import { onRepeatDay, REPEAT_DAY, slotHours, slotHoursLabel, slotKey, slotOfHours, slotRuns, parseSlot } from './slot'
import { dayStartAt, dueLabel, FOREVER } from './boomerang'
import { dayOf, shiftDay } from './hours/day'
import { isPadNode, isSubPad } from './pads'
import { DATA_VERSION } from './version'

export type RepeatMode = 'every' | 'after'
export type RepeatUnit = 'd' | 'w' | 'm' | 'y'
export type RepeatKeep = 'reuse' | 'replace' | 'add'

export interface Repeat {
  mode: RepeatMode
  n: number            // every n units, 1 or more
  unit: RepeatUnit
  keep: RepeatKeep     // 'every' only: what becomes of an instance still open when the next is due
  on: number[]         // 'every' only, the days it falls on: weekdays for weeks (0 is Sunday), days of the month for months (1-31, a short month's last day for one past it, and LAST_DAY for the last day whatever the month); none: the day the count started on
  weeks: number[]      // 'every' in months only (Kevin, 2026-12-15, as a calendar has it): which of the month's weeks, 1-4 and LAST_WEEK, for the weekdays in `days`: "the third Tuesday", "the last Friday". Read with `days`; one without the other is nothing
  days: number[]       // the weekdays (0 is Sunday) of `weeks`
  from: string         // 'YYYY-MM-DD': the day the count starts at; 'every' falls on from + k·n units
  next: string         // 'every': the day of the next instance. 'after': the earliest day for one
  slot: string | null  // the hours an instance is put in, as they fall for the day `at`
  at: string           // the day (Hours' day) `slot` is written for
}

// What the picker sets; the days are worked out.
export type RepeatChoice = Pick<Repeat, 'mode' | 'n' | 'unit' | 'keep'> & { on?: readonly number[]; weeks?: readonly number[]; days?: readonly number[] }
// The last day of a month in `on`, and the last week of one in `weeks`.
export const LAST_DAY = -1
export const LAST_WEEK = -1
export const MONTH_WEEKS: readonly number[] = [1, 2, 3, 4, LAST_WEEK]
export const REPEAT_DEFAULT: RepeatChoice = { mode: 'every', n: 1, unit: 'w', keep: 'reuse' }
export const REPEAT_UNITS: readonly RepeatUnit[] = ['d', 'w', 'm', 'y']
export const REPEAT_KEEPS: readonly RepeatKeep[] = ['reuse', 'replace', 'add']
export const REPEAT_MAX = 999

const DAY = /^\d{4}-\d{2}-\d{2}$/

// The version of the data's shapes a rule needs to be read (`v` in its text; none is 1): the
// one that brought the newest thing it uses, not the one of the build that wrote it, so a
// rule with nothing new in it stays every build's to change (version.ts).
function ruleNeeds(r: Pick<Repeat, 'weeks' | 'days'>): number {
  return r.weeks?.length && r.days?.length ? 2 : 1
}
// A rule a later build wrote in a shape this one does not know (Kevin, 2026-12-15: an old
// build read "the third Tuesday" as a date, and wrote the rule back without its weekdays).
// Such a rule is no rule here: nothing is made from it, and nothing may write over it or the
// line that carries it (`unread`, `keepUnread`).
export function repeatNewer(text: string | null | undefined, version: number = DATA_VERSION): boolean {
  if (!text || !text.includes('"v"')) return false
  try {
    const v = (JSON.parse(text) as { v?: unknown } | null)?.v
    return typeof v === 'number' && Number.isInteger(v) && v > version
  } catch {
    return false
  }
}
// A line this build shows and does not change: it carries a rule from a later build.
export const unread = (r: NodeRow | undefined): boolean => r !== undefined && r.repeat !== null && repeatNewer(r.repeat)

// The table an edit made, with the lines this build cannot read put back as they were: such
// a line itself, whatever was done to it, and a line under one that the edit removed. Run by
// the store on every edit, with the rows that changed. The same table when nothing was put back.
export function keepUnread(all: Rows, edited: Rows, changed: readonly NodeRow[]): Rows {
  let out = edited
  for (const r of changed) {
    const was = all[r.id]
    if (!was) continue
    let held = unread(was)
    if (!held && r.deletedAt !== was.deletedAt) {
      for (let up = was.parentId, n = 0; up !== null && n < 64; up = all[up]?.parentId ?? null, n++) {
        if (unread(all[up])) { held = true; break }
      }
    }
    if (held) out = { ...out, [r.id]: was }
  }
  return out
}

export function parseRepeat(text: string | null | undefined): Repeat | null {
  if (!text) return null
  let v: Partial<Repeat>
  try {
    v = JSON.parse(text) as Partial<Repeat>
  } catch {
    return null
  }
  if (!v || typeof v !== 'object') return null
  const needs = (v as { v?: unknown }).v
  if (typeof needs === 'number' && needs > DATA_VERSION) return null
  if (v.mode !== 'every' && v.mode !== 'after') return null
  if (!REPEAT_UNITS.includes(v.unit as RepeatUnit)) return null
  if (typeof v.n !== 'number' || !Number.isInteger(v.n) || v.n < 1 || v.n > REPEAT_MAX) return null
  if (typeof v.from !== 'string' || !DAY.test(v.from) || typeof v.next !== 'string' || !DAY.test(v.next)) return null
  const slot = typeof v.slot === 'string' && slotRuns(v.slot).length ? v.slot : null
  return {
    mode: v.mode,
    n: v.n,
    unit: v.unit as RepeatUnit,
    keep: REPEAT_KEEPS.includes(v.keep as RepeatKeep) ? (v.keep as RepeatKeep) : 'reuse',
    on: cleanOn(v.mode, v.unit as RepeatUnit, v.on),
    ...cleanNth(v.mode, v.unit as RepeatUnit, v.weeks, v.days),
    from: v.from,
    next: v.next,
    slot,
    at: typeof v.at === 'string' && DAY.test(v.at) ? v.at : v.from,
  }
}

// The keys always in this order: two devices that write the same rule write the same text.
// The days a rule can fall on, for its unit: sorted, each once. Only a schedule in weeks or
// months has any.
function cleanOn(mode: unknown, unit: RepeatUnit, on: unknown): number[] {
  if (mode !== 'every' || !Array.isArray(on) || (unit !== 'w' && unit !== 'm')) return []
  const [low, high] = unit === 'w' ? [0, 6] : [1, 31]
  // The last day sorts after the dates, where it falls.
  const order = (d: number) => (d === LAST_DAY ? 32 : d)
  return [...new Set(on.filter((d): d is number => Number.isInteger(d) && ((d >= low && d <= high) || (unit === 'm' && d === LAST_DAY))))].sort((a, b) => order(a) - order(b))
}
// The weekdays of chosen weeks of a month: both lists or neither, sorted, each once.
function cleanNth(mode: unknown, unit: RepeatUnit, weeks: unknown, days: unknown): { weeks: number[]; days: number[] } {
  if (mode !== 'every' || unit !== 'm' || !Array.isArray(weeks) || !Array.isArray(days)) return { weeks: [], days: [] }
  const order = (w: number) => (w === LAST_WEEK ? 5 : w)
  const w = [...new Set(weeks.filter((x): x is number => Number.isInteger(x) && ((x >= 1 && x <= 4) || x === LAST_WEEK)))].sort((a, b) => order(a) - order(b))
  const d = [...new Set(days.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 6))].sort((a, b) => a - b)
  return w.length && d.length ? { weeks: w, days: d } : { weeks: [], days: [] }
}

export function formatRepeat(r: Repeat): string {
  // `weeks` and `days` only when the rule has them: a rule from before reads the same text.
  // `v` beside them: the version a build has to know to read the rule (ruleNeeds).
  const nth = r.weeks?.length && r.days?.length ? { weeks: r.weeks, days: r.days, v: ruleNeeds(r) } : {}
  return JSON.stringify({ mode: r.mode, n: r.n, unit: r.unit, keep: r.keep, on: r.on, from: r.from, next: r.next, slot: r.slot, at: r.at, ...nth })
}

export function isTemplate(r: NodeRow | undefined): boolean {
  return isLive(r) && !r.pad && parseRepeat(r.repeat) !== null
}

// ---- days --------------------------------------------------------------------------------------

function parts(day: string): [number, number, number] {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return [y, m, d]
}
function key(y: number, m: number, d: number): string {
  const date = new Date(y, m - 1, d)
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
// Whole days from one day to another, on the calendar.
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = parts(a)
  const [by, bm, bd] = parts(b)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000)
}
// A day moved on by n units. A month or a year on from the 31st (or Feb 29) is the last day
// of a shorter month.
export function addUnits(day: string, n: number, unit: RepeatUnit): string {
  const [y, m, d] = parts(day)
  if (unit === 'd') return key(y, m, d + n)
  if (unit === 'w') return key(y, m, d + 7 * n)
  const months = unit === 'm' ? n : 12 * n
  const last = new Date(y, m - 1 + months + 1, 0).getDate()
  return key(y, m - 1 + months + 1, Math.min(d, last))
}
// The k-th day an 'every' rule falls on, counted from `from` so the 31st does not drift.
type Falls = Pick<Repeat, 'from' | 'n' | 'unit'> & { on?: readonly number[]; weeks?: readonly number[]; days?: readonly number[] }
// Whether the rule has days of its own to fall on, in place of the day the count started on.
function chosen(r: Falls): boolean {
  if (r.unit === 'w') return !!r.on?.length
  return r.unit === 'm' && (!!r.on?.length || (!!r.weeks?.length && !!r.days?.length))
}
function nth(r: Falls, k: number): string {
  return addUnits(r.from, k * r.n, r.unit)
}
// The days a rule with chosen days falls on in its k-th week (or month) counted from the
// one the count started in, in order. A week starts on Monday.
function periodDays(r: Falls, k: number): string[] {
  const [y, m, d] = parts(r.from)
  if (r.unit === 'w') {
    const monday = d - ((new Date(y, m - 1, d).getDay() + 6) % 7) + 7 * r.n * k
    return r.on!.map((weekday) => key(y, m, monday + ((weekday + 6) % 7))).sort()
  }
  const month = m - 1 + r.n * k
  const last = new Date(y, month + 1, 0).getDate()
  const dates = (r.on ?? []).map((day) => (day === LAST_DAY ? last : Math.min(day, last)))
  // The weekdays of the chosen weeks: the first of each in the month, then whole weeks on;
  // the last week's is the last one the month has.
  if (r.weeks?.length && r.days?.length) {
    const starts = new Date(y, month, 1).getDay()
    for (const weekday of r.days) {
      const first = 1 + ((weekday - starts + 7) % 7)
      for (const week of r.weeks) dates.push(week === LAST_WEEK ? first + 7 * Math.floor((last - first) / 7) : first + 7 * (week - 1))
    }
  }
  return [...new Set(dates)].sort((a, b) => a - b).map((day) => key(y, month + 1, day))
}
// The first day the rule falls on that is not before `day`.
export function onOrAfter(r: Falls, day: string): string {
  if (chosen(r)) {
    const target = day > r.from ? day : r.from
    const span = r.unit === 'w' ? 7 * r.n : 31 * r.n
    for (let k = Math.max(0, Math.floor(daysBetween(r.from, target) / span) - 1); ; k++) {
      const hit = periodDays(r, k).find((d) => d >= target)
      if (hit) return hit
    }
  }
  if (day <= r.from) return r.from
  const gone = daysBetween(r.from, day)
  const span = r.unit === 'd' ? r.n : r.unit === 'w' ? 7 * r.n : r.unit === 'm' ? 31 * r.n : 366 * r.n
  let k = Math.max(0, Math.floor(gone / span) - 1)
  while (nth(r, k) < day) k++
  return nth(r, k)
}
// The first day the rule falls on after `day`.
export function nextAfter(r: Falls, day: string): string {
  return onOrAfter(r, shiftDay(day, 1))
}

// A slot moved by whole days, hour for hour.
export function shiftSlot(slot: string | null, days: number): string | null {
  if (!slot || days === 0) return slot
  return slotOfHours(slotHours(slot).map((k) => {
    const p = parseSlot(k)!
    return slotKey(shiftDay(p.day, days), p.hour)
  }))
}
// The day of Hours a slot starts in: an hour before the day start is still the day before.
export function slotStartDay(slot: string | null, start: number): string | null {
  const first = slotRuns(slot)[0]
  if (!first) return null
  return first.hour < start ? shiftDay(first.day, -1) : first.day
}
// A slot moved, hour for hour, so that it starts in the day `day` of Hours: how the hours
// of a template's line become the hours of its copy for a day, and how an instance that is
// used again takes its hours along.
export function slotOnDay(slot: string | null, day: string, start: number): string | null {
  const from = slotStartDay(slot, start)
  return from ? shiftSlot(slot, daysBetween(from, day)) : null
}
// The hours of a line under a template, as they are kept: on the day that never comes, by
// the calendar day of the first hour (the day start is not known where the rows are settled).
function kept(slot: string | null): string | null {
  const first = slotRuns(slot)[0]
  return first ? shiftSlot(slot, daysBetween(first.day, REPEAT_DAY)) : null
}
// The hours of the instance for a day.
export function repeatSlot(r: Repeat, day: string = r.next): string | null {
  return shiftSlot(r.slot, daysBetween(r.at, day))
}

// ---- words -------------------------------------------------------------------------------------

const UNIT_WORDS: Record<RepeatUnit, [string, string]> = { d: ['day', 'days'], w: ['week', 'weeks'], m: ['month', 'months'], y: ['year', 'years'] }
export function unitWord(unit: RepeatUnit, n: number): string {
  return UNIT_WORDS[unit][n === 1 ? 0 : 1]
}
// "Every week", "Every 2 weeks", "3 days after it is done".
export function repeatLabel(r: Pick<Repeat, 'mode' | 'n' | 'unit'> & { on?: readonly number[]; weeks?: readonly number[]; days?: readonly number[] }): string {
  const span = r.n === 1 ? unitWord(r.unit, 1) : `${r.n} ${unitWord(r.unit, r.n)}`
  if (r.mode !== 'every') return `${r.n === 1 ? `A ${span}` : span} after it is done`
  const on = cleanOn(r.mode, r.unit, r.on)
  const nth = cleanNth(r.mode, r.unit, r.weeks, r.days)
  // Weekdays from Monday, as the picker lists them.
  const weekdays = (days: readonly number[]) => WEEKDAYS.filter((w) => days.includes(w.day)).map((w) => w.name).join(', ')
  if (r.unit === 'w') return on.length ? `Every ${span} on ${weekdays(on)}` : `Every ${span}`
  // "on the 1st, 15th, last day", "on the first, third Tue".
  const said = [
    ...(on.length ? [on.map((d) => (d === LAST_DAY ? 'last day' : ordinal(d))).join(', ')] : []),
    ...(nth.weeks.length ? [`${nth.weeks.map((w) => WEEK_WORDS[w]).join(', ')} ${weekdays(nth.days)}`] : []),
  ]
  return said.length ? `Every ${span} on the ${said.join(' and the ')}` : `Every ${span}`
}
export const WEEK_WORDS: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [LAST_WEEK]: 'last' }
// The weekdays in the order they are offered, Monday first; `day` is what a rule stores.
export const WEEKDAYS: readonly { day: number; name: string }[] = [
  { day: 1, name: 'Mon' }, { day: 2, name: 'Tue' }, { day: 3, name: 'Wed' }, { day: 4, name: 'Thu' }, { day: 5, name: 'Fri' }, { day: 6, name: 'Sat' }, { day: 0, name: 'Sun' },
]
export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}
export const KEEP_WORDS: Record<RepeatKeep, string> = { reuse: 'Use it again', replace: 'Replace it', add: 'Add another' }

// ---- the rows ----------------------------------------------------------------------------------

// The template a row belongs to and how: the template itself, or an instance whose template
// still stands. An instance whose template is gone (archived, or no longer recurring) reads
// as an ordinary line.
export interface RepeatLink {
  role: 'template' | 'instance'
  templateId: string
  rule: Repeat
}
export function repeatLink(all: Rows, id: string): RepeatLink | null {
  const r = all[id]
  if (!r || r.pad) return null
  if (isTemplate(r)) return { role: 'template', templateId: r.id, rule: parseRepeat(r.repeat)! }
  const t = r.origin ? all[r.origin] : undefined
  if (isLive(r) && isTemplate(t)) return { role: 'instance', templateId: t!.id, rule: parseRepeat(t!.repeat)! }
  return null
}

// A copy of one line with the live lines under it: open, in no hour, on no pin, out on
// nothing. `idOf` names each copy; a row that is already in the table is left as it is.
// `slotOf` gives the hours of the copy of a line under `src` (the top's are the caller's).
function copyTree(all: Rows, src: string, top: Pick<NodeRow, 'id' | 'parentId' | 'rank'>, idOf: (id: string) => string, stamp: string, slotOf: (slot: string | null) => string | null): NodeRow[] {
  const index = buildIndex(all)
  const out: NodeRow[] = []
  const ids = new Map<string, string>([[src, top.id]])
  for (const id of [src, ...descendantIds(index, src)]) {
    const s = all[id]!
    const copyId = id === src ? top.id : idOf(id)
    ids.set(id, copyId)
    out.push({
      ...s,
      id: copyId,
      parentId: id === src ? top.parentId : (ids.get(index.parentOf.get(id) ?? '') ?? top.id),
      rank: id === src ? top.rank : s.rank,
      done: false, doneAt: null, doing: false, pad: false, slot: id === src ? null : slotOf(s.slot), pinned: false, countHidden: false, icon: null, color: null, hidden: false, padType: null, listed: null, home: id === src ? null : s.home, laterRank: null, slotRank: null,
      due: null, fresh: false, repeat: null, origin: null,
      updatedAt: stamp, deletedAt: null, trashed: false,
    })
  }
  return out
}

// Where a template can be: a top-level line of the Inbox, of a pad or of a sub-pad, so it
// has a pad like any line (Kevin, 2026-12-09; at the root only before).
function atPlace(all: Rows, parentId: string | null): boolean {
  if (parentId === null) return true
  const p = all[parentId]
  return isPadNode(p) || isSubPad(all, p)
}
// The line at the top level of its place that `id` is, or is under.
function placeTop(all: Rows, id: string): NodeRow {
  let r = all[id]!
  for (let hops = 0; hops < 1000 && !atPlace(all, r.parentId); hops++) {
    const p = all[r.parentId!]
    if (!isLive(p)) break
    r = p
  }
  return r
}

// Make a line recurring: its template goes right after it in its pad (after the top-level
// line it is under, when it is a sub item), and the line itself is the first instance. A line with an hour starts the count on that hour's day and gives
// every instance the same hours; any other starts today. Pad rows and templates are left
// alone. Returns the template's id, '' when nothing was made.
export function makeRepeat(all: Rows, ctx: OpCtx, id: string, choice: RepeatChoice, today: string, start: number): { rows: Rows; templateId: string } {
  const row = all[id]
  if (!isLive(row) || row.pad || row.repeat) return { rows: all, templateId: '' }
  let out = all
  const spot = placeTop(all, id)
  const later = atPlace(all, spot.parentId) ? spot.parentId : null
  const day = slotStartDay(row.slot, start)
  const from = day && day > today ? day : today
  const base = { ...clean(choice), from }
  const rule: Repeat = { ...base, next: choice.mode === 'every' ? nextAfter(base, from) : from, slot: day ? shiftSlot(row.slot, daysBetween(day, from)) : null, at: from }
  const placed = insertAt(out, ctx, { parentId: later, afterId: later === spot.parentId ? spot.id : null }, row.text)
  out = placed.rows
  const top = out[placed.newId]!
  const stamp = ctx.now()
  // The lines under it keep their hours, as hours of no day.
  const copies = copyTree(out, id, top, () => ctx.newId(), stamp, kept)
  const next: Record<string, NodeRow> = { ...out }
  for (const c of copies) next[c.id] = c
  next[top.id] = { ...next[top.id]!, due: FOREVER, repeat: formatRepeat(rule) }
  // As it is now: placing the template may have re-ranked it, when the line is at the root itself.
  next[id] = { ...next[id]!, origin: top.id, updatedAt: ctx.now() }
  return { rows: next, templateId: top.id }
}

// One rule for several lines (Kevin, 2026-12-15): each line that does not repeat yet becomes
// a recurring item of its own, and one that already does (a template, or an instance of
// one) has its template's rule changed. A line picked with a line it is under is left to
// that one: it is part of its item.
export function repeatMany(all: Rows, ctx: OpCtx, ids: readonly string[], choice: RepeatChoice, today: string, start: number): Rows {
  let out = all
  const set = new Set<string>()
  for (const id of topmost(buildIndex(all), ids)) {
    const link = repeatLink(out, id)
    if (!link) out = makeRepeat(out, ctx, id, choice, today, start).rows
    else if (!set.has(link.templateId)) {
      set.add(link.templateId)
      out = setRepeat(out, ctx, link.templateId, choice, today)
    }
  }
  return out
}

function clean(c: RepeatChoice): Pick<Repeat, 'mode' | 'n' | 'unit' | 'keep' | 'on' | 'weeks' | 'days'> {
  return {
    mode: c.mode === 'after' ? 'after' : 'every',
    n: Math.min(REPEAT_MAX, Math.max(1, Math.round(c.n) || 1)),
    unit: REPEAT_UNITS.includes(c.unit) ? c.unit : 'w',
    keep: REPEAT_KEEPS.includes(c.keep) ? c.keep : 'reuse',
    on: cleanOn(c.mode === 'after' ? 'after' : 'every', REPEAT_UNITS.includes(c.unit) ? c.unit : 'w', c.on),
    ...cleanNth(c.mode === 'after' ? 'after' : 'every', REPEAT_UNITS.includes(c.unit) ? c.unit : 'w', c.weeks, c.days),
  }
}

function writeRule(all: Rows, ctx: OpCtx, id: string, rule: Repeat): Rows {
  const text = formatRepeat(rule)
  const r = all[id]!
  return r.repeat === text ? all : { ...all, [id]: { ...r, repeat: text, updatedAt: ctx.now() } }
}

// Change a template's rule. The count keeps the day it started at; the next day is the
// first one the new rule falls on after today (or the start, while that is still ahead).
export function setRepeat(all: Rows, ctx: OpCtx, templateId: string, choice: RepeatChoice, today: string): Rows {
  const t = all[templateId]
  const was = isTemplate(t) ? parseRepeat(t!.repeat) : null
  if (!was) return all
  const c = clean(choice)
  const base = { ...was, ...c }
  const next = c.mode === 'every' ? (was.from > today ? onOrAfter(base, was.from) : nextAfter(base, today)) : was.from > today ? was.from : today
  return writeRule(all, ctx, templateId, { ...base, next })
}

// The hours a template's instances are put in, from the hour picker: `slot` is where the
// next one goes. A slot on a day still ahead moves the next instance (and the count) to
// that day; null takes the hours off.
export function setRepeatSlot(all: Rows, ctx: OpCtx, templateId: string, slot: string | null, today: string, start: number): Rows {
  const t = all[templateId]
  const was = isTemplate(t) ? parseRepeat(t!.repeat) : null
  if (!was) return all
  const day = slotStartDay(slot, start)
  if (!day) return writeRule(all, ctx, templateId, { ...was, slot: null })
  if (day > today) return writeRule(all, ctx, templateId, { ...was, slot, at: day, from: day, next: day })
  return writeRule(all, ctx, templateId, { ...was, slot, at: day })
}

// A template is an ordinary line of the Inbox again. Its instances stay as they are.
export function stopRepeat(all: Rows, ctx: OpCtx, templateId: string): Rows {
  const t = all[templateId]
  if (!t || !t.repeat || unread(t)) return all
  return { ...all, [templateId]: { ...t, repeat: null, due: t.due === FOREVER ? null : t.due, updatedAt: ctx.now() } }
}

// Instances cut loose from their templates: ordinary lines from here on. An 'after' rule
// counts from today, as if its instance had been done, so the next one still comes.
export function unlinkRepeat(all: Rows, ctx: OpCtx, ids: Iterable<string>, today: string): Rows {
  let out = all
  for (const id of ids) {
    const r = out[id]
    if (!r || !r.origin) continue
    const t = out[r.origin]
    const rule = isTemplate(t) ? parseRepeat(t!.repeat) : null
    out = { ...out, [id]: { ...r, origin: null, updatedAt: ctx.now() } }
    if (rule && rule.mode === 'after' && isLive(r) && !r.done) {
      const next = addUnits(today, rule.n, rule.unit)
      if (next > rule.next) out = writeRule(out, ctx, t!.id, { ...rule, next })
    }
  }
  return out
}

// Keep the templates where they belong. Over the rows given (all of them when none are):
//   1. A template is a top-level line of the Inbox, a pad or a sub-pad, out for good: `due`
//      is FOREVER, it is in no hour and on no pin. One that is anywhere else (nested, made
//      a pad) is no template any more: it loses its rule.
//   2. A line out for good with no rule is not out.
//   3. A line under a template that is put in an hour keeps the hours and not the day
//      (REPEAT_DAY in slot.ts); taken out from under it, it is in no hour.
// The store runs it after every edit and every sync merge.
export function settleRepeats(all: Rows, ctx: OpCtx, touched?: Iterable<string>): Rows {
  let out = all
  const ids = touched ? [...touched] : Object.keys(all)
  let tree: ReturnType<typeof buildIndex> | null = null
  const atRoot = (id: string) => atPlace(all, (tree ??= buildIndex(all)).parentOf.get(id) ?? null)
  for (const id of ids) {
    const r = out[id]
    if (!r || r.deletedAt !== null) continue
    // (A rule from a later build is left as it is, wherever its line is.)
    if (unread(r)) continue
    if (r.repeat) {
      if (r.pad || !atRoot(id) || !parseRepeat(r.repeat)) out = { ...out, [id]: { ...r, repeat: null, due: r.due === FOREVER ? null : r.due, updatedAt: ctx.now() } }
      else if (r.due !== FOREVER || r.slot !== null || r.pinned) out = { ...out, [id]: { ...r, due: FOREVER, slot: null, pinned: false, updatedAt: ctx.now() } }
    } else if (r.due === FOREVER) out = { ...out, [id]: { ...r, due: null, updatedAt: ctx.now() } }
  }
  // Rule 3: the lines under a template keep their hours on the day that never comes, and a
  // line anywhere else has no hours there. The rows given are looked at with what is under them.
  let under = ids
  if (touched) {
    const index = buildIndex(out)
    under = [...new Set(ids.flatMap((id) => (out[id] ? [id, ...descendantIds(index, id)] : [])))]
  }
  for (const id of under) {
    const r = out[id]
    if (!r || r.deletedAt !== null || !r.slot || r.repeat) continue
    const inside = inTemplate(out, id)
    if (inside && !onRepeatDay(r.slot)) out = { ...out, [id]: { ...r, slot: kept(r.slot), updatedAt: ctx.now() } }
    else if (!inside && onRepeatDay(r.slot)) out = { ...out, [id]: { ...r, slot: null, updatedAt: ctx.now() } }
  }
  return out
}

// Whether a line is a template or sits under one: its hours are for the copies made of it.
export function inTemplate(all: Rows, id: string): boolean {
  let r = all[id]
  for (let hops = 0; r && hops < 1000; hops++) {
    if (isTemplate(r)) return true
    if (r.parentId === null) return false
    r = all[r.parentId]
  }
  return false
}

// ---- delivery ----------------------------------------------------------------------------------

// An id made from two strings, the same on every device: a template's row and a day give
// the row of that day's instance. Shaped like a uuid, which is what the server's column is.
export function derivedId(a: string, b: string): string {
  const text = `${a}|${b}`
  const h = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35]
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h[0] = Math.imul(h[0]! ^ c, 0x01000193)
    h[1] = Math.imul(h[1]! ^ c, 0x85ebca6b) ^ (h[0]! >>> 13)
    h[2] = Math.imul(h[2]! ^ c, 0xc2b2ae35) ^ (h[1]! >>> 16)
    h[3] = Math.imul(h[3]! ^ c, 0x27d4eb2f) ^ (h[2]! >>> 15)
  }
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) {
      let x = h[i]! ^ h[(i + 1) % 4]!
      x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
      x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35)
      h[i] = x ^ (x >>> 16)
    }
  }
  const hex = h.map((x) => (x! >>> 0).toString(16).padStart(8, '0')).join('')
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

// The top rows made from a template, archived ones too.
function instancesOf(all: Rows, templateId: string): NodeRow[] {
  const out: NodeRow[] = []
  for (const id in all) {
    const r = all[id]!
    if (r.origin === templateId && !r.pad && !r.repeat) out.push(r)
  }
  return out
}

// The day an 'after' rule's next instance is for, or null while one is still open: n units
// after the last one was crossed out or archived, and never before the rule's own day.
function afterDay(all: Rows, t: NodeRow, rule: Repeat, start: number): string | null {
  let ended: string | null = null
  for (const r of instancesOf(all, t.id)) {
    if (r.deletedAt === null && !r.done) return null
    const when = r.deletedAt === null ? r.doneAt ?? r.updatedAt : r.done && r.doneAt ? r.doneAt : r.deletedAt
    const day = dayOf(new Date(when), start)
    if (ended === null || day > ended) ended = day
  }
  if (ended === null) return rule.next
  const due = addUnits(ended, rule.n, rule.unit)
  return due > rule.next ? due : rule.next
}

// The earliest day a template has an instance to make, or null: what the delivery's timer
// waits for.
export function nextRepeatDay(all: Rows, start: number): string | null {
  let first: string | null = null
  for (const id in all) {
    const t = all[id]!
    if (!isTemplate(t)) continue
    const rule = parseRepeat(t.repeat)!
    const day = rule.mode === 'every' ? rule.next : afterDay(all, t, rule, start)
    if (day && (first === null || day < first)) first = day
  }
  return first
}

// An 'every' rule's missed days are made up one by one only where each is its own item.
const CATCH_UP = 30

// Make the instances whose day has come (`today` is the day that holds this moment, by the
// day start). Each goes to the top of Today, under its pins, marked fresh; one with hours
// goes on to Today's Scheduled section. The rows are stamped with the moment the instance's
// day started and named by derivedId, so every device that makes the delivery writes the
// same rows. Returns `all` itself when nothing was due.
export function deliverRepeats(all: Rows, ctx: OpCtx, today: string, start: number): Rows {
  let out = all
  const templates = Object.values(all).filter(isTemplate).sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1))
  // The last one made ends up on top, so the list is walked from its end.
  for (const t of templates.reverse()) {
    const rule = parseRepeat(t.repeat)!
    if (rule.mode === 'after') {
      const day = afterDay(out, t, rule, start)
      if (day && day <= today) {
        out = spawn(out, t, rule, day, start)
      }
      continue
    }
    if (rule.next > today) continue
    const days: string[] = []
    let next = rule.next
    for (let i = 0; next <= today && i < 5000; i++) {
      days.push(next)
      next = nextAfter(rule, next)
    }
    for (const day of rule.keep === 'add' ? days.slice(-CATCH_UP) : days.slice(-1)) {
      const at = stampFor(day, start)
      // The one made ahead for this day (spawnUpcoming) is the day's instance, not one left open.
      const own = derivedId(t.id, day)
      // Nor is one made ahead for a later day (the day's own was ended before its day came,
      // 2026-12-27): it waits for its day, and is not this day's to reuse or replace.
      let open = instancesOf(out, t.id).filter((r) => r.deletedAt === null && !r.done && r.id !== own)
      if (open.length) {
        const later = aheadIds(t.id, rule, day)
        open = open.filter((r) => !later.has(r.id))
      }
      if (rule.keep === 'reuse' && open.length) {
        // One instance a day: the one made ahead for this day is it, when it is still in the
        // pads, and otherwise the latest of the open ones is used again. Any other open one
        // stays where it is, late (2026-12-09: each was moved into the day's hours, beside
        // the one made ahead, so an instance crossed out and reopened gave the hour two).
        if (out[own] && out[own]!.deletedAt === null) continue
        const latest = open.reduce((a, r) => ((r.slot ?? '') > (a.slot ?? '') || ((r.slot ?? '') === (a.slot ?? '') && r.id > a.id) ? r : a))
        for (const r of [latest]) {
          // Stamped just after the row's own last write, not with the day's start (2026-12-15):
          // a device that had not yet heard the instance was crossed out elsewhere, where the
          // next one was made ahead, brought it back with a stamp that beat the crossing out,
          // and the day had two. This way any edit made since, on any device, wins over the
          // reuse, and every device that reuses the same row still writes the same one.
          const stamp = justAfter(r.updatedAt)
          // It stays where it is, in its pad (2026-12-09; moved to the top of the Inbox before).
          out = { ...out, [r.id]: { ...out[r.id]!, fresh: true, due: null, laterRank: null, slot: repeatSlot(rule, day) ?? day, slotRank: null, updatedAt: stamp } }
          // The lines under it that are in an hour move to the same hours of the new day.
          for (const id of descendantIds(buildIndex(out), r.id)) {
            const d = out[id]!
            const slot = slotOnDay(d.slot, day, start)
            if (d.slot && slot !== d.slot) out = { ...out, [id]: { ...d, slot, updatedAt: justAfter(d.updatedAt) } }
          }
        }
        continue
      }
      if (rule.keep === 'replace' && open.length) out = remove(out, { ...ctx, now: () => at }, open.map((r) => r.id))
      out = spawn(out, t, rule, day, start)
    }
    const at = stampFor(days.at(-1)!, start)
    out = writeRule(out, { ...ctx, now: () => (at > t.updatedAt ? at : ctx.now()) }, t.id, { ...rule, next })
  }
  return spawnUpcoming(out, ctx, today, start)
}

// The next instance, made as soon as none is open (Kevin, 2026-12-04: "when the current
// instance is done, generate the next one so I see it in Upcoming"): for each template whose
// instances are all done or archived, the one for its next day, given to that day, so the
// day's view lists it under Upcoming. Only a day still ahead: one due today or before is the
// delivery's. Named by derivedId like the delivery's, so the delivery takes it as that day's
// instance and no device makes it twice; stamped now, since its day has not started.
// `templateIds` limits it to those templates (commit hands the ones whose instance changed,
// and with them `revive`, since the user just crossed one out: see spawn).
export function spawnUpcoming(all: Rows, ctx: OpCtx, today: string, start: number, templateIds?: Iterable<string>, revive = false): Rows {
  let out = all
  const ids = templateIds ? [...new Set(templateIds)] : Object.keys(all)
  for (const id of ids) {
    const t = out[id]
    if (!isTemplate(t)) continue
    const rule = parseRepeat(t!.repeat)!
    let day = rule.mode === 'every' ? rule.next : afterDay(out, t!, rule, start)
    if (!day || day <= today) continue
    if (instancesOf(out, t!.id).some((r) => r.deletedAt === null && !r.done)) continue
    // The one for that day was made ahead and ended before its day came (Kevin, 2026-12-27:
    // one cancelled ahead of its day made nothing): the next is for the day after it.
    const there = (d: string) => !!out[derivedId(t!.id, d)] && !(revive && out[derivedId(t!.id, d)]!.trashed)
    for (let i = 0; i < AHEAD && there(day); i++) day = stepDay(rule, day)
    const made = spawn(out, t!, rule, day, start, ctx.now(), revive)
    // No dot: it has not come back from anywhere.
    const top = derivedId(t!.id, day)
    out = made !== out && made[top] ? { ...made, [top]: { ...made[top]!, fresh: false } } : made
  }
  return out
}

// The day a rule has after `day`: the schedule's next, or so long after for a rule that waits.
function stepDay(rule: Repeat, day: string): string {
  return rule.mode === 'every' ? nextAfter(rule, day) : addUnits(day, rule.n, rule.unit)
}
// How many days past its next one a rule is looked ahead for instances ended before their day.
const AHEAD = 60
// The names of the instances a template has, or would have, on the days after `day`.
function aheadIds(templateId: string, rule: Repeat, day: string): Set<string> {
  const ids = new Set<string>()
  for (let i = 0, d = stepDay(rule, day); i < AHEAD; i++, d = stepDay(rule, d)) ids.add(derivedId(templateId, d))
  return ids
}

// A stamp one millisecond after another: for a write that follows from a row as this device
// has it and must lose to anything written since.
function justAfter(stamp: string): string {
  return new Date(new Date(stamp).getTime() + 1).toISOString()
}
function stampFor(day: string, start: number): string {
  return dayStartAt(day, start).toISOString()
}
// An instance lands at the top of its template's place (the Inbox, a pad or a sub-pad),
// under the pins, given to its day (2026-12-09; at the top of the Inbox before).
function todayPad(all: Rows, t: NodeRow): string | null {
  return t.parentId !== null && isLive(all[t.parentId]) && atPlace(all, t.parentId) ? t.parentId : null
}

// One instance of a template for a day. A row of that name already in the table (another
// device made it, or it was made and then cut loose) is not made again.
// `revive`: a deleted row of that name is made again (an undo leaves one behind: the
// instance made ahead when the last was done, undone with it, and the last done again).
function spawn(all: Rows, t: NodeRow, rule: Repeat, day: string, start: number, stamp?: string, revive = false): Rows {
  const id = derivedId(t.id, day)
  const gone = (r: NodeRow | undefined) => revive && !!r?.trashed
  if (all[id] && !gone(all[id])) return all
  const at = stamp ?? stampFor(day, start)
  const pad = todayPad(all, t)
  const placed = insertAt(all, { now: () => at, newId: () => id }, { parentId: pad, afterId: lastPinned(all, pad) }, t.text)
  const top = placed.rows[id]!
  const next: Record<string, NodeRow> = { ...placed.rows }
  for (const c of copyTree(placed.rows, t.id, top, (src) => derivedId(src, day), at, (slot) => slotOnDay(slot, day, start))) if (c.id === id || !all[c.id] || gone(all[c.id])) next[c.id] = c
  next[id] = { ...next[id]!, origin: t.id, fresh: true, slot: repeatSlot(rule, day) ?? day }
  return next
}

// The hours the schedules will fill on a day still to come (Kevin, 2026-12-01: an "every"
// rule is definite, so a later day's strip of hours shows it before its instance is made):
// each hour key of `day` (Hours' day, starting at `start`) with the template's line that
// will be copied into it. Only schedules: a rule that waits for the last one to be done has
// no day yet. A day whose instance is made already (before the rule's next) gives nothing.
// (Which lines is kept by the table's outline, tree.ts; the rows are the table's own.)
export function comingRepeats(all: Rows, day: string, start: number): Map<string, NodeRow> {
  const ids = byOutline(all, `comingRepeats ${day} ${start}`, () => [...comingIn(all, day, start)].map(([hour, line]) => [hour, line.id] as const))
  return new Map(ids.map(([hour, id]) => [hour, all[id]!]))
}
function comingIn(all: Rows, day: string, start: number): Map<string, NodeRow> {
  const out = new Map<string, NodeRow>()
  let index: ReturnType<typeof buildIndex> | null = null
  const templates = Object.values(all).filter((t) => t.repeat && isTemplate(t)).sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1))
  for (const t of templates) {
    const rule = parseRepeat(t.repeat)!
    if (rule.mode !== 'every' || day < rule.next || onOrAfter(rule, day) !== day) continue
    // Nor on a day whose instance was made ahead (2027-01-01: one cancelled before its day
    // still showed in that day's hours as coming): open, it is in its own hours; ended, the
    // day has none.
    if (all[derivedId(t.id, day)]) continue
    const put = (slot: string | null, line: NodeRow) => {
      for (const hour of slotHours(slot)) if (!out.has(hour)) out.set(hour, line)
    }
    put(repeatSlot(rule, day), t)
    for (const id of descendantIds((index ??= buildIndex(all)), t.id)) {
      const line = all[id]!
      if (isLive(line) && line.slot) put(slotOnDay(line.slot, day, start), line)
    }
  }
  return out
}

// "Every 2 weeks, next Fri, Dec 11 at 9am" for a template's row and the picker: the rule, the
// day of the next instance, and the hours its instances are put in, if it has any.
export function repeatNote(all: Rows, templateId: string, today: string, start: number): string {
  const t = all[templateId]
  const rule = isTemplate(t) ? parseRepeat(t!.repeat) : null
  if (!rule) return ''
  let day = rule.mode === 'every' ? rule.next : afterDay(all, t!, rule, start)
  // One made ahead for that day and ended before it came (cancelled, crossed out, archived)
  // is not the next: the one after it is, as spawnUpcoming has it.
  const over = (d: string) => { const r = all[derivedId(t!.id, d)]; return !!r && d > today && (r.done || r.deletedAt !== null) }
  for (let i = 0; day && i < AHEAD && over(day); i++) day = stepDay(rule, day)
  const hours = slotHoursLabel(rule.slot)
  if (!day) return hours ? `${repeatLabel(rule)}, at ${hours}` : repeatLabel(rule)
  const label = day <= today ? 'today' : dueLabel(day, today)
  return `${repeatLabel(rule)}, next ${label === 'Tomorrow' ? 'tomorrow' : label}${hours ? ` at ${hours}` : ''}`
}
