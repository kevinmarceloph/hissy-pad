// A recurring item's rule, as core's repeat.ts reads, writes and counts it, repeated here
// because a function cannot import core (as capture's shape.ts repeats the slot's shapes).
// No Deno API and no import, so apps/web/src/mcp.test.ts holds every function here to core's:
// change the two together.

export type Unit = 'd' | 'w' | 'm' | 'y'
export type Keep = 'reuse' | 'replace' | 'add'
export interface Rule {
  mode: 'every' | 'after'
  n: number
  unit: Unit
  keep: Keep
  on: number[]
  weeks: number[]
  days: number[]
  from: string
  next: string
  slot: string | null
  at: string
}
export type Choice = Pick<Rule, 'mode' | 'n' | 'unit' | 'keep'> & { on?: readonly number[]; weeks?: readonly number[]; days?: readonly number[] }

export const DATA_VERSION = 2 // core's version.ts: the newest shape of a rule this code reads
export const LAST = -1        // the last day of a month in `on`, the last week of one in `weeks`
export const REPEAT_DAY = '9999-01-01'
const MAX_N = 999
const MAX_SLOT_HOURS = 24
const UNITS: readonly Unit[] = ['d', 'w', 'm', 'y']
const KEEPS: readonly Keep[] = ['reuse', 'replace', 'add']
const DAY = /^\d{4}-\d{2}-\d{2}$/

// ---- days --------------------------------------------------------------------------------------

function parts(day: string): [number, number, number] {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return [y, m, d]
}
// The calendar's day for numbers that may run over (the 32nd, month 13), `month` from 0.
function dateOf(y: number, month: number, d: number): Date {
  const date = new Date(Date.UTC(2000, 0, 1))
  date.setUTCFullYear(y, month, d)
  return date
}
function key(y: number, m: number, d: number): string {
  const date = dateOf(y, m - 1, d)
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}
const weekdayOf = (y: number, month: number, d: number) => dateOf(y, month, d).getUTCDay()
const lastOf = (y: number, month: number) => dateOf(y, month + 1, 0).getUTCDate()
const shiftDay = (day: string, by: number) => { const [y, m, d] = parts(day); return key(y, m, d + by) }

