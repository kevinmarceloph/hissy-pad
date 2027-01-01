import { resetStore } from './testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { idOf, shape } from '@hissypad/core'
import { loadPad, openPad, usePad } from './store'
import { undo } from './history'
import { edit, select } from './selection'
import { cmdToggleCollapsed } from './commands'
import { cmdDeleteSelection } from './commands'
import { cmdNewPad, cmdMoveToPad } from './pads'
import { lineAbilities, lineActionById, lineKeyAction } from './actions'
import { cmdPullBegin, cmdPullUnder, pullable, setPullFinder } from './pull'
import { search } from './search'

const all = () => usePad.getState().all
const id = (text: string) => idOf(all(), text)

describe('pull a line in as a sub item', () => {
  beforeEach(async () => {
    resetStore('A\n  A1\nB\n  B1\n    B2\nC')
    await loadPad()
    setPullFinder(null)
  })

  it('the line goes under the target, after its last sub item, with what is under it, in one undo step', () => {
    expect(cmdPullUnder(id('B'), id('A'))).toBe(true)
    expect(shape(usePad.getState().rows)).toBe('A\n  A1\n  B\n    B1\n      B2\nC')
    undo()
    expect(shape(usePad.getState().rows)).toBe('A\n  A1\nB\n  B1\n    B2\nC')
  })

  it('a line comes from another pad, and a folded target opens', async () => {
    const a = id('A')
    const c = id('C')
    const w = cmdNewPad('Work')
    openPad(null)
    select([c], c)
    cmdMoveToPad(w)
    expect(all()[c]!.parentId).toBe(w)
    select([a], a)
    cmdToggleCollapsed()
    expect(all()[a]!.collapsed).toBe(true)
    expect(cmdPullUnder(c, a)).toBe(true)
    expect(all()[a]!.collapsed).toBe(false)
    expect(shape(usePad.getState().rows)).toBe('A\n  A1\n  C\nB\n  B1\n    B2')
  })

  it('leaves out the line itself, what it is under, its own sub items, pads and archived lines', () => {
    const w = cmdNewPad('Work')
    openPad(null)
    expect(pullable(id('A'), id('A'))).toBe(false)
    expect(pullable(id('A1'), id('A'))).toBe(false) // one of its sub items already
    expect(pullable(id('B'), id('B2'))).toBe(false) // B2 is under B
    expect(pullable(id('B1'), id('B2'))).toBe(false)
    expect(pullable(w, id('A'))).toBe(false)
    expect(pullable(id('B2'), id('A'))).toBe(true)
    expect(cmdPullUnder(id('B'), id('B2'))).toBe(false)
    const c = id('C')
    select([c], c)
    cmdDeleteSelection()
    expect(pullable(c, id('A'))).toBe(false)
    // Search lists only what can go there.
    const hits = search(all(), 'b', null).groups.flatMap((g) => g.hits).filter((h) => pullable(h.id, id('B1')))
    expect(hits.map((h) => h.text)).toEqual([]) // B2 is B1's already, B is over it, B1 is itself
  })

  it('the toolbar asks the app for Search with the one target, and not for two', () => {
    const open = vi.fn()
    setPullFinder(open)
    const a = id('A')
    edit(a, 0)
    expect(cmdPullBegin()).toBe(true)
    expect(open).toHaveBeenCalledWith(a)
    select([a, id('C')], a)
    expect(cmdPullBegin()).toBe(false)
    const can = lineAbilities(usePad.getState().rows, [a, id('C')])
    expect(lineActionById('pull', can)).toBeNull()
    expect(lineKeyAction('p', lineAbilities(usePad.getState().rows, [a]))?.id).toBe('pull')
  })
})
