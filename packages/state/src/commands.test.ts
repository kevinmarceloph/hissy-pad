import { beforeEach, describe, expect, it } from 'vitest'
import { idOf, shape } from '@hissypad/core'
import { loadPad, usePad } from './store'
import { undo } from './history'
import { edit, select, setCaretReader, stopEditing } from './selection'
import {
  cmdAddAbove, cmdAddAfterParentOf, cmdAddAt, cmdAddChild, cmdAddChildOf, cmdAddAtTop, cmdAddBelow, cmdAppendAtEnd, cmdBackspaceAtStart, cmdCopyLink, cmdCopySelection, cmdCutSelection, cmdDedent, cmdDeleteSelection, cmdEditNeighbor,
  cmdEnter, cmdSetText, cmdIndent, cmdMove, cmdPasteAfterSelection, cmdPasteInto, cmdSetKind, cmdTextChanged, cmdTick, cmdToggleCollapsed, cmdToggleNumbered,
  cmdUngroup, copyPayload, setClipboard,
} from './commands'
import { resetStore } from './testing'

const rows = () => usePad.getState().rows
const shown = () => shape(rows())
const id = (text: string) => idOf(rows(), text)
const editing = () => usePad.getState().editing
const sel = (...texts: string[]) => select(texts.map(id), id(texts[0]!), id(texts.at(-1)!))

