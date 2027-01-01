import { beforeEach, describe, expect, it } from 'vitest'
import { idOf } from '@hissypad/core'
import { resetStore } from './testing'
import { importOutline, loadPad, openPad, usePad } from './store'
import { select } from './selection'
import { cmdLineToPad, cmdNewPad } from './pads'
import { TREE_INBOX, treeLines } from './tree'

const said = (folded?: ReadonlySet<string>) => treeLines(usePad.getState().all, folded).map((l) => `${'  '.repeat(l.depth)}${l.top ? '# ' : ''}${l.text}${l.sub ? ' (pad)' : ''}`)

describe('the full tree', () => {
  beforeEach(async () => {
    resetStore('loose\n  under it')
    await loadPad()
  })

  it('lists the Inbox, then every pad, each with everything under it', () => {
    cmdNewPad('Work')
    importOutline('trip\n\tflights\nother', 'top')
    const trip = idOf(usePad.getState().rows, 'trip')
    select([trip], trip)
    cmdLineToPad()
    openPad(null)
    expect(said()).toEqual(['# Inbox', '  loose', '    under it', '# Work', '  trip (pad)', '    flights', '  other'])
  })

  it('folds a pad, the Inbox or a line, and says how many lines are under each', () => {
    const w = cmdNewPad('Work')
    importOutline('trip\n\tflights\nother', 'top')
    const all = usePad.getState().all
    const trip = idOf(usePad.getState().rows, 'trip')
    expect(said(new Set([TREE_INBOX, trip]))).toEqual(['# Inbox', '# Work', '  trip', '  other'])
    expect(said(new Set([w]))).toEqual(['# Inbox', '  loose', '    under it', '# Work'])
    const lines = treeLines(all)
    expect(lines.find((l) => l.id === TREE_INBOX)!.kids).toBe(1)
    expect(lines.find((l) => l.id === w)!.kids).toBe(2)
    expect(lines.find((l) => l.id === trip)!.kids).toBe(1)
  })
})
