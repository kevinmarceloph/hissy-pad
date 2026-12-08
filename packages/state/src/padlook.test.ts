// A pad is a category: its own icon and color are what its lines are drawn with.
import { beforeEach, describe, expect, it } from 'vitest'
import { idOf, lookKey } from '@hissypad/core'
import { resetStore } from './testing'
import { loadPad, openPad, usePad } from './store'
import { undo } from './history'
import { select } from './selection'
import { cmdMoveTo, cmdNewPad, cmdSetLook, cmdSetPadCategory, cmdSetPadHidden, padList } from './pads'
import { lineCategories } from './hours/line-categories'

const all = () => usePad.getState().all
const id = (text: string) => idOf(all(), text)

describe('a pad’s own look', () => {
  let work = ''
  beforeEach(async () => {
    resetStore('A\n  A1\nB')
    await loadPad()
    work = cmdNewPad('Work')
    openPad(null)
  })

  it('is set on the pad row, cleaned, and undone', () => {
    cmdSetLook(work, { icon: ' 💼 extra', color: 'moss' })
    expect([all()[work]!.icon, all()[work]!.color]).toEqual(['💼', 'moss'])
    undo()
    expect([all()[work]!.icon, all()[work]!.color]).toEqual([null, null])
  })

  it('is listed as a category under the pad’s id, and follows a rename and a removal', () => {
    cmdSetLook(work, { icon: '💼', color: 'moss' })
    expect(lineCategories.getState().byId[work]).toMatchObject({ id: work, label: 'Work', icon: '💼', color: 'moss' })
    cmdSetLook(work, { icon: null, color: null })
    expect(lineCategories.getState().byId[work]).toBeUndefined()
  })

  it('a pad with an icon and no color is drawn in stone', () => {
    cmdSetLook(work, { icon: 'W' })
    expect(lineCategories.getState().byId[work]).toMatchObject({ icon: 'W', color: 'stone' })
  })

  it('a line moved into the pad is drawn with it, and so is what is under it', () => {
    cmdSetLook(work, { icon: '💼', color: 'moss' })
    select([id('A')], id('A'))
    cmdMoveTo({ padId: work, subId: null })
    expect(lookKey(all(), id('A'))).toBe(work)
    expect(lookKey(all(), id('A1'))).toBe(work)
    expect(lookKey(all(), id('B'))).toBeNull()
  })

  it('wins over the pad’s old category in the list of pads', () => {
    cmdSetPadCategory(work, 'cat-old')
    expect(padList(all()).find((p) => p.id === work)!.category).toBe('cat-old')
    cmdSetLook(work, { color: 'rose' })
    expect(padList(all()).find((p) => p.id === work)!.category).toBe(work)
  })

  it('a pad can be hidden and listed again', () => {
    cmdSetPadHidden(work, true)
    expect(all()[work]!.hidden).toBe(true)
    cmdSetPadHidden(work, false)
    expect(all()[work]!.hidden).toBe(false)
  })
})
