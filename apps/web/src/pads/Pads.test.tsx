import { beforeEach, describe, expect, it } from 'vitest'
import { waitFor, act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPad, idOf, insertAt, listPads, scopePad, setSlot, shape, slotKey } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { App } from '../app/App'
import { editPad, listCounts, listNames, newPad, onList, openName, openPad, toList } from '../../test/pads'
import { applyAll, cmdBoomerang, cmdSetLook, dayNow, initPrefs, resetStore, usePad } from '@hissypad/state'
import { cmdSetSlot } from '@hissypad/state/hours'

// The Settings screen (the gear): its rows.
const settings = () => within(screen.getByRole('region', { name: 'Settings' }))

async function mount(outline?: string) {
  resetStore(outline)
  const utils = render(<App />)
  await screen.findByRole('tree')
  return utils
}

const texts = () => shape(usePad.getState().rows)
// Today is a mode of its own, between Hours and Pad (2026-12-04; a tab of the row of pads
// before): its button, then the day's lines drawn by the pad's own editor.
async function goToday(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Today' }))
  await screen.findByRole('heading', { name: 'Today' }, { timeout: 8000 })
}
const goPad = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Pads' }))
// Later's lines, the ones with a reminder, are the Today screen's Remind tab (2026-12-11;
// its Later tab for a day before).
async function goLater(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Today' }))
  await user.click(await screen.findByRole('tab', { name: /^Later/ }, { timeout: 8000 }))
}
// A top-level line of the Inbox as a pad of its own, its sub items its lines: a pad's row.
const rootPad = (text: string) => act(() => applyAll((all) => {
  const r = Object.values(all).find((x) => x.text === text && x.parentId === null)!
  return { ...all, [r.id]: { ...r, pad: true, listed: true, updatedAt: new Date().toISOString() } }
}))
const rowByText = (t: string) => screen.getAllByRole('treeitem').find((el) => (el.textContent ?? '').replace(/​/g, '').trim() === t)!

