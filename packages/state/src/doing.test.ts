// The Focus view (Kevin, 2026-12-23): the store's focus following the lines being done.
import { resetStore } from './testing'
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf, setState, shape } from '@hissypad/core'
import { applyAll, closeDoing, closeFocus, doingShown, focusShown, loadPad, openDoing, usePad, zoomTo } from './store'
import { undo } from './history'
import { cmdEnter, cmdSetText, cmdToggleDone } from './commands'
import { edit } from './selection'
import { cmdFocus, cmdToggleFocus } from './focus'
import { doingCount } from './pads'
import { lineAbilities } from './actions'

const st = () => usePad.getState()
const id = (text: string) => idOf(st().all, text)
const mark = (texts: string[], state: 'open' | 'doing' | 'done') =>
  applyAll((all, ctx) => setState(all, ctx, texts.map((t) => idOf(all, t)), state), { label: 'test' })

describe('the Focus view', () => {
  beforeEach(async () => {
    resetStore('A\n  A1\n    A1a\n  A2\nB\n  B1\nC')
    await loadPad()
  })

  it('lists every line being done, each with what is under it', () => {
    mark(['A1', 'A1a', 'B'], 'doing')
    expect(doingCount(st().all)).toBe(2)
    openDoing()
    expect(doingShown()).toBe(true)
    expect(focusShown()).toBe(true)
    expect(shape(st().rows)).toBe('A1\n  A1a\nB\n  B1')
    closeDoing()
    expect(focusShown()).toBe(false)
    expect(shape(st().rows)).toBe('A\n  A1\n    A1a\n  A2\nB\n  B1\nC')
  })

  it('is up with nothing being done, and takes a line as it is marked doing', () => {
    openDoing()
    expect(doingShown()).toBe(true)
    expect(focusShown()).toBe(false)
    mark(['C'], 'doing')
    expect(focusShown()).toBe(true)
    expect(shape(st().rows)).toBe('C')
  })

  it('lets go of a line that is done, or open again', () => {
    mark(['A1', 'B', 'C'], 'doing')
    openDoing()
    edit(id('B'))
    cmdToggleDone()
    expect(shape(st().rows)).toBe('A1\n  A1a\nC')
    expect(st().editing).toBeNull()
    expect(st().all[id('B')]!.done).toBe(true)
    mark(['A1'], 'open')
    expect(shape(st().rows)).toBe('C')
    usePad.setState({ selection: [id('C')], anchorId: id('C'), focusId: id('C') })
    mark(['C'], 'open')
    expect(st().selection).toEqual([])
    expect(focusShown()).toBe(false)
    expect(doingShown()).toBe(true)
    undo()
    expect(shape(st().rows)).toBe('C')
  })

  it('shows a doing line under one that left', () => {
    mark(['A', 'A1'], 'doing')
    openDoing()
    expect(st().focused).toEqual([id('A')])
    mark(['A'], 'done')
    expect(shape(st().rows)).toBe('A1\n  A1a')
  })

  it('a line typed at the top level is being done too, beside the line before it', () => {
    mark(['B'], 'doing')
    openDoing()
    cmdEnter(id('B1'), 2)
    const made = st().editing!.id
    cmdSetText(made, 'B2')
    expect(st().all[made]!.doing).toBe(false)
    mark(['C'], 'doing')
    cmdEnter(id('C'), 1)
    const next = st().editing!.id
    cmdSetText(next, 'D')
    expect(st().all[next]!.doing).toBe(true)
    expect(shape(st().rows)).toBe('B\n  B1\n  B2\nC\nD')
    expect(shape(st().all)).toBe('A\n  A1\n    A1a\n  A2\nB\n  B1\n  B2\nC\nD')
  })

  it('narrows to the lines the toolbar focuses on, and a card keeps its zoom', () => {
    mark(['A1', 'B'], 'doing')
    openDoing()
    expect(lineAbilities(st().rows, [id('B')]).focused).toBe(false)
    cmdToggleFocus([id('B')])
    expect(st().doing).toBe(false)
    expect(shape(st().rows)).toBe('B\n  B1')
    closeFocus()
    openDoing()
    expect(shape(st().rows)).toBe('A1\n  A1a\nB\n  B1')
    // A card over the view: the store is zoomed into its line until it closes.
    zoomTo(id('C'))
    mark(['A2'], 'doing')
    expect(st().zoomId).toBe(id('C'))
    zoomTo(null)
    expect(st().focused).toEqual([id('A1'), id('A2'), id('B')])
    expect(shape(st().rows)).toBe('A1\n  A1a\nA2\nB\n  B1')
    // Its own lines are not closed as a focus is.
    closeFocus()
    expect(focusShown()).toBe(true)
    cmdFocus([id('A2')])
    expect(st().doing).toBe(false)
  })
})
