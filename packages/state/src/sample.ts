// What a first visit sees instead of one blank line: a welcome in the Inbox that teaches the
// handful of moves in the app's own voice, with a few of its lines already spread over the
// app (one given to today, one in the hour it is now, one that waits for next week) and one
// small pad, so Today, Hours, Later and the list of pads each hold something the first time
// they are opened. Its lines are ordinary rows; which ones they are is remembered per device
// (SEED_KEY in the store), so the untouched ones can be taken away again: by the person
// (`cmdClearWelcome`) or when an account's own lines arrive (sync.ts).
import { boomerang, createPad, insertOutline, parseOutline, setDone, setLook, setSlot, settleFixedPads, slotKey, todayKey, type NodeRow, type OpCtx, type Rows } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'

// The two lines that depend on what the device is typed on: a keyboard's keys, or a phone's
// toolbar and switch. The second of each pair is the one that is crossed out.
const KEYS = ['Enter starts a new line. Tab nests it under the line above, Shift+Tab brings it back out.', 'Cross a line out from the toolbar, or with Cmd+Enter. Like this one.'] as const
const TOUCH = ['Tap a line to type in it. The toolbar over the keyboard nests it and moves it.', 'Cross a line out with the switch at the right. Like this one.'] as const

export const SAMPLE_TODAY_LINE = 'This line is given to today. Today lists it.'
export const SAMPLE_HOUR_LINE = 'This line is in the hour it is now. Hours opens on it.'
export const SAMPLE_LATER_LINE = 'This one waits until next week. Remind lists it until then.'
export const SAMPLE_PAD = 'Someday'
const SAMPLE_PAD_LOOK = { icon: '🌱', color: 'moss' }
const SAMPLE_PAD_OUTLINE = `A tiny project for a rainy Sunday
Learn to bake bread`

export function sampleOutline(touch = false): string {
  const [typing, crossing] = touch ? TOUCH : KEYS
  return `Welcome to HissyPad
	This is your Inbox. Type anything here and decide later where it goes.
	${typing}
	${crossing}
	Drag a bullet to move a line. Tap a bullet to select it, then tap more bullets.
A line has a when and a where
	When: the clock in the toolbar gives a line a day, an hour, tonight or a repeat.
	Where: Move to… puts it in a pad. ${SAMPLE_PAD} is one, in the list of pads.
	Lines that have a time are at the bottom of this pad, under Scheduled and Later.
Groceries
	Oat milk
	Eggs
	Kitchen towels
${SAMPLE_TODAY_LINE}
${SAMPLE_HOUR_LINE}
${SAMPLE_LATER_LINE}
Too many lines? Sort deals them to you one at a time.
Done reading? Settings has "Clear the welcome".`
}

// The keyboard's wording: also the Paste-in example and what the tests read.
export const SAMPLE_OUTLINE = sampleOutline()
export const SAMPLE_DONE_LINE: string = KEYS[1]

// Whether the welcome is worded for a touch screen. Each app says so before the pad loads
// (the phone always, the web on a device whose pointer is a finger).
let touch = false
export function setSampleTouch(on: boolean) {
  touch = on
}

// The welcome as plain lines of the Inbox: nothing given a time, no pad. For the browser
// tests, which each build the pad they need on top of a known Inbox (the web reads it from
// localStorage, `hissypad.sample` = `plain`; e2e/first-run.spec.ts runs without it).
let plain = false
export function setSamplePlain(on: boolean) {
  plain = on
}

export interface SampleClock {
  // The day Hours is in (a line given to the day, and the day a reminder counts from).
  day: string
  // The moment, for the hour the clock is in.
  now: Date
}

// The sample goes in the Inbox (the root) and one pad after it. What settling the fixed pads
// makes here is part of the seed too, so a device that then signs in to an account drops it
// with the untouched lines.
export function seedSample(rows: Rows, ctx: OpCtx, clock: SampleClock = { day: todayKey(), now: new Date() }): { rows: Rows; ids: string[] } {
  const settled = settleFixedPads(rows, ctx)
  const res = insertOutline(settled, ctx, parseOutline(sampleOutline(touch)), { parentId: null, afterId: null })
  let out = res.rows
  const find = (text: string) => res.ids.find((id) => res.rows[id]!.text === text)
  const done = find(touch ? TOUCH[1] : KEYS[1])
  if (done) {
    // Crossed out, but not by anyone: no doneAt, so no hour lists it as done while it ran.
    out = setDone(out, ctx, [done], true)
    out = { ...out, [done]: { ...out[done]!, doneAt: null } }
  }
  if (plain) return { rows: out, ids: Object.keys(out).filter((id) => !(id in rows)) }
  const today = find(SAMPLE_TODAY_LINE)
  if (today) out = setSlot(out, ctx, [today], clock.day)
  const hour = find(SAMPLE_HOUR_LINE)
  // (day, hour) is the calendar's slot, whatever day Hours draws it in.
  if (hour) out = setSlot(out, ctx, [hour], slotKey(todayKey(clock.now), clock.now.getHours()))
  const later = find(SAMPLE_LATER_LINE)
  if (later) out = boomerang(out, ctx, [later], shiftDay(clock.day, 7), clock.day)
  const pad = createPad(out, ctx, SAMPLE_PAD)
  out = setLook(pad.rows, ctx, pad.padId, SAMPLE_PAD_LOOK)
  out = insertOutline(out, ctx, parseOutline(SAMPLE_PAD_OUTLINE), { parentId: pad.padId, afterId: null }).rows
  return { rows: out, ids: Object.keys(out).filter((id) => !(id in rows)) }
}

// What the sample's lines say, as rows hold them, in either wording, and its pad's name: a
// row of the sample that still says one of these is the sample's, whatever else was done to
// it (sync.ts, and `sampleAsMade` below).
export const SAMPLE_TEXTS: ReadonlySet<string> = new Set(
  [...[sampleOutline(false), sampleOutline(true), SAMPLE_PAD_OUTLINE].flatMap((o) => parseOutline(o).map((l) => l.text)), SAMPLE_PAD],
)

// Whether a row is one of the sample's as it was made: its stamp is the seed's, or its words
// still are (the app stamps a line again without anyone editing it: a neighbour typed in
// Today gives it an order there, a day that starts moves it on). A line of the sample whose
// words were changed is the person's.
export function sampleAsMade(r: NodeRow, seed: Readonly<Record<string, string | number>>): boolean {
  return r.id in seed && (r.updatedAt === seed[r.id] || SAMPLE_TEXTS.has(r.text))
}

// Which rows of the seed nobody has touched and nothing of the person's hangs on: those can
// go. A line the person edited stays, and so does whatever holds a line that is not the
// sample's (removing a row removes what is under it). `seed` is each sample row's id with
// the stamp it was made with.
export function untouchedSeed(rows: Rows, seed: Readonly<Record<string, string | number>>): string[] {
  const keep = new Set<string>()
  for (const r of Object.values(rows) as NodeRow[]) {
    if (r.deletedAt !== null || sampleAsMade(r, seed)) continue
    let cur: string | null = r.id
    while (cur && !keep.has(cur)) {
      keep.add(cur)
      cur = rows[cur]?.parentId ?? null
    }
  }
  return Object.keys(seed).filter((id) => rows[id]?.deletedAt === null && !keep.has(id))
}
