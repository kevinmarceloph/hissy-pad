// The first run: what is left of the welcome, clearing it, and the nudge to sign in.
import { beforeEach, describe, expect, it } from 'vitest'
import { insertAt, listPads } from '@hissypad/core'
import { resetStore } from './testing'
import { applyAll, isFirstRun, loadPad, openToday, usePad } from './store'
import { cmdSetText } from './commands'
import { undo } from './history'
import { sampleOutline, setSampleTouch, SAMPLE_PAD, SAMPLE_TODAY_LINE } from './sample'
import { cmdClearWelcome, cmdDismissSyncNudge, loadWelcome, NUDGE_AFTER, ownLines, syncNudgeDue, useWelcome, welcomeLeft } from './welcome'

const all = () => usePad.getState().all
const live = () => Object.values(all()).filter((r) => r.deletedAt === null)
const idOf = (text: string) => live().find((r) => r.text === text)!.id
const type = (text: string) => applyAll((r, ctx) => insertAt(r, ctx, { parentId: null, afterId: null }, text).rows)

describe('the welcome', () => {
  beforeEach(() => {
    setSampleTouch(false)
    resetStore()
  })

  it('is all there after a first load, and none of it is the person`s', async () => {
    await loadPad()
    expect(welcomeLeft()).toBe(live().length)
    expect(ownLines()).toBe(0)
  })

  it('a device with lines of its own has no welcome and is on no first run', async () => {
    resetStore('mine')
    await loadPad()
    expect(isFirstRun()).toBe(false)
    expect(welcomeLeft()).toBe(0)
    expect(cmdClearWelcome()).toBe(0)
    expect(live().map((r) => r.text)).toEqual(['mine'])
  })

  it('clearing it deletes every untouched line and the pad, from Today and Later too, and leaves the Inbox one blank line', async () => {
    await loadPad()
    const n = live().length
    expect(cmdClearWelcome()).toBe(n)
    expect(listPads(all())).toEqual([])
    expect(live().map((r) => r.text)).toEqual([''])
    expect(welcomeLeft()).toBe(0)
    // Deleted, not archived: the lines are under Deleted and in no hour.
    expect(Object.values(all()).filter((r) => r.deletedAt !== null).every((r) => r.trashed)).toBe(true)
    openToday()
    expect(Object.values(usePad.getState().rows).filter((r) => r.text !== '')).toEqual([])
  })

  it('keeps a line whose words were changed, with the header over it, and a line typed under the sample', async () => {
    await loadPad()
    cmdSetText(idOf('Oat milk'), 'Oat milk, the barista one')
    type('my own line')
    cmdClearWelcome()
    expect(live().map((r) => r.text).sort()).toEqual(['Groceries', 'Oat milk, the barista one', 'my own line'])
  })

  it('a sample line the app stamped again without a word changed still goes', async () => {
    await loadPad()
    const id = idOf(SAMPLE_TODAY_LINE)
    applyAll((r, ctx) => ({ ...r, [id]: { ...r[id]!, slotRank: 'a0', updatedAt: ctx.now() } }))
    cmdClearWelcome()
    expect(live().some((r) => r.text === SAMPLE_TODAY_LINE)).toBe(false)
  })

  it('one undo brings it back', async () => {
    await loadPad()
    const n = live().length
    cmdClearWelcome()
    undo()
    expect(live().length).toBe(n)
  })

  it('is worded for a finger on a touch device', async () => {
    setSampleTouch(true)
    await loadPad()
    const texts = live().map((r) => r.text)
    expect(texts.some((t) => t.includes('Tab nests') || t.includes('Cmd+Enter'))).toBe(false)
    const crossed = live().find((r) => r.done)!
    expect(crossed.text).toContain('switch')
    expect(sampleOutline(true)).toContain(SAMPLE_PAD)
    cmdClearWelcome()
    expect(live().map((r) => r.text)).toEqual([''])
  })
})

describe('the nudge to sign in', () => {
  beforeEach(() => resetStore())

  it('shows once the person has typed enough lines, signed out, and never again after an answer', async () => {
    const mem = resetStore()
    await loadPad()
    await loadWelcome()
    expect(syncNudgeDue()).toBe(false)
    for (let i = 0; i < NUDGE_AFTER - 1; i++) type(`line ${i}`)
    expect(syncNudgeDue()).toBe(false)
    type('the tenth')
    expect(ownLines()).toBe(NUDGE_AFTER)
    expect(syncNudgeDue()).toBe(true)
    cmdDismissSyncNudge()
    expect(syncNudgeDue()).toBe(false)
    expect(await mem.getMeta('nudge.sync')).toBe('off')
    // The answer is this device's: read again, it still holds.
    useWelcome.setState({ nudge: null })
    await loadWelcome()
    expect(syncNudgeDue()).toBe(false)
  })

  it('does not show to someone signed in', async () => {
    await loadPad()
    await loadWelcome()
    for (let i = 0; i < NUDGE_AFTER; i++) type(`line ${i}`)
    usePad.setState({ session: { user: { id: 'u' } } as never })
    expect(syncNudgeDue()).toBe(false)
  })
})
