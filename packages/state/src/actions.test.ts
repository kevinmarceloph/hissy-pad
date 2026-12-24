import { beforeEach, describe, expect, it } from 'vitest'
import { idOf, pad, shape } from '@hissypad/core'
import { loadPad, usePad } from './store'
import { select } from './selection'
import { ACTION_MENUS, actionFace, barItems, LINE_ACTIONS, LINE_KINDS, lineAbilities, lineCount } from './actions'
import { setImageSharer, type ShareCard } from './shareImage'
import { cmdAddBelow, cmdSetKind, cmdCopySelection, setClipboard, setClipboardProbe, setClipboardReader, useClipboard } from './commands'
import { padList } from './pads'
import { resetStore } from './testing'
import { undo } from './history'

const action = (id: string) => LINE_ACTIONS.find((a) => a.id === id)!

describe('line abilities', () => {
  const rows = pad('A\nB\n  B1\n  B2\nC')
  const can = (...texts: string[]) => lineAbilities(rows, texts.map((t) => idOf(rows, t)))

  it('says what the targets allow', () => {
    expect(can('A')).toEqual({ indent: false, dedent: false, up: false, down: true, children: false, folded: false, single: true, mixed: false, hour: false, pads: true, pin: true, pinned: false, child: true, paste: true, cancelled: false, archive: false, slotted: false, reminded: false, focused: false, invert: false })
    expect(can('B')).toMatchObject({ indent: true, up: true, down: true, children: true, dedent: false })
    expect(can('B1')).toMatchObject({ indent: false, dedent: true, up: false, down: true })
    expect(can('C')).toMatchObject({ indent: true, up: true, down: false })
  })
  it('a line with its own child is still one line; two siblings are not', () => {
    expect(can('B', 'B1').single).toBe(true)
    expect(can('A', 'B').single).toBe(false)
    expect(can('A', 'B', 'C')).toMatchObject({ indent: false, up: false, down: false }) // every sibling selected
    expect(lineAbilities(rows, [])).toEqual({ indent: false, dedent: false, up: false, down: false, children: false, folded: false, single: false, mixed: false, hour: false, pads: true, pin: false, pinned: false, child: false, paste: true, cancelled: false, archive: false, slotted: false, reminded: false, focused: false, invert: false })
  })

  it('a target that is not among the rows is passed over (a line just archived out of an open hour)', () => {
    expect(lineAbilities(rows, ['gone'])).toEqual(lineAbilities(rows, []))
    expect(lineAbilities(rows, ['gone', idOf(rows, 'B')])).toEqual(can('B'))
  })
})

describe('a line right under a section divider', () => {
  it('cannot indent, and the button says so', () => {
    const rows = pad('A\n--- Part\nB\nC')
    const can = (...texts: string[]) => lineAbilities(rows, texts.map((t) => idOf(rows, t)))
    expect(can('B').indent).toBe(false)
    expect(can('B', 'C').indent).toBe(false)
    expect(can('C').indent).toBe(true)
    expect(can('Part').indent).toBe(true) // the divider itself can go under the line above it
    expect(action('indent').enabled!(can('B'))).toBe(false)
  })

  it('the Divider type kicks the sub items out, in one undo step', async () => {
    resetStore('A\n  A1\n  A2\nB')
    await loadPad()
    const id = idOf(usePad.getState().rows, 'A')
    select([id], id)
    cmdSetKind('divider')
    expect(shape(usePad.getState().rows)).toBe('=A\nA1\nA2\nB')
    undo()
    expect(shape(usePad.getState().rows)).toBe('A\n  A1\n  A2\nB')
  })
})

describe('split off open', () => {
  it('moves the open sub items to a copy below and selects it; only enabled with both kinds', async () => {
    resetStore('A\nB\n  B1\n  B2\nC')
    await loadPad()
    const rows = () => usePad.getState().rows
    const can = () => lineAbilities(rows(), usePad.getState().selection)
    select([idOf(rows(), 'B')], idOf(rows(), 'B'))
    expect(action('splitOpen').enabled!(can())).toBe(false)
    select([idOf(rows(), 'B1')], idOf(rows(), 'B1'))
    action('done').run()
    select([idOf(rows(), 'B')], idOf(rows(), 'B'))
    expect(action('splitOpen').enabled!(can())).toBe(true)
    expect(action('splitOpen').run()).toBeUndefined()
    expect(shape(rows())).toBe('A\nB\n  ~B1\nB\n  B2\nC')
    const sel = usePad.getState().selection
    expect(sel).toHaveLength(1)
    expect(rows()[sel[0]!]!.parentId).toBeNull()
    expect(sel[0]).not.toBe(idOf(rows(), 'B'))
    expect(action('splitOpen').run()).toMatch(/Nothing to split/)
  })
})

