import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { idOf } from '@hissypad/core'
import { loadPad, usePad } from './store'
import { clearSelection, clickSelect, findOnScreen, findStep, cursorSide, cursorTo, cursorToEdge, edit, moveCursor, setCursorMode, toggleCursor, holdEditing, resumeEditing, setCaretReader, neighbor, paintSelect, select, selectAll, selectRange, stepSelection, stopEditing, targets, visibleIds } from './selection'
import { cmdDeleteSelection, cmdToggleCollapsed, cmdToggleDone } from './commands'
import { LINE_ACTIONS, lineAbilities, lineKeyAction } from './actions'
import { resetStore } from './testing'

const id = (text: string) => idOf(usePad.getState().rows, text)
const picked = () => usePad.getState().selection.map((i) => usePad.getState().rows[i]!.text)
const plain = { shift: false, meta: false }

describe('selection and editing', () => {
  beforeEach(async () => {
    resetStore('A\nB\n  B1\n  B2\nC')
    await loadPad()
  })

  it('a tap selects one line; once something is selected a tap toggles; shift ranges from the anchor', () => {
    clickSelect(id('A'), plain)
    expect(picked()).toEqual(['A'])
    clickSelect(id('C'), plain)
    expect(picked()).toEqual(['A', 'C'])
    clickSelect(id('A'), plain)
    expect(picked()).toEqual(['C'])
    clickSelect(id('B'), { shift: true, meta: false })
    expect(picked()).toEqual(['B', 'B1', 'B2', 'C'])
    clearSelection()
    clickSelect(id('B1'), { shift: false, meta: true })
    expect(picked()).toEqual(['B1'])
  })

  it('a command leaves alone a selected line that is not on screen, and writes no row for it', () => {
    // (2026-12-31: Backspace in Future with such a line still selected made a row with no id,
    // and every screen that read the table went blank.)
    const before = usePad.getState().all
    usePad.setState({ selection: ['gone'] })
    expect(targets()).toEqual([])
    cmdDeleteSelection()
    expect(usePad.getState().all).toBe(before)
    const a = id('A')
    usePad.setState({ selection: ['gone', a] })
    expect(targets()).toEqual([a])
    cmdDeleteSelection()
    const all = usePad.getState().all
    expect(Object.keys(all).sort()).toEqual(Object.keys(before).sort())
    for (const key in all) expect(all[key]!.id).toBe(key)
    expect(all[a]!.deletedAt).not.toBeNull()
  })

  it('a dialog gives the caret back where it was, unless something else was gone to meanwhile', () => {
    setCaretReader(() => 1)
    edit(id('B1'), 2)
    holdEditing()
    stopEditing() // the dialog took the focus
    resumeEditing()
    expect(usePad.getState().editing).toMatchObject({ id: id('B1'), caret: 1 })
    // A line selected while it was open (Search went to it) stays selected.
    holdEditing()
    stopEditing()
    select([id('C')], id('C'))
    resumeEditing()
    expect(usePad.getState().editing).toBeNull()
    expect(picked()).toEqual(['C'])
    // Held once: a second close puts nothing back.
    clearSelection()
    resumeEditing()
    expect(usePad.getState().editing).toBeNull()
    // With no reader (the phone) the caret comes back at the line's end.
    setCaretReader(null)
    edit(id('A'), 0)
    holdEditing()
    stopEditing()
    resumeEditing()
    expect(usePad.getState().editing).toMatchObject({ id: id('A'), caret: 'end' })
  })

  it('a swipe down the bullets adds the lines it passes to what was selected, and drawn back takes them off', () => {
    select([id('A')], id('A'))
    const base = usePad.getState().selection
    paintSelect(base, id('B1'), id('C'))
    expect(picked()).toEqual(['A', 'B1', 'B2', 'C'])
    paintSelect(base, id('B1'), id('B2'))
    expect(picked()).toEqual(['A', 'B1', 'B2'])
    paintSelect(base, id('B1'), id('B'))
    expect(picked()).toEqual(['A', 'B', 'B1'])
  })

  it('selection is kept in visible order and skips lines that are not on screen', () => {
    select([id('C'), id('A'), id('A'), 'missing'], id('C'))
    expect(picked()).toEqual(['A', 'C'])
    select([id('B')], id('B'))
    cmdToggleCollapsed()
    expect(visibleIds().map((i) => usePad.getState().rows[i]!.text)).toEqual(['A', 'B', 'C'])
    selectAll()
    expect(picked()).toEqual(['A', 'B', 'C'])
    selectRange('missing', id('C')) // an anchor that is gone: just the focus
    expect(picked()).toEqual(['C'])
  })

  it('arrow keys step the selection and Shift extends it, stopping at the ends', () => {
    select([id('A')], id('A'))
    stepSelection(1, false)
    expect(picked()).toEqual(['B'])
    stepSelection(1, true)
    stepSelection(1, true)
    expect(picked()).toEqual(['B', 'B1', 'B2'])
    stepSelection(-1, true)
    expect(picked()).toEqual(['B', 'B1'])
    select([id('C')], id('C'))
    stepSelection(1, false)
    expect(picked()).toEqual(['C'])
    clearSelection()
    stepSelection(1, false) // nothing selected: starts from the top
    expect(picked()).toEqual(['A'])
  })

  it('editing clears the selection, and the targets are the selection or else the edited line', () => {
    select([id('A'), id('B')], id('A'))
    expect(targets()).toEqual([id('A'), id('B')])
    edit(id('C'), 1)
    expect(usePad.getState().selection).toEqual([])
    expect(usePad.getState().editing).toMatchObject({ id: id('C'), caret: 1 })
    expect(targets()).toEqual([id('C')])
    const rev = usePad.getState().editing!.rev
    edit(id('C'))
    expect(usePad.getState().editing).toMatchObject({ caret: 'end', rev: rev + 1 })
    stopEditing()
    expect(targets()).toEqual([])
    expect(neighbor(id('A'), 1)).toBe(id('B'))
    expect(neighbor(id('A'), -1)).toBeNull()
    expect(neighbor('missing', 1)).toBeNull()
  })

  describe('Normal mode: the cursor', () => {
    const at = () => { const c = usePad.getState().cursorId; return c ? usePad.getState().rows[c]!.text : null }
    beforeEach(() => setCursorMode(true))
    afterEach(() => setCursorMode(false))

    it('is on the first line of a screen, and the arrows move it without selecting', () => {
      expect(at()).toBe('A')
      moveCursor(1)
      moveCursor(1)
      expect(at()).toBe('B1')
      expect(picked()).toEqual([])
      moveCursor(-1)
      cursorToEdge(1)
      expect(at()).toBe('C')
      moveCursor(1)
      expect(at()).toBe('C')
      cursorToEdge(-1)
      expect(at()).toBe('A')
    })

    it('Left and Right, as a tree has them: fold and go up, open and go in', () => {
      cursorTo(id('B1'))
      cursorSide(-1) // nothing to fold: to the line it is under
      expect(at()).toBe('B')
      cursorSide(-1)
      expect(usePad.getState().rows[id('B')]!.collapsed).toBe(true)
      expect(at()).toBe('B')
      cursorSide(-1) // a top-level line, folded: nowhere to go
      expect(at()).toBe('B')
      cursorSide(1)
      expect(usePad.getState().rows[id('B')]!.collapsed).toBe(false)
      cursorSide(1)
      expect(at()).toBe('B1')
      cursorSide(1) // no sub items: stays
      expect(at()).toBe('B1')
      // A line folded from elsewhere with the cursor under it: the cursor goes to that line.
      select([id('B')], id('B'))
      clearSelection()
      cursorTo(id('B2'))
      select([id('B')], id('B'))
      cursorTo(id('B2'))
      cmdToggleCollapsed()
      expect(at()).toBe('B')
    })

    it('a line archived from under the cursor leaves the cursor on the next one, with nothing selected', () => {
      cursorTo(id('B1'))
      cmdDeleteSelection()
      expect(at()).toBe('B2')
      expect(picked()).toEqual([])
    })

    it('the letters of the line actions: one action a letter, and none for an action that is off', () => {
      const keys = LINE_ACTIONS.flatMap((a) => (a.key ? [a.key] : []))
      expect(new Set(keys).size).toBe(keys.length)
      expect(keys.every((k) => k.length === 1 && k !== 'm' && k !== 't')).toBe(true) // M and T are the web's two lists
      cursorTo(id('A'))
      const can = lineAbilities(usePad.getState().rows, targets())
      expect(lineKeyAction('d', can)?.id).toBe('done')
      expect(lineKeyAction('O', can)?.id).toBe('addAbove')
      expect(lineKeyAction('z', can)).toBeNull()
      expect(lineKeyAction('f', { ...can, archive: true })).toBeNull()
      lineKeyAction('d', can)!.run()
      expect(usePad.getState().rows[id('A')]!.done).toBe(true)
    })

    it('Space selects the line under it or lets go of it, and plain arrows keep the selection', () => {
      toggleCursor()
      expect(picked()).toEqual(['A'])
      moveCursor(1)
      moveCursor(1)
      expect(picked()).toEqual(['A'])
      toggleCursor()
      expect(picked()).toEqual(['A', 'B1'])
      toggleCursor()
      expect(picked()).toEqual(['A'])
      clearSelection()
      expect(at()).toBe('B1')
      // Shift selects as it goes, from the line the cursor was on.
      moveCursor(1, true)
      expect(picked()).toEqual(['B1', 'B2'])
      expect(at()).toBe('B2')
    })

    it('a command acts on the line under it with nothing selected, and on the selection with some', () => {
      cursorTo(id('B1'))
      expect(targets()).toEqual([id('B1')])
      cmdToggleDone()
      expect(usePad.getState().rows[id('B1')]!.done).toBe(true)
      select([id('A')], id('A'))
      cursorTo(id('C'))
      expect(targets()).toEqual([id('A')])
    })

    it('stays where a line was when that line goes, and is on the line typed in', () => {
      cursorTo(id('B1'))
      cmdDeleteSelection()
      expect(at()).toBe('B2')
      edit(id('C'), 0)
      expect(at()).toBe('C')
      stopEditing()
      expect(at()).toBe('C')
    })

    it('find on this screen: the lines whose words hold the query, from the cursor on, and round', () => {
      const m = findOnScreen('b')
      expect(m.map((i) => usePad.getState().rows[i]!.text)).toEqual(['B', 'B1', 'B2'])
      expect(findOnScreen('  ')).toEqual([])
      // From B1 the first match is B1 itself, not B before it.
      cursorTo(findStep(m, id('B1'), 0))
      expect(at()).toBe('B1')
      cursorTo(findStep(m, null, 1))
      expect(at()).toBe('B2')
      cursorTo(findStep(m, null, 1))
      expect(at()).toBe('B')
      cursorTo(findStep(m, null, -1))
      expect(at()).toBe('B2')
      // A folded line's sub items are not looked in.
      cursorTo(id('B'))
      cmdToggleCollapsed()
      expect(findOnScreen('b').map((i) => usePad.getState().rows[i]!.text)).toEqual(['B'])
      expect(findStep([], id('A'), 0)).toBeNull()
    })

    it('a platform with no cursor (the phone) has no target without a selection', () => {
      setCursorMode(false)
      expect(targets()).toEqual([])
    })
  })
})
