import { resetStore, tableShape } from './testing'
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf, MAIN_PLACE } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { dayNow, loadPad, usePad } from './store'
import { cmdNewPad } from './pads'
import { cmdCreateEnd, cmdCreateMove, createPlaceOf } from './create'
import { cmdBoomerang } from './boomerang'
import { cmdSetSlot } from './hours/slots'
import { whenLineHere } from './capture'
import {
  CAPTURE_DEFAULTS, captureDefaultsLabel, captureDefaultsSet, cmdCapturedCardBegin, cmdCaptureDefaultsReset, loadCaptureDefaults, rememberCapture, setCaptureDefaults, useCaptureDefaults,
} from './captureDefaults'

const st = () => usePad.getState()
const id = (text: string) => idOf(st().all, text)

describe('a captured card remembers the last choices', () => {
  let pad = ''
  beforeEach(async () => {
    resetStore('first\nsecond\nthird')
    await loadPad()
    setCaptureDefaults(CAPTURE_DEFAULTS)
    pad = cmdNewPad('Reading')!
  })

  it('with nothing remembered a card changes nothing', () => {
    const depth = cmdCapturedCardBegin(id('first'))!
    expect(st().past.length).toBe(depth)
    expect(captureDefaultsSet()).toBe(false)
    expect(captureDefaultsLabel()).toBe('')
    cmdCreateEnd(depth, id('first'), true)
  })

  it('the next card opens in the pad and at the time of the last, a day later too', () => {
    const today = dayNow().day
    const depth = cmdCapturedCardBegin(id('first'))!
    cmdCreateMove(id('first'), { padId: pad, subId: null })
    cmdSetSlot(`${shiftDay(today, 1)}T15`, [id('first')])
    rememberCapture(id('first'), false)
    cmdCreateEnd(depth, id('first'), true)
    expect(captureDefaultsSet()).toBe(true)
    expect(captureDefaultsLabel()).toContain('Reading')
    expect(captureDefaultsLabel()).toContain('no link')

    const next = cmdCapturedCardBegin(id('second'))!
    expect(createPlaceOf(st().all, id('second'))).toEqual({ padId: pad, subId: null })
    expect(st().all[id('second')]!.slot).toBe(`${shiftDay(today, 1)}T15`)
    expect(useCaptureDefaults.getState().link).toBe(false)
    // Cancel takes the defaults back off the line with the rest.
    cmdCreateEnd(next, id('second'), false)
    expect(st().all[id('second')]!.parentId).toBeNull()
    expect(st().all[id('second')]!.slot).toBeNull()

    // Picked yesterday: "tomorrow 3pm" is still tomorrow.
    setCaptureDefaults({ ...useCaptureDefaults.getState(), slot: `${today}T15`, at: shiftDay(today, -1) })
    cmdCreateEnd(cmdCapturedCardBegin(id('third'))!, id('third'), true)
    expect(st().all[id('third')]!.slot).toBe(`${shiftDay(today, 1)}T15`)
  })

  it('a reminder is remembered as so many days ahead, and a line with no link keeps the link choice', () => {
    const today = dayNow().day
    setCaptureDefaults({ ...CAPTURE_DEFAULTS, link: false })
    const depth = cmdCapturedCardBegin(id('first'))!
    cmdBoomerang(shiftDay(today, 3), [id('first')])
    rememberCapture(id('first'), null)
    cmdCreateEnd(depth, id('first'), true)
    expect(useCaptureDefaults.getState()).toMatchObject({ slot: null, ahead: 3, at: today, link: false })
    cmdCreateEnd(cmdCapturedCardBegin(id('second'))!, id('second'), true)
    expect(st().all[id('second')]!.due).toBe(shiftDay(today, 3))
    expect(st().all[id('second')]!.slot).toBeNull()
  })

  it('a line that was already put somewhere is left as it is', () => {
    setCaptureDefaults({ ...CAPTURE_DEFAULTS, place: { padId: pad, subId: null } })
    cmdSetSlot(dayNow().day, [id('first')])
    const depth = cmdCapturedCardBegin(id('first'))!
    expect(st().past.length).toBe(depth)
    expect(st().all[id('first')]!.parentId).toBeNull()
    cmdCreateEnd(depth, id('first'), true)
  })

  it('a pad that is gone is no place to open in', () => {
    setCaptureDefaults({ ...CAPTURE_DEFAULTS, place: { padId: 'gone', subId: null } })
    const depth = cmdCapturedCardBegin(id('first'))!
    expect(st().all[id('first')]!.parentId).toBeNull()
    cmdCreateEnd(depth, id('first'), true)
  })

  it('reset forgets all three and puts the line on the card back', () => {
    const today = dayNow().day
    setCaptureDefaults({ place: { padId: pad, subId: null }, slot: today, ahead: null, at: today, link: false })
    const depth = cmdCapturedCardBegin(id('first'))!
    expect(st().all[id('first')]!.parentId).toBe(pad)
    cmdCaptureDefaultsReset(id('first'))
    expect(useCaptureDefaults.getState()).toEqual(CAPTURE_DEFAULTS)
    expect(createPlaceOf(st().all, id('first'))).toEqual(MAIN_PLACE)
    expect(st().all[id('first')]!.slot).toBeNull()
    cmdCreateEnd(depth, id('first'), true)
    expect(tableShape().split('\n')[0]).toBe('first')
  })

  it('is kept on the device and read before a card can open', async () => {
    setCaptureDefaults({ ...CAPTURE_DEFAULTS, place: { padId: pad, subId: null }, link: false })
    await Promise.resolve()
    useCaptureDefaults.setState(CAPTURE_DEFAULTS, true)
    expect(await whenLineHere(id('first'))).toBe(true)
    expect(useCaptureDefaults.getState()).toEqual({ ...CAPTURE_DEFAULTS, place: { padId: pad, subId: null }, link: false })
    setCaptureDefaults(CAPTURE_DEFAULTS)
    await Promise.resolve()
    await loadCaptureDefaults()
    expect(captureDefaultsSet()).toBe(false)
  })
})