export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = parts(a)
  const [by, bm, bd] = parts(b)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000)
}
// A day moved on by n units. A month or a year on from the 31st (or Feb 29) is the last day
// of a shorter month.
export function addUnits(day: string, n: number, unit: Unit): string {
  const [y, m, d] = parts(day)
  if (unit === 'd') return key(y, m, d + n)
  if (unit === 'w') return key(y, m, d + 7 * n)
  const months = unit === 'm' ? n : 12 * n
  return key(y, m + months, Math.min(d, lastOf(y, m - 1 + months)))
}
type Falls = Pick<Rule, 'from' | 'n' | 'unit'> & { on?: readonly number[]; weeks?: readonly number[]; days?: readonly number[] }
function chosen(r: Falls): boolean {
  if (r.unit === 'w') return !!r.on?.length
  return r.unit === 'm' && (!!r.on?.length || (!!r.weeks?.length && !!r.days?.length))
}
const nth = (r: Falls, k: number) => addUnits(r.from, k * r.n, r.unit)
// The days a rule with chosen days falls on in its k-th week (or month) counted from the
// one the count started in, in order. A week starts on Monday.
function periodDays(r: Falls, k: number): string[] {
  const [y, m, d] = parts(r.from)
  if (r.unit === 'w') {
    const monday = d - ((weekdayOf(y, m - 1, d) + 6) % 7) + 7 * r.n * k
    return r.on!.map((weekday) => key(y, m, monday + ((weekday + 6) % 7))).sort()
  }
  const month = m - 1 + r.n * k
  const last = lastOf(y, month)
  const dates = (r.on ?? []).map((day) => (day === LAST ? last : Math.min(day, last)))
  if (r.weeks?.length && r.days?.length) {
    const starts = weekdayOf(y, month, 1)
    for (const weekday of r.days) {
      const first = 1 + ((weekday - starts + 7) % 7)
      for (const week of r.weeks) dates.push(week === LAST ? first + 7 * Math.floor((last - first) / 7) : first + 7 * (week - 1))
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
export const nextAfter = (r: Falls, day: string): string => onOrAfter(r, shiftDay(day, 1))

// ---- hours -------------------------------------------------------------------------------------

interface Run { day: string; hour: number; hours: number }
const hourKey = (day: string, hour: number, hours = 1) => {
  const base = `${day}T${String(hour).padStart(2, '0')}`
  return hours > 1 ? `${base}+${Math.min(hours, MAX_SLOT_HOURS)}` : base
}
function parseRun(slot: string): Run | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})(?:\+(\d{1,2}))?$/.exec(slot)
  if (!m) return null
  const hour = Number(m[2])
  const hours = m[3] === undefined ? 1 : Number(m[3])
  if (hour < 0 || hour > 23 || hours < 1 || hours > MAX_SLOT_HOURS) return null
  return { day: m[1]!, hour, hours }
}
// A slot's runs of hours: none for a day alone, a night or anything that is no hour.
export function runsOf(slot: string | null | undefined): Run[] {
  if (!slot) return []
  const runs = slot.split(',').map(parseRun)
  return runs.every((r) => r !== null) ? (runs as Run[]) : []
}
function hoursOfSlot(slot: string | null): string[] {
  const out: string[] = []
  for (const p of runsOf(slot)) {
    for (let i = 0; i < p.hours; i++) {
      const h = p.hour + i
      const k = hourKey(shiftDay(p.day, Math.floor(h / 24)), h % 24)
      if (!out.includes(k)) out.push(k)
    }
  }
  return out
}
function slotOf(keys: readonly string[]): string | null {
  const runs: string[] = []
  let run: Run | null = null
  let next = ''
  for (const k of [...new Set(keys)].sort()) {
    const p = parseRun(k)
    if (!p || p.hours !== 1) continue
    if (run && k === next && run.hours < MAX_SLOT_HOURS) run.hours++
    else {
      if (run) runs.push(hourKey(run.day, run.hour, run.hours))
      run = p
    }
    next = p.hour === 23 ? hourKey(shiftDay(p.day, 1), 0) : hourKey(p.day, p.hour + 1)
  }
  if (run) runs.push(hourKey(run.day, run.hour, run.hours))
  return runs.length ? runs.join(',') : null
}
// A slot moved by whole days, hour for hour.
export function shiftSlot(slot: string | null, days: number): string | null {
  if (!slot || days === 0) return slot
  return slotOf(hoursOfSlot(slot).map((k) => {
    const p = parseRun(k)!
    return hourKey(shiftDay(p.day, days), p.hour)
  }))
}
// The day of Hours a slot starts in: an hour before the day start is still the day before.
export function slotStartDay(slot: string | null, start: number): string | null {
  const first = runsOf(slot)[0]
  if (!first) return null
  return first.hour < start ? shiftDay(first.day, -1) : first.day
}
// The hours of a line under a template, as they are kept: on the day that never comes.
export function keptSlot(slot: string | null): string | null {
  const first = runsOf(slot)[0]
  return first ? shiftSlot(slot, daysBetween(first.day, REPEAT_DAY)) : null
}

// ---- the rule ----------------------------------------------------------------------------------