describe('pads', () => {
  beforeEach(() => {
    initPrefs({ get: () => null, set: () => {} })
    Element.prototype.scrollIntoView = () => {}
  })


  it('the list of pads is grouped by type, and a pad\'s sheet changes its type', async () => {
    const user = userEvent.setup()
    await mount('A')
    await newPad(user, 'Work')
    await newPad(user, 'Groceries')
    await toList(user)
    const groups = () => screen.getAllByRole('group').filter((g) => g.classList.contains('side-type')).map((g) => [g.getAttribute('aria-label'), ...[...g.querySelectorAll('.side-row .name')].map((n) => n.textContent)])
    // Everything from before is a Project, and a type with no pad has no heading.
    expect(groups()).toEqual([['Projects', 'Work', 'Groceries']])
    expect(listNames()).toEqual(['Inbox', 'Work', 'Groceries'])
    await openPad(user, 'Groceries')
    await editPad(user)
    expect(screen.getByRole('radio', { name: 'Project' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'List' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await toList(user)
    expect(groups()).toEqual([['Projects', 'Work'], ['Lists', 'Groceries']])
    // A new pad is given its type as it is made.
    await user.click(screen.getByRole('button', { name: 'New pad' }))
    await user.type(screen.getByLabelText('Pad name'), 'Run')
    await user.click(screen.getByRole('radio', { name: 'Habit' }))
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await toList(user)
    expect(groups()).toEqual([['Projects', 'Work'], ['Lists', 'Groceries'], ['Habits', 'Run']])
  })

  it('the Inbox comes first with its icon; it is the root and opens first, and a fixed pad has no sheet; Today is no pad of the list', async () => {
    const user = userEvent.setup()
    resetStore('a\nb')
    render(<App />)
    await screen.findByRole('tree')
    expect(await onList(user, listNames)).toEqual(['Inbox'])
    await toList(user)
    expect(document.querySelector('.pads-page .side-row .glyph svg')).not.toBeNull()
    await openPad(user, 'Inbox')
    expect(openName()).toBe('Inbox')
    expect(texts()).toBe('a\nb')
    // A fixed pad has no menu after its name.
    expect(screen.queryByRole('button', { name: /^Rename, fold in or delete/ })).toBeNull()
    // Today is behind Hours' Today button (2026-12-04), not in the row of pads.
    await goToday(user)
    // The Today screen's heading can be up a moment before its lines take the place of the
    // pad's (openToday runs once the lazy Hours chunk has mounted them): a slow CI runner saw
    // the pad's 'a\nb' still there on 2026-12-10.
    await waitFor(() => expect(texts()).toBe(''))
    await goPad(user)
    expect(openName()).toBe('Inbox')
    expect(texts()).toBe('a\nb')
    // The first test in the file to open Hours loads its chunk cold; a CI runner went past 5s
    // here twice on 2026-12-03 even with testTimeout set in the config, so it says its own.
  }, 20000)

  it('a pad has the way back to the list of pads, which ends with the Archive and New pad', async () => {
    const user = userEvent.setup()
    await mount('a')
    // A pad's first row has the way back to the list, and no pad to pick.
    expect(screen.queryByRole('button', { name: 'New pad' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'All pads' }))
    expect(screen.queryByRole('tree')).toBeNull()
    const items = within(screen.getByRole('navigation', { name: 'Pads' })).getAllByRole('button')
    expect(items.map((b) => b.textContent)).toEqual(['Inbox', 'All Items', 'Archive', '+New pad'])
    await user.click(items[items.length - 1]!)
    await user.type(screen.getByLabelText('Pad name'), 'Work')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(openName()).toBe('Work')
  })

  it('All Items lists every pad\'s lines under a heading for each pad, and its Sort deals them all', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    await newPad(user, 'Work')
    await user.keyboard('w')
    await user.click(screen.getByRole('button', { name: 'All pads' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Pads' })).getByRole('button', { name: 'All Items' }))
    expect(openName()).toBe('All Items')
    expect(location.pathname).toBe('/all')
    expect(texts()).toBe('a\nb\nw')
    expect(screen.getByRole('button', { name: 'Inbox, 2 lines' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Work, 1 line' })).toBeTruthy()
    // A pad's heading folds its lines away.
    await user.click(screen.getByRole('button', { name: 'Inbox, 2 lines' }))
    expect(screen.getAllByRole('treeitem')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    expect(await screen.findByText(/3 to go/)).toBeTruthy()
    expect(location.pathname).toBe('/sort/all')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(location.pathname).toBe('/all')
  })

  it('starts on the Inbox; + makes a pad that opens empty with a line to type into; the list goes back', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    expect(openName()).toBe('Inbox')
    expect(await onList(user, listNames)).toHaveLength(1)
    await newPad(user, 'Work')
    expect(openName()).toBe('Work')
    expect(texts()).toBe('')
    expect(screen.getByRole('textbox', { name: 'Line text' })).toBeInTheDocument()
    await user.keyboard('first thing')
    expect(texts()).toBe('first thing')
    await openPad(user, 'Inbox')
    expect(texts()).toBe('a\nb')
    expect(usePad.getState().editing).toBeNull()
    await openPad(user, 'Work')
    expect(texts()).toBe('first thing')
  })

  it('the … after the open pad\'s name renames or archives the pad; a fixed pad has none', async () => {
    const user = userEvent.setup()
    await mount('a')
    await newPad(user, 'Work')
    expect(await onList(user, listNames)).toEqual(['Inbox', 'Work'])
    await editPad(user)
    const name = screen.getByLabelText('Pad name')
    await user.clear(name)
    await user.type(name, 'Werk')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(openName()).toBe('Werk')
    await editPad(user)
    await user.click(screen.getByRole('button', { name: 'Archive pad…' }))
    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(await onList(user, listNames)).toHaveLength(1)
    expect(openName()).toBe('Inbox')
    expect(screen.getByRole('status')).toHaveTextContent(/Archived “Werk”/)
    expect(screen.queryByRole('button', { name: /^Rename, fold in or delete/ })).toBeNull()
  })

  it('a pad hidden on its sheet leaves the list once another is open; "Hidden pads" in the list brings it back', async () => {
    const user = userEvent.setup()
    await mount('a')
    await newPad(user, 'Sleep')
    await editPad(user)
    await user.click(screen.getByRole('checkbox', { name: /Hide this pad from the list of pads/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    // Still open, so still in the list.
    await toList(user)
    expect(listNames()).toEqual(['Inbox', 'Sleep'])
    await openPad(user, 'Inbox')
    await toList(user)
    expect(listNames()).toEqual(['Inbox'])
    const list = within(screen.getByRole('navigation', { name: 'Pads' }))
    await user.click(list.getByRole('button', { name: 'Hidden pads (1)' }))
    expect(listNames()).toEqual(['Inbox', 'Sleep'])
    await user.click(list.getByRole('button', { name: 'Hide the hidden pads' }))
    expect(listNames()).toEqual(['Inbox'])
  })

  it('Move to… in the toolbar sends the selection to another pad', async () => {
    const user = userEvent.setup()
    await mount('a\nb\n  b1\nc')
    expect(screen.queryByRole('button', { name: 'Move to…' })).not.toBeInTheDocument()
    await newPad(user, 'Work')
    await openPad(user, 'Inbox')
    await user.click(within(rowByText('b')).getByRole('button', { name: /Select line/ }))
    // The chevron that clears the selection says how many lines it holds.
    expect(screen.getByRole('button', { name: 'Clear selection' })).toHaveTextContent('1')
    expect(screen.getByRole('button', { name: 'Clear selection' })).toHaveAttribute('aria-description', '1 line selected')
    await user.click(screen.getByRole('button', { name: 'Move to…' }))
    await user.click(screen.getByRole('menuitem', { name: 'Work' }))
    // The move waits for the focus to leave: the line is still here, selected, and says where it went.
    expect(texts()).toBe('a\nb\n  b1\nc')
    expect(document.querySelector('.row.is-selected > .slot.going')).toHaveTextContent('Moved to Work')
    expect(screen.getAllByRole('status').map((el) => el.textContent).join(' ')).toMatch(/Moved 2 lines to “Work”/)
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(texts()).toBe('a\nc')
    await openPad(user, 'Work')
    expect(texts()).toBe('b\n  b1\n')
  })

  it('Fresh start keeps what was sent right and archives the rest into a dated pad', async () => {
    const user = userEvent.setup()
    await mount('a\nb\n  b1\nc')
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(settings().getByRole('button', { name: 'Fresh start…' }))
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
    const leaving = screen.getByRole('listbox', { name: /move to the new pad/ })
    expect(within(leaving).getAllByRole('option')).toHaveLength(4)
    await user.click(within(leaving).getByRole('option', { name: 'b' }))
    await user.click(screen.getByRole('button', { name: 'Keep the selected lines' }))
    const staying = screen.getByRole('listbox', { name: /stay/ })
    expect(within(staying).getAllByRole('option').map((o) => o.textContent)).toEqual(['b', 'b1'])
    expect(within(leaving).getAllByRole('option')).toHaveLength(2)
    // b1 can come back on its own; it then sits at the top level of the archive.
    await user.click(within(staying).getByRole('option', { name: 'b1' }))
    await user.click(screen.getByRole('button', { name: 'Put the selected lines back' }))
    expect(within(staying).getAllByRole('option').map((o) => o.textContent)).toEqual(['b'])
    const name = screen.getByLabelText('Name for the new pad') as HTMLInputElement
    expect(name.value).toMatch(/^Before \d/)
    await user.clear(name)
    await user.type(name, 'Old stuff')
    await user.click(screen.getByRole('button', { name: 'Start fresh' }))
    await screen.findByRole('tree')
    expect(texts()).toBe('b')
    expect(screen.getByRole('status')).toHaveTextContent(/3 lines went to “Old stuff”/)
    expect(listPads(usePad.getState().all).map((r) => r.text)).toEqual(['Old stuff'])
    await openPad(user, 'Old stuff')
    expect(texts()).toBe('a\nb1\nc')
    // One undo step brings the whole pad back.
    await openPad(user, 'Inbox')
    await user.keyboard('{Meta>}z{/Meta}')
    expect(texts()).toBe('a\nb\n  b1\nc')
    expect(await onList(user, listNames)).toHaveLength(1)
  })

  it('Escape leaves Fresh start without changing anything', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(settings().getByRole('button', { name: 'Fresh start…' }))
    await user.click(screen.getByRole('option', { name: 'a' }))
    await user.click(screen.getByRole('button', { name: 'Keep the selected lines' }))
    await user.keyboard('{Escape}')
    await screen.findByRole('tree')
    expect(texts()).toBe('a\nb')
    expect(await onList(user, listNames)).toHaveLength(1)
  })

  it('the pad sheet moves a pad up and down the list of pads', async () => {
    const user = userEvent.setup()
    await mount('a')
    for (const name of ['One', 'Two']) {
      await newPad(user, name)
    }
    const order = () => listPads(usePad.getState().all).map((r) => r.text)
    await editPad(user)
    expect(screen.getByRole('button', { name: 'Move pad down' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Move pad up' }))
    expect(order()).toEqual(['Two', 'One'])
    expect(screen.getByRole('button', { name: 'Move pad up' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await onList(user, listNames)).toEqual(['Inbox', 'Two', 'One'])
    await editPad(user)
    await user.click(screen.getByRole('button', { name: 'Move pad down' }))
    expect(order()).toEqual(['One', 'Two'])
  })

  it('each pad of the list shows how many open lines its pad has, and nothing at zero; blank lines are not counted', async () => {
    const user = userEvent.setup()
    await mount('keep\n\ntrip\n  flights\n  hotel')
    expect(await onList(user, listCounts)).toEqual(['2'])
    rootPad('trip')
    expect(await onList(user, listCounts)).toEqual(['1', '2'])
    await newPad(user, 'Empty')
    expect(await onList(user, listCounts)).toEqual(['1', '2', ''])
  })

  it('the pad sheet turns the count beside the pad off and back on, for that pad only; the More menu has no count switch', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\nwork\n  mail')
    for (const name of ['trip', 'work']) rootPad(name)
    expect(await onList(user, listCounts)).toEqual(['1', '1', '1'])
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.queryByRole('checkbox')).toBeNull()
    await user.click(within(screen.getByRole('region', { name: 'Settings' })).getByRole('button', { name: 'Back' }))
    await openPad(user, 'trip')
    await editPad(user)
    const box = () => screen.getByRole('checkbox', { name: 'Show the count of open lines beside this pad' })
    expect(box()).toBeChecked()
    await user.click(box())
    expect(box()).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await onList(user, listCounts)).toEqual(['1', '', '1'])
    await openPad(user, 'work')
    await editPad(user)
    expect(box()).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await openPad(user, 'trip')
    await editPad(user)
    await user.click(box())
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await onList(user, listCounts)).toEqual(['1', '1', '1'])
  })

  it('a fixed pad always shows its count, even one hidden from the old menu', async () => {
    initPrefs({ get: () => '{"hiddenCounts":["Inbox"]}', set: () => {} })
    const user = userEvent.setup()
    await mount('keep\nthis')
    expect(await onList(user, listCounts)).toEqual(['2'])
  })

  it('a line made a pad is a sub-pad: Move to lists it as "Pad → Sub-pad", and the list of pads has it under its pad, which jumps to it', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\nlater')
    await user.click(within(rowByText('trip')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'Header' }))
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make pad' }))
    await user.click(within(rowByText('trip')).getByRole('button', { name: 'Deselect line' }))
    // Send a line of the same pad into the sub-pad.
    await user.click(within(rowByText('later')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'Move to…' }))
    expect(within(screen.getByRole('menu', { name: 'Move to pad' })).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['No pad', 'Inbox → trip'])
    await user.click(screen.getByRole('menuitem', { name: 'Inbox → trip' }))
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(texts()).toBe('keep\n#trip\n  later\n  flights')
    // From another pad, the list has the sub-pad under the Inbox, and opens it as a screen of its own.
    await newPad(user, 'Work')
    await toList(user)
    await user.click(within(screen.getByRole('navigation', { name: 'Pads' })).getByRole('button', { name: 'trip' }))
    expect(openName()).toBe('trip')
    expect(texts()).toBe('later\nflights')
    // The way up is the Inbox, where it is still a line.
    await user.click(screen.getByRole('button', { name: 'Up to Inbox' }))
    expect(openName()).toBe('Inbox')
    expect(texts()).toBe('keep\n#trip\n  later\n  flights')
  })

  it('Fold in turns the open pad back into a line of the pad picked, with its lines under it', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\n  hotel')
    rootPad('trip')
    await openPad(user, 'trip')
    await editPad(user)
    await user.selectOptions(screen.getByLabelText('Fold into'), 'main')
    await user.click(screen.getByRole('button', { name: 'Fold in' }))
    expect(await onList(user, listNames)).toEqual(['Inbox'])
    expect(texts()).toBe('trip\n  flights\n  hotel\nkeep')
    expect(screen.getByText(/“trip” is a line in Inbox now/)).toBeInTheDocument()
  })

  it('Make pad in the toolbar lists a line where it is, under its pad, and Not a pad takes it off', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\n  hotel')
    await user.click(within(rowByText('flights')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make pad' }))
    expect(screen.getByText(/“flights” is a pad under Inbox now/)).toBeInTheDocument()
    // Nothing moved, and no pad was made: the line is listed under the Inbox.
    expect(texts()).toBe('keep\ntrip\n  flights\n  hotel')
    expect(await onList(user, listNames)).toEqual(['Inbox'])
    await toList(user)
    expect(within(screen.getByRole('navigation', { name: 'Pads' })).getByRole('button', { name: 'flights' })).toBeInTheDocument()
    await openPad(user, 'Inbox')
    if (!screen.queryByRole('button', { name: 'More actions' })) await user.click(within(rowByText('flights')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Not a pad' }))
    await toList(user)
    expect(within(screen.getByRole('navigation', { name: 'Pads' })).queryByRole('button', { name: 'flights' })).toBeNull()
  })
})

describe('the modes', () => {
  beforeEach(() => {
    initPrefs({ get: () => null, set: () => {} })
    Element.prototype.scrollIntoView = () => {}
  })

  it('has no Categories mode: a pad is the category', async () => {
    await mount('a\n  a1\nb')
    const modes = within(screen.getByRole('group', { name: 'Mode' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(modes).toEqual(['Hours', 'Timeblock', 'Today', 'Focus', 'Diary', 'Sort view', 'New item', 'Pads', 'Settings'])
    expect(screen.queryByRole('button', { name: 'Categories' })).toBeNull()
  })
})

// Today is a view, not a pad: every line given to the day, from the Inbox and every pad.
describe('Today', () => {
  beforeEach(() => {
    initPrefs({ get: () => null, set: () => {} })
    Element.prototype.scrollIntoView = () => {}
  })

  const all = () => usePad.getState().all
  const row = (text: string) => document.querySelector(`[role="treeitem"][data-id="${idOf(all(), text)}"]`) as HTMLElement
  const chip = (text: string) => row(text).querySelector('.slot')
  // The view as drawn, top down: each line's words, and the section's heading where it sits.
  const rowWords = (el: Element) => [...(el.querySelector('.text')?.childNodes ?? [])].filter((n) => !(n instanceof HTMLElement && n.matches('.slot, .placeholder'))).map((n) => n.textContent).join('')
  const drawn = () => [...document.querySelectorAll('[role="tree"] [role="treeitem"], [role="tree"] .due-head h2')].map((el) => (el.matches('h2') ? `[${(el.querySelector('.section-name') ?? el).textContent!.trim()}]` : rowWords(el)))
  // The Inbox's own lines in the table, top down, the ones Today holds included (the view leaves those out).
  const inbox = () => shape(scopePad(all(), null))

  // The Inbox holds four lines and Work one. Given to today: "call mum" (no hour), "buy
  // milk" (3pm) and Work's "ship it" (no hour). "old bill" was for yesterday; "plain" has no day.
  function give() {
    const { day } = dayNow()
    act(() => {
      applyAll((rows, ctx) => {
        const made = createPad(rows, ctx, 'Work')
        let out = insertAt(made.rows, ctx, { parentId: made.padId, afterId: null }, 'ship it').rows
        out = setSlot(out, ctx, [idOf(out, 'call mum'), idOf(out, 'ship it')], day)
        out = setSlot(out, ctx, [idOf(out, 'buy milk')], slotKey(day, 15))
        return setSlot(out, ctx, [idOf(out, 'old bill')], shiftDay(day, -1))
      })
    })
    return day
  }
  async function scene() {
    await mount('call mum\nbuy milk\nold bill\nplain')
    return give()
  }

  it('Today is no pad of the list: it is behind Hours\' Today button, and shows the day\'s lines from every pad, the ones with an hour after its own, under Hourly Items', async () => {
    const user = userEvent.setup()
    await scene()
    expect(await onList(user, listNames)).toEqual(['Inbox', 'Work'])
    expect(listPads(all()).map((r) => r.text)).toEqual(['Work'])
    // The Inbox has what the day holds, the late line too, in its bottom section: the line of no day is over it.
    expect(drawn()).toEqual(['plain', '[Scheduled]', 'call mum', 'buy milk', 'old bill'])
    await goToday(user)
    // Its own lines first, the Inbox's then the other pads', then the one with an hour, under
    // "Hourly Items"; the late one is under "Leftovers"; a line of no day is not there.
    expect(drawn()).toEqual(['call mum', 'ship it', '[Hourly Items]', 'buy milk', '[Leftovers]', 'old bill'])
    // The lines are the pads' own rows: an edit here is an edit there.
    await user.click(within(row('ship it')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(all()[idOf(all(), 'ship it')]).toMatchObject({ done: true, parentId: listPads(all())[0]!.id })
  })

  it('a line of a pad with an icon shows it in Today, where pads mix, and in its own pad', async () => {
    const user = userEvent.setup()
    await scene()
    act(() => cmdSetLook(listPads(all())[0]!.id, { icon: '💼', color: 'moss' }))
    await goToday(user)
    expect(within(row('ship it')).getByRole('button', { name: 'Category: Work' })).toHaveTextContent('💼')
    // A line of the Inbox has no pad to say.
    expect(within(row('call mum')).queryByRole('button', { name: /^Category/ })).toBeNull()
    await goPad(user)
    await openPad(user, 'Work')
    expect(within(row('ship it')).getByRole('button', { name: 'Category: Work' })).toHaveTextContent('💼')
  })

  it('a section folds away under its heading and opens again, and a folded one is skipped by the keys', async () => {
    const user = userEvent.setup()
    await scene()
    await goToday(user)
    const head = (name: RegExp) => screen.getByRole('button', { name })
    expect(head(/^Leftovers, 1 line$/)).toHaveAttribute('aria-expanded', 'true')
    await user.click(head(/^Leftovers, 1 line$/))
    // The heading stays, with its count; its line is not drawn.
    expect(head(/^Leftovers, 1 line$/)).toHaveAttribute('aria-expanded', 'false')
    // (Folded with nothing drawn after it, its heading is drawn after the last row.)
    expect(drawn()).toEqual(['call mum', 'ship it', '[Hourly Items]', 'buy milk', '[Leftovers]'])
    expect(usePad.getState().folded).toEqual(['stale'])
    // Down from the last line of the list has nowhere to go: the folded section is skipped.
    await user.click(within(row('buy milk')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{ArrowDown}')
    expect(usePad.getState().selection).toEqual([idOf(all(), 'buy milk')])
    await user.keyboard('{Escape}')
    await user.click(head(/^Leftovers, 1 line$/))
    expect(drawn()).toEqual(['call mum', 'ship it', '[Hourly Items]', 'buy milk', '[Leftovers]', 'old bill'])
  })

  it('Today is over the pad that was open: back in the Pad mode that pad is on screen', async () => {
    const user = userEvent.setup()
    await scene()
    expect(openName()).toBe('Inbox')
    await goToday(user)
    expect(usePad.getState().dayId).not.toBeNull()
    await goPad(user)
    expect(usePad.getState().dayId).toBeNull()
    expect(openName()).toBe('Inbox')
    expect(texts()).toBe('plain\ncall mum\nbuy milk\nold bill')
    await openPad(user, 'Work')
    expect(openName()).toBe('Work')
  })

  it('a line typed in Today is a line of the Inbox with a "Today" chip; one typed under a scheduled line shares its hour', async () => {
    const user = userEvent.setup()
    const day = await scene()
    await goToday(user)
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('call mum').querySelector('.text')! })
    await user.keyboard('{End}{Enter}water the ferns')
    expect(all()[idOf(all(), 'water the ferns')]).toMatchObject({ parentId: null, slot: day })
    // It is in the view, among the day's own lines.
    await user.keyboard('{Escape}')
    expect(drawn()).toEqual(['call mum', 'water the ferns', 'ship it', '[Hourly Items]', 'buy milk', '[Leftovers]', 'old bill'])
    // Under a line with an hour, the new line takes that hour.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('buy milk').querySelector('.text')! })
    await user.keyboard('{End}{Enter}and eggs{Escape}')
    expect(all()[idOf(all(), 'and eggs')]).toMatchObject({ parentId: null, slot: slotKey(day, 15) })
    expect(drawn()).toEqual(['call mum', 'water the ferns', 'ship it', '[Hourly Items]', 'buy milk', 'and eggs', '[Leftovers]', 'old bill'])
    // Among the Inbox's rows each new one is at the top, the first with the day on its chip.
    expect(inbox()).toBe('and eggs\nwater the ferns\ncall mum\nbuy milk\nold bill\nplain')
    expect(chip('water the ferns')).toHaveTextContent('Today')
    expect(chip('water the ferns')).not.toHaveClass('is-late')
    // The Inbox has them under the line of no day, which has no chip.
    await goPad(user)
    expect(texts()).toBe('plain\nand eggs\nwater the ferns\ncall mum\nbuy milk\nold bill')
    expect(chip('plain')).toBeNull()
  })

  it('a line typed in Today is drawn beside the line above it and is a line of the Inbox, whatever pad that line is in', async () => {
    const user = userEvent.setup()
    const day = await scene()
    await goToday(user)
    // Under a line of the Inbox: an Inbox line, right after it there.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('call mum').querySelector('.text')! })
    await user.keyboard('{End}{Enter}water the ferns{Escape}')
    // Under a line of another pad: a line of the Inbox too, drawn right after it. A new line has no pad.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('ship it').querySelector('.text')! })
    await user.keyboard('{End}{Enter}tell the team{Escape}')
    expect(all()[idOf(all(), 'water the ferns')]).toMatchObject({ parentId: null, slot: day })
    expect(all()[idOf(all(), 'tell the team')]).toMatchObject({ parentId: null, slot: day })
    // The view keeps them where they were typed.
    expect(drawn()).toEqual(['call mum', 'water the ferns', 'ship it', 'tell the team', '[Hourly Items]', 'buy milk', '[Leftovers]', 'old bill'])
    expect(inbox()).toBe('tell the team\nwater the ferns\ncall mum\nbuy milk\nold bill\nplain')
    // Under a late line: it shares that line's day, so it stays in Leftovers beside it.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('old bill').querySelector('.text')! })
    await user.keyboard('{End}{Enter}pay it{Escape}')
    expect(all()[idOf(all(), 'pay it')]).toMatchObject({ parentId: null, slot: shiftDay(day, -1) })
    expect(drawn()).toEqual(['call mum', 'water the ferns', 'ship it', 'tell the team', '[Hourly Items]', 'buy milk', '[Leftovers]', 'old bill', 'pay it'])
    await goPad(user)
    expect(texts().split('\n')[0]).toBe('plain')
    expect(drawn().slice(0, 2)).toEqual(['plain', '[Scheduled]'])
    await openPad(user, 'Work')
    expect(texts().split('\n').filter(Boolean)).toEqual(['ship it'])
  })

  it('a line typed in an empty Today goes to the top of the Inbox, with the day', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    const { day } = dayNow()
    await goToday(user)
    expect(drawn()).toEqual([])
    await user.click(screen.getByLabelText('New line in Today'))
    await user.keyboard('first of the day{Escape}')
    expect(all()[idOf(all(), 'first of the day')]).toMatchObject({ parentId: null, slot: day })
    expect(drawn()).toEqual(['first of the day'])
    expect(inbox()).toBe('first of the day\na\nb')
    expect(chip('first of the day')).toHaveTextContent('Today')
    // The Inbox has it under the others: it has a day.
    await goPad(user)
    expect(texts()).toBe('a\nb\nfirst of the day')
  })

  it('a line of a past day is in Today with a late "Yesterday" chip; a line of today has a plain one', async () => {
    const user = userEvent.setup()
    await scene()
    await goToday(user)
    expect(chip('old bill')).toHaveTextContent('Yesterday')
    expect(chip('old bill')).toHaveClass('slot', 'is-late')
    expect(chip('call mum')).toHaveTextContent('Today')
    expect(chip('call mum')).toHaveClass('slot')
    expect(chip('call mum')).not.toHaveClass('is-late')
    // Crossed out, it is late no more, and stays in the day it was done in.
    await user.click(within(row('old bill')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(chip('old bill')).not.toHaveClass('is-late')
    expect(drawn()).toContain('old bill')
  })

  it('Today\'s tab counts the day\'s own open lines: not the ones with an hour, not the done ones', async () => {
    const user = userEvent.setup()
    await mount('call mum\nbuy milk\nold bill\nplain')
    expect(await onList(user, listCounts)).toEqual(['4'])
    give()
    // The Inbox counts only the line the day does not hold.
    expect(await onList(user, listCounts)).toEqual(['1', '1'])
    // call mum, old bill (late) and Work's ship it. Buy milk has an hour.
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(await screen.findByRole('tab', { name: 'Today, 3 to schedule' }, { timeout: 8000 })).toBeInTheDocument()
    await screen.findByRole('heading', { name: 'Today' })
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Hours' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(within(row('call mum')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{Meta>}{Enter}{/Meta}{Escape}')
    await user.click(within(row('ship it')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{Meta>}{Enter}{/Meta}{Escape}')
    await goPad(user)
    expect(await onList(user, listCounts)).toEqual(['1', ''])
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(await screen.findByRole('tab', { name: 'Today, 1 to schedule' })).toBeInTheDocument()
  })

  it('a line given to today goes to the bottom section of the Inbox once it is let go of, and the Inbox counts one less', async () => {
    const user = userEvent.setup()
    await mount('call mum\nbuy milk\nplain')
    const { day } = dayNow()
    expect(await onList(user, listCounts)).toEqual(['3'])
    await user.click(within(row('call mum')).getByRole('button', { name: 'Select line' }))
    expect(usePad.getState().selection).toEqual([idOf(all(), 'call mum')])
    act(() => void cmdSetSlot(day))
    // Still a row of the Inbox in the table, with the day. While it is selected it stays
    // where it is, with the day on its chip; let go of, the Inbox no longer shows it.
    expect(all()[idOf(all(), 'call mum')]).toMatchObject({ parentId: null, slot: day, deletedAt: null })
    expect(drawn()).toEqual(['call mum', 'buy milk', 'plain'])
    expect(chip('call mum')).toHaveTextContent('Today')
    act(() => usePad.setState({ selection: [], anchorId: null, focusId: null }))
    expect(texts()).toBe('buy milk\nplain\ncall mum')
    expect(drawn()).toEqual(['buy milk', 'plain', '[Scheduled]', 'call mum'])
    expect(usePad.getState()).toMatchObject({ selection: [], anchorId: null, focusId: null })
    expect(await onList(user, listCounts)).toEqual(['2'])
    await goToday(user)
    expect(drawn()).toEqual(['call mum'])
    expect(chip('call mum')).toHaveTextContent('Today')
    // Taken out of the day there, it is the Inbox's to show again.
    await user.click(within(row('call mum')).getByRole('button', { name: 'Select line' }))
    act(() => void cmdSetSlot(null))
    expect(drawn()).toEqual([])
    await goPad(user)
    expect(texts()).toBe('call mum\nbuy milk\nplain')
    expect(await onList(user, listCounts)).toEqual(['3'])
  })

  it('a line given to a later day goes to the bottom section of the Inbox too, and is in Future, not in Today', async () => {
    const user = userEvent.setup()
    const day = await scene()
    act(() => {
      applyAll((rows, ctx) => {
        let out = insertAt(rows, ctx, { parentId: null, afterId: null }, 'next week').rows
        out = insertAt(out, ctx, { parentId: null, afterId: null }, 'dentist').rows
        out = setSlot(out, ctx, [idOf(out, 'next week')], shiftDay(day, 7))
        return setSlot(out, ctx, [idOf(out, 'dentist')], slotKey(shiftDay(day, 1), 9))
      })
    })
    expect(drawn().slice(0, 2)).toEqual(['plain', '[Scheduled]'])
    expect(drawn()).toHaveLength(7)
    expect(await onList(user, listCounts)).toEqual(['1', '1'])
    await goToday(user)
    // Today is the day and nothing after it.
    expect(drawn()).toEqual(['call mum', 'ship it', '[Hourly Items]', 'buy milk', '[Leftovers]', 'old bill'])
    // Future, another of the screen's tabs, has them: the earliest first, at its top with no heading.
    await user.click(screen.getByRole('tab', { name: /^Future/ }))
    expect(drawn()).toEqual(['dentist', 'next week'])
    expect(chip('dentist')).not.toHaveClass('is-late')
    // And back.
    await user.click(screen.getByRole('tab', { name: /^Today/ }))
    expect(drawn()).toEqual(['call mum', 'ship it', '[Hourly Items]', 'buy milk', '[Leftovers]', 'old bill'])
  })

  it('a line that waits for a later day goes to the bottom section of the Inbox; Remind is a tab of the Today screen that lists the line under its day', async () => {
    await mount('a\nb\nc')
    const { day } = dayNow()
    act(() => void cmdBoomerang(shiftDay(day, 2), [idOf(all(), 'b')]))
    expect(drawn()).toEqual(['a', 'c', '[Later]', 'b'])
    const user = userEvent.setup()
    expect(await onList(user, listNames)).toEqual(['Inbox'])
    // A line that waits is not the day's: Today stays empty and the Inbox counts its own two.
    expect(await onList(user, listCounts)).toEqual(['2'])
    await goLater(user)
    // Its day is folded until its heading is pressed, and says how many lines it has.
    const head = await screen.findByRole('button', { name: /, 1 line$/ })
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryAllByRole('treeitem')).toHaveLength(0)
    await user.click(head)
    expect(screen.getAllByRole('treeitem')).toHaveLength(1)
    expect(document.body).not.toHaveTextContent(/boomerang/i)
  })
})