describe('the toolbar registry', () => {
  beforeEach(async () => {
    resetStore('A\nB\n  B1\nC')
    await loadPad()
  })
  const shown = () => shape(usePad.getState().rows)
  const pick = (text: string) => { const id = idOf(usePad.getState().rows, text); select([id], id) }

  it('ids are unique, groups are contiguous, and every action has a name and a hint', () => {
    expect(new Set(LINE_ACTIONS.map((a) => a.id)).size).toBe(LINE_ACTIONS.length)
    const groups = LINE_ACTIONS.map((a) => a.group).filter((g, i, all) => g !== all[i - 1])
    expect(new Set(groups).size).toBe(groups.length)
    expect(groups[0]).toBe('mark')
    for (const a of LINE_ACTIONS) expect(a.name && a.hint && a.label).toBeTruthy()
    expect(LINE_KINDS.map((k) => k.kind)).toEqual(['plain', 'header', 'numbered', 'checkbox']) // no divider: deprecated, 2026-12-25
  })

  it('the bar has one dropdown for Duplicate, Copy, Cut and Paste, where the first of them was, and Share after it', () => {
    pick('B')
    const items = barItems(lineAbilities(usePad.getState().rows, usePad.getState().selection))
    const said = items.map((it) => (it.menu ? `[${it.actions.map((a) => a.id).join(' ')}]` : it.action.id))
    expect(said.slice(said.indexOf('fold'))).toEqual(['fold', 'focus', '[duplicate copy cut paste]', 'shareImage', 'delete'])
    // Nothing that floats or is under More is on the bar, and no action is there twice.
    const ids = items.flatMap((it) => (it.menu ? it.actions : [it.action])).map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(action(id).floats || action(id).more).toBeFalsy()
    for (const menu of ACTION_MENUS) expect(menu.name && menu.hint && menu.label && menu.icon).toBeTruthy()
  })

  it('a dropdown\'s action runs on the lines it is handed, whatever is selected by then', () => {
    const b = idOf(usePad.getState().rows, 'B')
    pick('C')
    void action('cut').runOn!([b])
    expect(shown()).toBe('A\nC')
  })

  it('Share hands the platform the targets as lines and as an outline, and says so when there is nothing to send', async () => {
    const got: ShareCard[] = []
    setImageSharer((card) => { got.push(card) })
    pick('B')
    await action('shareImage').run()
    expect(got[0]!.lines.map((l) => `${l.depth} ${l.text}`)).toEqual(['0 B', '1 B1'])
    expect(got[0]!.text).toBe('- B\n  - B1')
    // A blank line is no picture.
    cmdAddBelow()
    expect(await action('shareImage').run()).toMatch(/Nothing to share/)
    expect(got).toHaveLength(1)
    setImageSharer(null)
    pick('A')
    expect(await action('shareImage').run()).toMatch(/not set up/)
  })

  it('each action runs its command on the selection', () => {
    pick('C')
    action('indent').run()
    expect(shown()).toBe('A\nB\n  B1\n  C')
    action('dedent').run()
    action('up').run()
    expect(shown()).toBe('A\nC\nB\n  B1')
    action('down').run()
    action('done').run()
    expect(shown()).toBe('A\nB\n  B1\n~C')
    action('addAbove').run()
    expect(shown()).toBe('A\nB\n  B1\n\n~C')
    pick('B')
    action('fold').run()
    expect(usePad.getState().rows[idOf(usePad.getState().rows, 'B')]!.collapsed).toBe(true)
    action('ungroup').run()
    expect(shown()).toBe('A\nB\nB1\n\n~C')
    pick('A')
    action('addBelow').run()
    pick('A')
    action('copy').run()
    action('delete').run()
    expect(shown()).toBe('\nB\nB1\n\n~C')
  })

  it('+ child adds a blank sub item after the last one, unfolding the line; off on a divider', () => {
    pick('B')
    action('fold').run()
    action('addChild').run()
    expect(shown()).toBe('A\nB\n  B1\n  \nC')
    expect(usePad.getState().rows[idOf(usePad.getState().rows, 'B')]!.collapsed).toBe(false)
    pick('A')
    action('addChild').run()
    expect(shown()).toBe('A\n  \nB\n  B1\n  \nC')
    const rows = usePad.getState().rows
    const c = idOf(rows, 'C')
    expect(lineAbilities({ ...rows, [c]: { ...rows[c]!, divider: true } }, [c]).child).toBe(false)
  })

  it('Duplicate puts a copy of each line, with its sub items, right below it, and selects the copies', () => {
    pick('B')
    const original = idOf(usePad.getState().rows, 'B')
    action('duplicate').run()
    expect(shown()).toBe('A\nB\n  B1\nB\n  B1\nC')
    const { rows, selection } = usePad.getState()
    expect(selection.map((id) => rows[id]!.text)).toEqual(['B'])
    expect(selection[0]).not.toBe(original)
  })

  it('Fold reads Unfold once every target with sub items is folded, and then opens them', () => {
    const can = () => lineAbilities(usePad.getState().rows, usePad.getState().selection)
    pick('B')
    expect(actionFace(action('fold'), can())).toMatchObject({ name: 'Fold', icon: 'fold' })
    action('fold').run()
    expect(can().folded).toBe(true)
    expect(actionFace(action('fold'), can())).toMatchObject({ name: 'Unfold', icon: 'unfold' })
    action('fold').run()
    expect(can().folded).toBe(false)
    expect(usePad.getState().rows[idOf(usePad.getState().rows, 'B')]!.collapsed).toBe(false)
  })

  it('Cancelled crosses the line out as cancelled, reads Reopen, and opens it again in one undo step each', () => {
    const can = () => lineAbilities(usePad.getState().rows, usePad.getState().selection)
    const c = () => usePad.getState().rows[idOf(usePad.getState().rows, 'C')]!
    pick('C')
    expect(actionFace(action('cancel'), can())).toMatchObject({ label: 'Mark as Cancelled' })
    action('cancel').run()
    expect(c()).toMatchObject({ done: true, cancelled: true })
    expect(actionFace(action('cancel'), can())).toMatchObject({ label: 'Reopen' })
    action('cancel').run()
    expect(c()).toMatchObject({ done: false, cancelled: false })
    undo()
    expect(c()).toMatchObject({ done: true, cancelled: true })
  })

  it('Top puts the line first at its level; off when it is already there', () => {
    pick('C')
    expect(action('top').enabled!(lineAbilities(usePad.getState().rows, usePad.getState().selection))).toBe(true)
    action('top').run()
    expect(shown()).toBe('C\nA\nB\n  B1')
    expect(action('top').enabled!(lineAbilities(usePad.getState().rows, usePad.getState().selection))).toBe(false)
  })

  it('Bottom puts the line last at its level; off when it is already there', () => {
    pick('A')
    expect(action('bottom').enabled!(lineAbilities(usePad.getState().rows, usePad.getState().selection))).toBe(true)
    action('bottom').run()
    expect(shown()).toBe('B\n  B1\nC\nA')
    expect(action('bottom').enabled!(lineAbilities(usePad.getState().rows, usePad.getState().selection))).toBe(false)
  })

  it('Cut copies then deletes; Paste brings the clipboard in as lines below the selection', async () => {
    let clip = ''
    setClipboard(async (text) => { clip = text; return true })
    setClipboardReader(async () => clip)
    pick('B')
    action('cut').run()
    expect(clip).toBe('- B\n  - B1')
    expect(shown()).toBe('A\nC')
    pick('A')
    expect(await action('paste').run()).toBeUndefined()
    expect(shown()).toBe('A\nB\n  B1\nC')
    expect(usePad.getState().selection.map((id) => usePad.getState().rows[id]!.text)).toEqual(['B', 'B1'])
    pick('A')
    await action('paste').run()
    expect(shown()).toBe('A\nB\n  B1\nB\n  B1\nC')
    // Nothing on the clipboard, or no reading it: the action says so and the pad stays.
    setClipboardReader(async () => null)
    pick('A')
    expect(await action('paste').run()).toMatch(/Nothing to paste/)
    expect(shown()).toBe('A\nB\n  B1\nB\n  B1\nC')
    setClipboard(async () => false)
    setClipboardReader(async () => null)
  })

  it('Paste is off while a platform that can tell says the clipboard holds no text; a copy turns it back on', async () => {
    const on = () => action('paste').enabled!(lineAbilities(usePad.getState().rows, usePad.getState().selection))
    pick('A')
    expect(on()).toBe(true) // no probe (the web): always on
    let has = false
    setClipboardProbe(async () => has)
    await Promise.resolve(); await Promise.resolve()
    expect(useClipboard.getState().hasText).toBe(false)
    expect(on()).toBe(false)
    expect(action('paste').enabled!(lineAbilities(usePad.getState().rows, usePad.getState().selection))).toBe(false)
    cmdCopySelection()
    expect(on()).toBe(true)
    setClipboardProbe(async () => { throw new Error('no') })
    await Promise.resolve(); await Promise.resolve()
    expect(on()).toBe(true) // could not tell: on
    has = false
    setClipboardProbe(null)
    expect(on()).toBe(true)
  })

  it('Make pad says what it did, and is off for more than one line', () => {
    pick('B')
    expect(action('makePad').enabled!(lineAbilities(usePad.getState().rows, usePad.getState().selection))).toBe(true)
    expect(action('makePad').run()).toBe('“B” is a pad now.')
    expect(padList(usePad.getState().all).map((p) => p.name)).toEqual(['Today', 'Inbox', 'Later', 'B'])
    usePad.setState({ selection: [] })
    expect(action('makePad').run()).toBeUndefined()
  })

  it('Pin puts the line at the very top and reads Unpin; Top and a drag then stop under the pins', async () => {
    const can = () => lineAbilities(usePad.getState().rows, usePad.getState().selection)
    pick('B1')
    expect(can()).toMatchObject({ pin: false, pads: true })
    pick('C')
    expect(actionFace(action('pin'), can())).toMatchObject({ name: 'Pin to top' })
    action('pin').run()
    expect(shown()).toBe('^C\nA\nB\n  B1')
    expect(actionFace(action('pin'), can())).toMatchObject({ name: 'Unpin' })
    // The first line under the pins is already at the top of its area.
    pick('A')
    expect(can()).toMatchObject({ up: false })
    expect(action('top').enabled!(can())).toBe(false)
    pick('B')
    action('top').run()
    expect(shown()).toBe('^C\nB\n  B1\nA')
    // An outdent out of a pin lands under the divider, not pinned.
    pick('B')
    action('pin').run()
    expect(shown()).toBe('^B\n  B1\n^C\nA')
    pick('B1')
    action('dedent').run()
    expect(shown()).toBe('^B\n^C\nB1\nA')
    pick('B')
    action('pin').run()
    expect(shown()).toBe('^C\nB\nB1\nA')
  })

  it('Pin is not offered in a zoomed line', () => {
    usePad.setState({ zoomId: idOf(usePad.getState().rows, 'B') })
    expect(lineAbilities(usePad.getState().rows, []).pads).toBe(false)
    usePad.setState({ zoomId: null })
  })

  it('counts lines in words', () => {
    expect([lineCount(1), lineCount(2), lineCount(0)]).toEqual(['1 line', '2 lines', '0 lines'])
  })
})

describe('invert order', () => {
  it('turns the selected lines of a level round and leaves the rest; off for one line', async () => {
    resetStore('A\nB\n  B1\n  B2\nC\nD')
    await loadPad()
    const rows = () => usePad.getState().rows
    const can = () => lineAbilities(rows(), usePad.getState().selection)
    select([idOf(rows(), 'A')], idOf(rows(), 'A'))
    expect(action('invert').enabled!(can())).toBe(false)
    select([idOf(rows(), 'A'), idOf(rows(), 'B1')], idOf(rows(), 'A'))
    expect(action('invert').enabled!(can())).toBe(false)
    const picked = ['A', 'B', 'D'].map((t) => idOf(rows(), t))
    select(picked, picked[0]!)
    expect(action('invert').enabled!(can())).toBe(true)
    expect(action('invert').run()).toBeUndefined()
    expect(shape(rows())).toBe('D\nB\n  B1\n  B2\nC\nA')
    expect(usePad.getState().selection).toEqual(picked)
    undo()
    expect(shape(rows())).toBe('A\nB\n  B1\n  B2\nC\nD')
  })
})