function cleanOn(mode: unknown, unit: Unit, on: unknown): number[] {
  if (mode !== 'every' || !Array.isArray(on) || (unit !== 'w' && unit !== 'm')) return []
  const [low, high] = unit === 'w' ? [0, 6] : [1, 31]
  const order = (d: number) => (d === LAST ? 32 : d)
  return [...new Set(on.filter((d): d is number => Number.isInteger(d) && ((d >= low && d <= high) || (unit === 'm' && d === LAST))))].sort((a, b) => order(a) - order(b))
}
function cleanNth(mode: unknown, unit: Unit, weeks: unknown, days: unknown): { weeks: number[]; days: number[] } {
  if (mode !== 'every' || unit !== 'm' || !Array.isArray(weeks) || !Array.isArray(days)) return { weeks: [], days: [] }
  const order = (w: number) => (w === LAST ? 5 : w)
  const w = [...new Set(weeks.filter((x): x is number => Number.isInteger(x) && ((x >= 1 && x <= 4) || x === LAST)))].sort((a, b) => order(a) - order(b))
  const d = [...new Set(days.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 6))].sort((a, b) => a - b)
  return w.length && d.length ? { weeks: w, days: d } : { weeks: [], days: [] }
}
export function clean(c: Choice): Pick<Rule, 'mode' | 'n' | 'unit' | 'keep' | 'on' | 'weeks' | 'days'> {
  const mode = c.mode === 'after' ? 'after' : 'every'
  const unit = UNITS.includes(c.unit) ? c.unit : 'w'
  return {
    mode,
    n: Math.min(MAX_N, Math.max(1, Math.round(c.n) || 1)),
    unit,
    keep: KEEPS.includes(c.keep) ? c.keep : 'reuse',
    on: cleanOn(mode, unit, c.on),
    ...cleanNth(mode, unit, c.weeks, c.days),
  }
}
// A rule's text read: null for none, and 'newer' for one a later build wrote in a shape
// this code does not know, which nothing here may write over (core's `unread`).
export function parseRule(text: string | null | undefined): Rule | 'newer' | null {
  if (!text) return null
  let v: (Partial<Rule> & { v?: unknown }) | null
  try { v = JSON.parse(text) } catch { return null }
  if (!v || typeof v !== 'object') return null
  if (typeof v.v === 'number' && v.v > DATA_VERSION) return Number.isInteger(v.v) ? 'newer' : null
  if (v.mode !== 'every' && v.mode !== 'after') return null
  if (!UNITS.includes(v.unit as Unit)) return null
  if (typeof v.n !== 'number' || !Number.isInteger(v.n) || v.n < 1 || v.n > MAX_N) return null
  if (typeof v.from !== 'string' || !DAY.test(v.from) || typeof v.next !== 'string' || !DAY.test(v.next)) return null
  return {
    mode: v.mode,
    n: v.n,
    unit: v.unit as Unit,
    keep: KEEPS.includes(v.keep as Keep) ? (v.keep as Keep) : 'reuse',
    on: cleanOn(v.mode, v.unit as Unit, v.on),
    ...cleanNth(v.mode, v.unit as Unit, v.weeks, v.days),
    from: v.from,
    next: v.next,
    slot: typeof v.slot === 'string' && runsOf(v.slot).length ? v.slot : null,
    at: typeof v.at === 'string' && DAY.test(v.at) ? v.at : v.from,
  }
}
// The keys always in this order: every writer of the same rule writes the same text.
export function formatRule(r: Rule): string {
  const nthDays = r.weeks?.length && r.days?.length ? { weeks: r.weeks, days: r.days, v: 2 } : {}
  return JSON.stringify({ mode: r.mode, n: r.n, unit: r.unit, keep: r.keep, on: r.on, from: r.from, next: r.next, slot: r.slot, at: r.at, ...nthDays })
}

// The rule of a line made recurring (core's makeRepeat): a line with an hour starts the
// count on that hour's day and gives every instance the same hours; any other starts today.
export function newRule(choice: Choice, slot: string | null, today: string, start: number): Rule {
  const day = slotStartDay(slot, start)
  const from = day && day > today ? day : today
  const base = { ...clean(choice), from }
  return { ...base, next: base.mode === 'every' ? nextAfter(base, from) : from, slot: day ? shiftSlot(slot, daysBetween(day, from)) : null, at: from }
}
// A rule changed (core's setRepeat): the count keeps the day it started at, and the next
// day is the first one the new rule falls on after today.
export function changedRule(was: Rule, choice: Choice, today: string): Rule {
  const c = clean(choice)
  const base = { ...was, ...c }
  const next = c.mode === 'every' ? (was.from > today ? onOrAfter(base, was.from) : nextAfter(base, today)) : was.from > today ? was.from : today
  return { ...base, next }
}

// ---- words -------------------------------------------------------------------------------------

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEKS: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [LAST]: 'last' }
const UNIT_WORD: Record<Unit, string> = { d: 'day', w: 'week', m: 'month', y: 'year' }
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const ordinal = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`
// The rule in words, for an answer.
export function ruleWords(r: Pick<Rule, 'mode' | 'n' | 'unit' | 'on' | 'weeks' | 'days'>): string {
  const span = r.n === 1 ? UNIT_WORD[r.unit] : `${r.n} ${UNIT_WORD[r.unit]}s`
  if (r.mode === 'after') return `${r.n === 1 ? `a ${span}` : span} after the last one is done`
  let on = ''
  if (r.unit === 'w' && r.on.length) on = ` on ${list(r.on.map((d) => WEEKDAYS[d]!))}`
  else if (r.unit === 'm' && r.weeks.length && r.days.length) on = ` on the ${list(r.weeks.map((w) => WEEKS[w]!))} ${list(r.days.map((d) => WEEKDAYS[d]!))}`
  else if (r.unit === 'm' && r.on.length) on = ` on ${list(r.on.map((d) => (d === LAST ? 'the last day' : `the ${ordinal(d)}`)))}`
  return `every ${span}${on}`
}
