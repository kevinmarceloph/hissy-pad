// What the card of a captured line was last set to (Kevin, 2026-12-16): the pad it was
// moved to, the day and hour or the reminder it was given, and whether its link was kept.
// The next captured line's card opens with the same, already written on the line, so a run
// of captures that go to one place takes no picking. Kept per device. A day is kept with
// the day it was picked on and moves with the days, as Sort's right side does: "tomorrow
// 3pm" stays that. Reset puts all three back: the Inbox, no time, the link kept.
import { create } from 'zustand'
import {
  boomerang, clearLater, daysBetween, daySlot, isLive, isPlace, MAIN_PLACE, moveToPlace, nightKey, nightSlot, setSlot, shiftSlot, type Place,
} from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { applyAll, dayNow, getLocalStore, slotWords, usePad } from './store'
import { cmdCreateEditBegin, createPlaceOf } from './create'
import { placeName } from './pads'
import { dueWords } from './boomerang'

// `slot` is the line's slot as it was on the day `at`; `ahead` how many days after `at`
// its reminder was for (0 is Now). A line has one or the other, or neither.
export interface CaptureDefaults { place: Place; slot: string | null; ahead: number | null; at: string; link: boolean }

export const CAPTURE_DEFAULTS: CaptureDefaults = { place: MAIN_PLACE, slot: null, ahead: null, at: '', link: true }
const KEY = 'capture.defaults'

export const useCaptureDefaults = create<CaptureDefaults>(() => CAPTURE_DEFAULTS)

// Whether anything is remembered: the reset is offered only then.
export function captureDefaultsSet(d: CaptureDefaults = useCaptureDefaults.getState()): boolean {
  return d.place.padId !== null || d.place.subId !== null || d.slot !== null || d.ahead !== null || !d.link
}

export function setCaptureDefaults(d: CaptureDefaults) {
  useCaptureDefaults.setState(d, true)
  void getLocalStore().setMeta(KEY, captureDefaultsSet(d) ? JSON.stringify(d) : '').catch(() => {})
}

const idOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

// What this device kept. whenLineHere waits for it, so a card never opens before it is read.
export async function loadCaptureDefaults(): Promise<void> {
  const raw = await getLocalStore().getMeta(KEY).catch(() => null)
  let d = CAPTURE_DEFAULTS
  try {
    const v = raw ? JSON.parse(raw) as { place?: { padId?: unknown; subId?: unknown }; slot?: unknown; ahead?: unknown; at?: unknown; link?: unknown } | null : null
    if (v && typeof v === 'object') {
      const at = typeof v.at === 'string' ? v.at : ''
      d = {
        place: { padId: idOrNull(v.place?.padId), subId: idOrNull(v.place?.subId) },
        slot: at && typeof v.slot === 'string' && v.slot ? v.slot : null,
        ahead: at && typeof v.ahead === 'number' && Number.isInteger(v.ahead) && v.ahead >= 0 ? v.ahead : null,
        at,
        link: v.link !== false,
      }
    }
  } catch { /* an old setting: back to the defaults */ }
  useCaptureDefaults.setState(d, true)
}

// The remembered slot and reminder on today's terms.
function whenNow(d: CaptureDefaults): { slot: string | null; due: string | null } {
  if (!d.at) return { slot: null, due: null }
  const { day } = dayNow()
  if (d.slot) {
    const by = daysBetween(d.at, day)
    const only = daySlot(d.slot)
    const night = nightSlot(d.slot)
    return { slot: only ? shiftDay(only, by) : night ? nightKey(shiftDay(night, by)) : shiftSlot(d.slot, by), due: null }
  }
  return { slot: null, due: d.ahead !== null ? shiftDay(day, d.ahead) : null }
}

// The remembered three in a few words ("Reading, Tomorrow 3pm, no link"), '' with nothing
// remembered: what the reset says it takes away.
export function captureDefaultsLabel(d: CaptureDefaults = useCaptureDefaults.getState()): string {
  if (!captureDefaultsSet(d)) return ''
  const { all } = usePad.getState()
  const { slot, due } = whenNow(d)
  const said: string[] = []
  if ((d.place.padId !== null || d.place.subId !== null) && isPlace(all, d.place)) said.push(placeName(all, d.place))
  if (slot) said.push(slotWords(slot))
  if (due) said.push(`Later: ${dueWords(due)}`)
  if (!d.link) said.push('no link')
  return said.join(', ')
}

// Open a captured line's card (cmdCreateEditBegin) with what was remembered written on the
// line: its pad, then its day and hour or its reminder. Only a line as a capture leaves it
// (at the top level of the Inbox, with no time): one that was already there and has been
// put somewhere is left where it is. The writes come after the card's undo depth, so
// Cancel takes them back with the rest. The link is the card's own field: it reads
// `link` from here as it opens (each app's useLinkFields).
export function cmdCapturedCardBegin(id: string): number | null {
  const depth = cmdCreateEditBegin(id)
  if (depth === null) return null
  const d = useCaptureDefaults.getState()
  const row = usePad.getState().all[id]!
  if (row.parentId !== null || row.slot !== null || row.due !== null || row.pad) return depth
  const { slot, due } = whenNow(d)
  const { day } = dayNow()
  const moves = (d.place.padId !== null || d.place.subId !== null) && isPlace(usePad.getState().all, d.place)
  if (!moves && !slot && !due) return depth
  applyAll((all, ctx) => {
    let out = moves ? moveToPlace(all, ctx, [id], d.place) : all
    if (slot) out = setSlot(out, ctx, [id], slot)
    else if (due) out = boomerang(out, ctx, [id], due, day)
    return out
  }, { label: 'cmdCapturedCardBegin' })
  return depth
}

// The card's line was given another pad, time or link choice: that is what the next one
// opens with. `include` is the link's box, null for a line with no link, which leaves the
// remembered choice as it was.
export function rememberCapture(id: string, include: boolean | null) {
  const { all } = usePad.getState()
  const row = all[id]
  if (!isLive(row) || row.pad || row.repeat) return
  const { day } = dayNow()
  const was = useCaptureDefaults.getState()
  setCaptureDefaults({
    place: createPlaceOf(all, id),
    slot: row.slot,
    ahead: row.slot === null && row.due !== null ? Math.max(0, daysBetween(day, row.due)) : null,
    at: row.slot !== null || row.due !== null ? day : '',
    link: include ?? was.link,
  })
}

// Reset: nothing is remembered, and the line on the card (when one is given) goes back to
// what a capture makes: in the Inbox, at its top, with no time. Its link is the card's to
// put back.
export function cmdCaptureDefaultsReset(id: string | null = null) {
  setCaptureDefaults(CAPTURE_DEFAULTS)
  const row = id !== null ? usePad.getState().all[id] : undefined
  if (id === null || !isLive(row)) return
  const here = createPlaceOf(usePad.getState().all, id)
  const moves = here.padId !== null || here.subId !== null
  if (!moves && row.slot === null && row.due === null) return
  applyAll((all, ctx) => {
    let out = moves ? moveToPlace(all, ctx, [id], MAIN_PLACE) : all
    if (row.slot !== null) out = setSlot(out, ctx, [id], null)
    if (row.due !== null) out = clearLater(out, ctx, [id])
    return out
  }, { label: 'cmdCaptureDefaultsReset' })
}