describe('commands', () => {
  beforeEach(async () => {
    resetStore('A\nB\n  B1\n  B2\nC')
    await loadPad()
  })

  it('adds a line one level out, after the line a given one is under, and edits it', () => {
    cmdAddAfterParentOf(id('B1'))
    expect(shown()).toBe('A\nB\n  B1\n  B2\n\nC')
    expect(editing()).toMatchObject({ id: id(''), caret: 0 })
    expect(rows()[id('')]!.parentId).toBeNull()
    // At the top level: after the line and what is under it.
    cmdSetText(id(''), 'X')
    cmdAddAfterParentOf(id('B'))
    cmdSetText(id(''), 'Y')
    expect(shown()).toBe('A\nB\n  B1\n  B2\nY\nX\nC')
  })

  it('adds a sub item under a given line, after its last one, and edits it', () => {
    cmdAddChildOf(id('B'))
    expect(shown()).toBe('A\nB\n  B1\n  B2\n  \nC')
    expect(editing()).toMatchObject({ id: id(''), caret: 0 })
    // Under a line with none, with nothing selected.
    stopEditing()
    cmdSetText(id(''), 'B3')
    cmdAddChildOf(id('C'))
    expect(shown()).toBe('A\nB\n  B1\n  B2\n  B3\nC\n  ')
  })

  it('a sub item made with the caret in the middle of the words takes the words after it', () => {
    cmdSetText(id('B'), 'Bread and jam')
    cmdAddChildOf(id('Bread and jam'), 5)
    expect(shown()).toBe('A\nBread\n  B1\n  B2\n   and jam\nC')
    expect(editing()).toMatchObject({ id: id(' and jam'), caret: 0 })
    // One undo step puts the words back and takes the sub item away.
    undo()
    expect(shown()).toBe('A\nBread and jam\n  B1\n  B2\nC')
    // A caret at the start or the end splits nothing.
    cmdAddChildOf(id('C'), 0)
    cmdSetText(id(''), 'C1')
    cmdAddChildOf(id('C'), 1)
    expect(shown()).toBe('A\nBread and jam\n  B1\n  B2\nC\n  C1\n  ')
  })

  it('Enter at the start of a line opens a blank one above and edits it; elsewhere it splits', () => {
    const a = id('A')
    cmdEnter(a, 0)
    expect(shown()).toBe('\nA\nB\n  B1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id(''), caret: 0 })
    cmdEnter(id('B1'), 1)
    expect(shown()).toBe('\nA\nB\n  B\n  1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('1'), caret: 0 })
  })

  it('+ above and + below add a blank line beside the selection and edit it', () => {
    sel('B', 'C')
    cmdAddAbove()
    expect(shown()).toBe('A\n\nB\n  B1\n  B2\nC')
    expect(rows()[editing()!.id]!.text).toBe('')
    undo()
    sel('A', 'B')
    cmdAddBelow()
    expect(shown()).toBe('A\nB\n  \n  B1\n  B2\nC') // below a line with children is its first child
    usePad.setState({ selection: [], editing: null })
    const before = shown()
    cmdAddAbove()
    cmdAddBelow()
    expect(shown()).toBe(before) // nothing targeted, nothing added
  })

  it('+ below and + child split the line at a caret in the middle of its words', () => {
    setCaretReader(() => 1)
    edit(id('B1'), 1)
    cmdAddBelow()
    expect(shown()).toBe('A\nB\n  B\n  1\n  B2\nC')
    expect(editing()).toMatchObject({ caret: 0 })
    expect(rows()[editing()!.id]!.text).toBe('1')
    undo()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC') // one step
    edit(id('B1'), 1)
    cmdAddChild()
    expect(shown()).toBe('A\nB\n  B\n    1\n  B2\nC')
    undo()
    // A caret at the start or the end splits nothing: the new line is blank.
    setCaretReader(() => 2)
    edit(id('B1'), 2)
    cmdAddBelow()
    expect(shown()).toBe('A\nB\n  B1\n  \n  B2\nC')
    undo()
    setCaretReader(() => 0)
    edit(id('B1'), 0)
    cmdAddChild()
    expect(shown()).toBe('A\nB\n  B1\n    \n  B2\nC')
    undo()
    // A selected line is not being typed in: nothing of it is split.
    setCaretReader(() => 1)
    sel('B1')
    cmdAddBelow()
    expect(shown()).toBe('A\nB\n  B1\n  \n  B2\nC')
    setCaretReader(null)
  })

  it('Backspace at the start joins with the line above, or removes an empty line', () => {
    cmdBackspaceAtStart(id('C'))
    expect(shown()).toBe('A\nB\n  B1\n  B2C')
    expect(editing()).toMatchObject({ id: id('B2C'), caret: 2 })
    undo()
    cmdEnter(id('C'), 0) // a blank line above C
    const blank = Object.values(rows()).find((r) => r.text === '')!.id
    cmdBackspaceAtStart(blank)
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('B2'), caret: 'end' })
    cmdBackspaceAtStart('missing') // a row that is gone: no throw
    cmdBackspaceAtStart(id('A'))   // the first line has nothing above it
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
  })

  it('Backspace on a line with children folds it into a childless line above, children and all', () => {
    cmdBackspaceAtStart(id('B'))
    expect(shown()).toBe('AB\n  B1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('AB'), caret: 1 })
    undo()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
    const b = id('B')
    edit(b)
    cmdTextChanged(b, '') // an empty line with children: the same, and A keeps its words
    cmdBackspaceAtStart(b)
    expect(shown()).toBe('A\n  B1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('A'), caret: 1 })
  })

  it('indent, outdent, move, fold, ungroup, numbered and line type act on the targets', () => {
    sel('C')
    cmdIndent()
    expect(shown()).toBe('A\nB\n  B1\n  B2\n  C')
    cmdDedent()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
    // The pad is asked to keep the dedented line on screen: it may have gone under lines out of view.
    expect(usePad.getState().reveal).toMatchObject({ id: id('C'), soft: true })
    cmdMove('up')
    expect(shown()).toBe('A\nC\nB\n  B1\n  B2')
    cmdMove('down')
    sel('B')
    cmdToggleCollapsed()
    expect(rows()[id('B')]!.collapsed).toBe(true)
    cmdToggleCollapsed()
    cmdToggleNumbered()
    expect(shown()).toBe('1.A\n2.B\n  B1\n  B2\n3.C')
    cmdSetKind('header')
    expect(shown()).toBe('1.A\n#B\n  B1\n  B2\n1.C')
    cmdSetKind('numbered')
    cmdSetKind('plain')
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
    cmdUngroup()
    expect(shown()).toBe('A\nB\nB1\nB2\nC')
    // With nothing targeted every one of them is a no-op.
    usePad.setState({ selection: [], editing: null })
    const depth = usePad.getState().past.length
    cmdIndent(); cmdDedent(); cmdMove('up'); cmdToggleCollapsed(); cmdToggleNumbered(); cmdSetKind('header'); cmdUngroup(); cmdDeleteSelection()
    expect(usePad.getState().past).toHaveLength(depth)
  })

  it('deleting lands on the line that takes the place; deleting everything leaves one blank line', () => {
    sel('B')
    cmdDeleteSelection()
    expect(shown()).toBe('A\nC')
    expect(usePad.getState().selection).toEqual([id('C')])
    sel('C')
    cmdDeleteSelection()
    expect(usePad.getState().selection).toEqual([id('A')])
    sel('A')
    cmdDeleteSelection()
    expect(shown()).toBe('')
    expect(Object.keys(rows())).toHaveLength(1)
  })

  it('copy: one line is bare text, several are a dashed outline with an HTML list; cut also deletes', async () => {
    const got: { text: string; html: string | undefined }[] = []
    setClipboard(async (text, html) => { got.push({ text, html }); return true })
    expect(copyPayload(rows(), [id('A')])).toEqual({ text: 'A' })
    sel('B')
    expect(cmdCopySelection()).toBe('- B\n  - B1\n  - B2')
    expect(got[0]!.html).toContain('<ul>')
    sel('A')
    cmdCutSelection()
    expect(got[1]).toEqual({ text: 'A', html: undefined })
    expect(shown()).toBe('B\n  B1\n  B2\nC')
    setClipboard(async () => false)
  })

  it('pasting several lines into a line adds them after it, and replaces it when it was empty', () => {
    expect(cmdPasteInto(id('A'), 'one line')).toBe(false)
    expect(cmdPasteInto(id('A'), 'x\n\ty')).toBe(true)
    expect(shown()).toBe('A\nx\n  y\nB\n  B1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('y'), caret: 'end' })
    cmdEnter(id('C'), 0)
    const blank = Object.values(rows()).find((r) => r.text === '')!.id
    cmdPasteInto(blank, 'p\nq')
    expect(shown()).toBe('A\nx\n  y\nB\n  B1\n  B2\np\nq\nC')
    expect(cmdPasteInto(id('A'), '\n  \n')).toBe(false) // nothing but blank lines
  })

  it('a native input reporting its text: typing sets it, one newline is Enter, several are a paste', () => {
    const a = id('A')
    expect(cmdTextChanged(a, 'Ax')).toBe('Ax')
    expect(shown()).toBe('Ax\nB\n  B1\n  B2\nC')
    expect(cmdTextChanged(a, 'A\nx')).toBe('Ax')
    expect(shown()).toBe('A\nx\nB\n  B1\n  B2\nC')
    expect(cmdTextChanged(id('C'), 'C\none\ntwo')).toBe('C')
    expect(shown()).toBe('A\nx\nB\n  B1\n  B2\nC\none\ntwo')
  })

  it('keys typed right after Enter that reach the old input go to the new line', () => {
    // A phone's input can still be up, newline and all, when the next keys are typed.
    const c = id('C')
    edit(c)
    cmdTextChanged(c, 'C\n')
    const made = editing()!.id
    expect(made).not.toBe(c)
    expect(cmdTextChanged(c, 'C\nM')).toBe('C')
    cmdTextChanged(c, 'C\nMe')
    cmdTextChanged(c, 'C\nMer')
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC\nMer')
    expect(editing()).toMatchObject({ id: made, caret: 3 })
    // The same text again changes nothing.
    const rev = editing()!.rev
    cmdTextChanged(c, 'C\nMer')
    expect(editing()!.rev).toBe(rev)
    // Another Enter there is the new line's, and what follows is the line's after it.
    cmdTextChanged(c, 'C\nMer\n')
    cmdTextChanged(c, 'C\nMer\ncu')
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC\nMer\ncu')
    expect(editing()).toMatchObject({ id: id('cu'), caret: 2 })
    // Once the new line's own input types, it is an ordinary line.
    cmdTextChanged(id('cu'), 'cury')
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC\nMer\ncury')
  })

  it('keys typed after an Enter inside a line, or at its start, land where the caret went', () => {
    const b1 = id('B1')
    edit(b1)
    cmdTextChanged(b1, 'B\n1')
    cmdTextChanged(b1, 'B\nx1')
    expect(shown()).toBe('A\nB\n  B\n  x1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('x1'), caret: 1 })
    // At the start: the blank line above took the caret, and the words stayed.
    const a = id('A')
    edit(a)
    cmdTextChanged(a, '\nA')
    cmdTextChanged(a, '\nupA')
    expect(shown()).toBe('up\nA\nB\n  B\n  x1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('up'), caret: 'end' })
    // Back in the old line, its text is its own again.
    edit(a)
    cmdTextChanged(a, 'A!')
    expect(shown()).toBe('up\nA!\nB\n  B\n  x1\n  B2\nC')
  })

  it('paste with lines selected goes after the selection; with none, to the bottom', () => {
    sel('A')
    cmdPasteAfterSelection('p\n\tq')
    expect(shown()).toBe('A\np\n  q\nB\n  B1\n  B2\nC')
    expect(usePad.getState().selection).toEqual([id('p'), id('q')])
    usePad.setState({ selection: [] })
    cmdPasteAfterSelection('end')
    expect(shown().endsWith('C\nend')).toBe(true)
    cmdPasteAfterSelection('   ')
    expect(shown().endsWith('C\nend')).toBe(true)
  })

  it('clicking below the last line reuses an empty last line or adds one', () => {
    cmdAppendAtEnd()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC\n')
    // Left untouched, that line is cancelled; a blank line made on purpose is reused.
    usePad.setState({ editing: null })
    expect(Object.keys(rows())).toHaveLength(5)
    sel('C')
    cmdAddBelow()
    const blank = editing()!.id
    usePad.setState({ editing: null })
    cmdAppendAtEnd()
    expect(editing()).toMatchObject({ id: blank, caret: 'end' })
    expect(Object.keys(rows())).toHaveLength(6)
  })

  it('arrow past the edge of a line edits its neighbour, caret at the near end', () => {
    cmdEditNeighbor(id('B'), 1)
    expect(editing()).toMatchObject({ id: id('B1'), caret: 0 })
    cmdEditNeighbor(id('B'), -1)
    expect(editing()).toMatchObject({ id: id('A'), caret: 'end' })
    cmdEditNeighbor(id('A'), -1)
    expect(editing()!.id).toBe(id('A'))
  })

  it('a line opened on empty space and left without typing is cancelled, undo step included; anything done to it keeps it', () => {
    const before = usePad.getState().past.length
    // Tap the end of the pad, then tap out.
    cmdAppendAtEnd()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC\n')
    stopEditing()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
    expect(usePad.getState().past.length).toBe(before)
    expect(usePad.getState().future).toEqual([])
    // Leaving by tapping another line: that line stays the one being edited.
    cmdAppendAtEnd()
    edit(id('A'), 0)
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
    expect(editing()).toMatchObject({ id: id('A') })
    // The floating +, at the top or dropped somewhere.
    cmdAddAtTop()
    stopEditing()
    cmdAddAt({ parentId: null, afterId: id('A') })
    stopEditing()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
    // Typed in: it stays, even if the text is taken out again.
    const kept = cmdAddAtTop()
    cmdSetText(kept, 'x')
    stopEditing()
    expect(shown()).toBe('x\nA\nB\n  B1\n  B2\nC')
    // Enter in the blank line is a choice: both lines stay.
    cmdAppendAtEnd()
    cmdEnter(editing()!.id, 0)
    stopEditing()
    expect(shown()).toBe('x\nA\nB\n  B1\n  B2\nC\n\n')
  })

  it('the floating + dropped on the pad opens a blank line at that spot and edits it, one undo step', () => {
    const added = cmdAddAt({ parentId: id('B'), afterId: id('B1') })
    expect(shown()).toBe('A\nB\n  B1\n  \n  B2\nC')
    expect(editing()).toMatchObject({ id: added, caret: 0 })
    undo()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
  })

  it('the floating + opens a blank line at the very top and edits it, one undo step', () => {
    const top = cmdAddAtTop()
    expect(shown()).toBe('\nA\nB\n  B1\n  B2\nC')
    expect(editing()).toMatchObject({ id: top, caret: 0 })
    expect(usePad.getState().selection).toEqual([])
    undo()
    expect(shown()).toBe('A\nB\n  B1\n  B2\nC')
  })
})

describe('cmdCopyLink', () => {
  it('puts a link to the line on the clipboard: the site, then the line', async () => {
    resetStore('a\nb')
    await loadPad()
    const copied: string[] = []
    setClipboard(async (text) => { copied.push(text); return true })
    expect(cmdCopyLink()).toBe(false)
    select([id('b')], id('b'))
    expect(cmdCopyLink()).toBe(true)
    expect(copied).toEqual([`https://hissypad.com/line/${id('b')}`])
    setClipboard(async () => false)
  })
})

describe('a type typed in front of a line', () => {
  beforeEach(async () => {
    resetStore('A\nB\n  B1\nC')
    await loadPad()
  })

  it('"# " and "- " set the type as they are typed, and the stored words lose the marker', () => {
    edit(id('B'), 0)
    cmdSetText(id('B'), '#B')
    expect(shown()).toBe('A\n#B\n  B1\nC')
    cmdSetText(id('#B'), '# B')
    expect(shown()).toBe('A\n#B\n  B1\nC')
    expect(rows()[id('B')]).toMatchObject({ text: 'B', header: true })
    cmdSetText(id('B'), '- B')
    expect(rows()[id('B')]).toMatchObject({ text: 'B', header: false, checkbox: false })
    // The phone's input gets the stored words back.
    expect(cmdTextChanged(id('C'), '# C')).toBe('C')
  })

  it('"[ ] " makes a checkbox, "[x] " a ticked one, and the box ticks and unticks with undo', () => {
    cmdSetText(id('C'), '[ ] C')
    expect(rows()[id('C')]).toMatchObject({ text: 'C', checkbox: true, done: false })
    cmdTick(id('C'))
    expect(rows()[id('C')]).toMatchObject({ checkbox: true, done: true })
    cmdTick(id('C'))
    expect(rows()[id('C')]).toMatchObject({ checkbox: true, done: false })
    undo()
    expect(rows()[id('C')]!.done).toBe(true)
    cmdSetText(id('A'), '[x] A')
    expect(rows()[id('A')]).toMatchObject({ text: 'A', checkbox: true, done: true })
    // The toolbar's switch knows the type and takes it off.
    select([id('A')], id('A'))
    cmdSetKind('plain')
    expect(rows()[id('A')]).toMatchObject({ checkbox: false, done: true })
    // A line that started with a dash before is left with it.
    cmdSetText(id('B1'), '-B1')
    cmdSetText(id('-B1'), '-B1 more')
    expect(rows()[id('-B1 more')]!.text).toBe('-B1 more')
  })

  it('a marker typed on a new line after Enter is read too', () => {
    edit(id('C'), 'end')
    cmdEnter(id('C'), 1)
    const fresh = editing()!.id
    cmdSetText(fresh, '[')
    cmdSetText(fresh, '[ ')
    cmdSetText(fresh, '[ ]')
    cmdSetText(fresh, '[ ] ')
    expect(rows()[fresh]).toMatchObject({ text: '', checkbox: true })
    cmdSetText(fresh, 'milk')
    expect(shown()).toBe('A\nB\n  B1\nC\n[]milk')
  })
})

describe('Enter in a checkbox line', () => {
  beforeEach(async () => {
    resetStore('A\n[x] B\nC')
    await loadPad()
  })

  it('starts another checkbox, not ticked', () => {
    edit(id('B'), 'end')
    cmdEnter(id('B'), 1)
    expect(rows()[editing()!.id]).toMatchObject({ text: '', checkbox: true, done: false })
    expect(shown()).toBe('A\n[]~B\n[]\nC')
  })
})
