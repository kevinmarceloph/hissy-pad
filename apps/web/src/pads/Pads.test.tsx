import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPad, idOf, insertAt, listPads, scopePad, setCategory, setSlot, shape, slotKey } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { App } from '../app/App'
import { applyAll, cmdBoomerang, dayNow, initPrefs, resetStore, usePad } from '@hissypad/state'
import { cmdSetSlot } from '@hissypad/state/hours'
import { adoptLineCategories } from '@hissypad/state/hours'

// The Settings screen (the gear): its rows.
const settings = () => within(screen.getByRole('region', { name: 'Settings' }))

async function mount(outline?: string) {
  resetStore(outline)
  const utils = render(<App />)
  await screen.findByRole('tree')
  return utils
}

const texts = () => shape(usePad.getState().rows)
// The tabs of the pads: Later, a view that is always there after the Inbox, has tests of its own.
const padTabs = () => screen.getAllByRole('tab').filter((t) => t.querySelector('.name')!.textContent !== 'Later')
const tab = (name: string) => screen.getAllByRole('tab').find((t) => t.querySelector('.name')!.textContent === name)!
// Today is a mode of its own, between Hours and Pad (2026-12-04; a tab of the row of pads
// before): its button, then the day's lines drawn by the pad's own editor.
async function goToday(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Today' }))
  await screen.findByRole('heading', { name: 'Today' }, { timeout: 8000 })
}
const goPad = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Pad' }))
const rowByText = (t: string) => screen.getAllByRole('treeitem').find((el) => (el.textContent ?? '').replace(/​/g, '').trim() === t)!

describe('pads', () => {
  beforeEach(() => {
    initPrefs({ get: () => null, set: () => {} })
    Element.prototype.scrollIntoView = () => {}
  })

  it('the Inbox comes first with its icon; it is the root and opens first, and a fixed tab opens no sheet; Today is no tab', async () => {
    const user = userEvent.setup()
    resetStore('a\nb')
    render(<App />)
    await screen.findByRole('tree')
    expect(padTabs().map((t) => t.querySelector('.name')!.textContent)).toEqual(['Inbox'])
    expect(padTabs().every((t) => t.querySelector('.glyph svg'))).toBe(true)
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    expect(texts()).toBe('a\nb')
    await user.click(tab('Inbox'))
    expect(document.querySelector('dialog.pad-sheet')).not.toHaveAttribute('open')
    // Today is behind Hours' Today button (2026-12-04), not in the row of pads.
    await goToday(user)
    expect(texts()).toBe('')
    await goPad(user)
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    expect(texts()).toBe('a\nb')
    // The first test in the file to open Hours loads its chunk cold; a CI runner went past 5s
    // here twice on 2026-12-03 even with testTimeout set in the config, so it says its own.
  }, 20000)

  it('the + is after the last tab, in the row that scrolls, and the list of every pad ends with New pad', async () => {
    const user = userEvent.setup()
    await mount('a')
    expect(screen.getByRole('tablist').lastElementChild).toBe(screen.getByRole('button', { name: 'New pad' }))
    await user.click(screen.getByRole('button', { name: 'Jump to a pad' }))
    const items = screen.getAllByRole('menuitem')
    expect(items[items.length - 1]).toHaveTextContent('New pad')
    await user.click(items[items.length - 1]!)
    await user.type(screen.getByLabelText('Pad name'), 'Work')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(tab('Work')).toHaveAttribute('aria-selected', 'true')
  })

  it('starts on the Inbox; + makes a pad that opens empty with a line to type into; tabs switch back', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    expect(padTabs()).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'New pad' }))
    await user.type(screen.getByLabelText('Pad name'), 'Work')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(tab('Work')).toHaveAttribute('aria-selected', 'true')
    expect(texts()).toBe('')
    expect(screen.getByRole('textbox', { name: 'Line text' })).toBeInTheDocument()
    await user.keyboard('first thing')
    expect(texts()).toBe('first thing')
    await user.click(tab('Inbox'))
    expect(texts()).toBe('a\nb')
    expect(usePad.getState().editing).toBeNull()
    await user.click(tab('Work'))
    expect(texts()).toBe('first thing')
  })

  it('clicking the open tab renames or archives the pad; a fixed tab has no such sheet', async () => {
    const user = userEvent.setup()
    await mount('a')
    await user.click(screen.getByRole('button', { name: 'New pad' }))
    await user.type(screen.getByLabelText('Pad name'), 'Work')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(padTabs().map((t) => t.querySelector('.name')!.textContent)).toEqual(['Inbox', 'Work'])
    await user.click(tab('Work'))
    const name = screen.getByLabelText('Pad name')
    await user.clear(name)
    await user.type(name, 'Werk')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(tab('Werk')).toBeInTheDocument()
    await user.click(tab('Werk'))
    await user.click(screen.getByRole('button', { name: 'Archive pad…' }))
    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(padTabs()).toHaveLength(1)
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('status')).toHaveTextContent(/Archived “Werk”/)
    await user.click(tab('Inbox'))
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('Move to… in the toolbar sends the selection to another pad', async () => {
    const user = userEvent.setup()
    await mount('a\nb\n  b1\nc')
    expect(screen.queryByRole('button', { name: 'Move to…' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New pad' }))
    await user.type(screen.getByLabelText('Pad name'), 'Work')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await user.click(tab('Inbox'))
    await user.click(within(rowByText('b')).getByRole('button', { name: /Select line/ }))
    await user.click(screen.getByRole('button', { name: 'Move to…' }))
    await user.click(screen.getByRole('menuitem', { name: 'Work' }))
    expect(texts()).toBe('a\nc')
    expect(screen.getByRole('status')).toHaveTextContent(/Moved 2 lines to “Work”/)
    await user.click(tab('Work'))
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
    await user.click(tab('Old stuff'))
    expect(texts()).toBe('a\nb1\nc')
    // One undo step brings the whole pad back.
    await user.click(tab('Inbox'))
    await user.keyboard('{Meta>}z{/Meta}')
    expect(texts()).toBe('a\nb\n  b1\nc')
    expect(padTabs()).toHaveLength(1)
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
    expect(padTabs()).toHaveLength(1)
  })

  it('the pad sheet moves a pad left and right among the tabs', async () => {
    const user = userEvent.setup()
    await mount('a')
    for (const name of ['One', 'Two']) {
      await user.click(screen.getByRole('button', { name: 'New pad' }))
      await user.type(screen.getByLabelText('Pad name'), name)
      await user.click(screen.getByRole('button', { name: 'Create' }))
    }
    const names = () => padTabs().map((t) => t.querySelector('.name')!.textContent)
    await user.click(tab('Two'))
    expect(screen.getByRole('button', { name: 'Move pad right' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Move pad left' }))
    expect(names()).toEqual(['Inbox', 'Two', 'One'])
    expect(screen.getByRole('button', { name: 'Move pad left' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Move pad right' }))
    expect(names()).toEqual(['Inbox', 'One', 'Two'])
  })

  it('each tab shows how many open lines its pad has, and nothing at zero; blank lines are not counted', async () => {
    const user = userEvent.setup()
    await mount('keep\n\ntrip\n  flights\n  hotel')
    const counts = () => padTabs().map((t) => t.querySelector('.n')?.textContent?.trim() ?? '')
    expect(counts()).toEqual(['2'])
    await user.click(within(rowByText('trip')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make pad' }))
    expect(counts()).toEqual(['1', '2'])
    await user.click(screen.getByRole('button', { name: 'New pad' }))
    await user.type(screen.getByLabelText('Pad name'), 'Empty')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(counts()).toEqual(['1', '2', ''])
  })

  it('the pad sheet turns the count on its tab off and back on, for that pad only; the More menu has no count switch', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\nwork\n  mail')
    const counts = () => padTabs().map((t) => t.querySelector('.n')?.textContent?.trim() ?? '')
    for (const name of ['trip', 'work']) {
      await user.click(within(rowByText(name)).getByRole('button', { name: 'Select line' }))
      await user.click(screen.getByRole('button', { name: 'More actions' }))
      await user.click(screen.getByRole('menuitem', { name: 'Make pad' }))
    }
    expect(counts()).toEqual(['1', '1', '1'])
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.queryByRole('checkbox')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(tab('trip'))
    await user.click(tab('trip'))
    const box = () => screen.getByRole('checkbox', { name: 'Show the count of open lines on this tab' })
    expect(box()).toBeChecked()
    await user.click(box())
    expect(box()).not.toBeChecked()
    expect(counts()).toEqual(['1', '', '1'])
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(tab('work'))
    await user.click(tab('work'))
    expect(box()).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(tab('trip'))
    await user.click(tab('trip'))
    await user.click(box())
    expect(counts()).toEqual(['1', '1', '1'])
  })

  it('a fixed pad always shows its count, even one hidden from the old menu', async () => {
    initPrefs({ get: () => '{"hiddenCounts":["Inbox"]}', set: () => {} })
    await mount('keep\nthis')
    expect(tab('Inbox').querySelector('.n')?.textContent?.trim()).toBe('2')
  })

  it('a top-level header is a sub-pad: Move to lists it as "Pad → Sub-pad", and the chevron beside the tab jumps to it', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\nlater')
    expect(screen.queryByRole('button', { name: 'Sub-pads of Inbox' })).toBeNull()
    await user.click(within(rowByText('trip')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'Header' }))
    await user.click(within(rowByText('trip')).getByRole('button', { name: 'Deselect line' }))
    // Send a line of the same pad into the sub-pad.
    await user.click(within(rowByText('later')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'Move to…' }))
    expect(within(screen.getByRole('menu', { name: 'Move to pad' })).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Today', 'Inbox → trip'])
    await user.click(screen.getByRole('menuitem', { name: 'Inbox → trip' }))
    expect(texts()).toBe('keep\n#trip\n  later\n  flights')
    // From another pad, the chevron beside Inbox lists its sub-pads and opens the Inbox at it.
    await user.click(screen.getByRole('button', { name: 'New pad' }))
    await user.type(screen.getByLabelText('Pad name'), 'Work')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Sub-pads of Inbox' }))
    await user.click(within(screen.getByRole('menu', { name: 'Sub-pads of Inbox' })).getByRole('menuitem', { name: /trip/ }))
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('menu', { name: 'Sub-pads of Inbox' })).toBeNull()
    expect(usePad.getState().reveal?.id).toBe(rowByText('trip').getAttribute('data-id'))
  })

  it('Fold in turns the open pad back into a line of the pad picked, with its lines under it', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\n  hotel')
    await user.click(within(rowByText('trip')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make pad' }))
    await user.click(tab('trip'))
    await user.click(tab('trip'))
    await user.selectOptions(screen.getByLabelText('Fold into'), 'main')
    await user.click(screen.getByRole('button', { name: 'Fold in' }))
    expect(padTabs().map((t) => t.querySelector('.name')!.textContent)).toEqual(['Inbox'])
    expect(texts()).toBe('trip\n  flights\n  hotel\nkeep')
    expect(screen.getByText(/“trip” is a line in Inbox now/)).toBeInTheDocument()
  })

  it('Make pad in the toolbar turns a line into a tab with its sub items inside', async () => {
    const user = userEvent.setup()
    await mount('keep\ntrip\n  flights\n  hotel')
    await user.click(within(rowByText('trip')).getByRole('button', { name: 'Select line' }))
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make pad' }))
    expect(padTabs().map((t) => t.querySelector('.name')!.textContent)).toEqual(['Inbox', 'trip'])
    expect(texts()).toBe('keep')
    expect(screen.getByText(/“trip” is a pad now/)).toBeInTheDocument()
    await user.click(tab('trip'))
    expect(texts()).toBe('flights\nhotel')
  })
})

describe('a category view', () => {
  beforeEach(() => {
    initPrefs({ get: () => null, set: () => {} })
    Element.prototype.scrollIntoView = () => {}
  })

  it('is a mode after Pad: the category\'s lines by pad, with no icons; a pad\'s heading goes back to the Pad', async () => {
    const user = userEvent.setup()
    await mount('a\n  a1\n  a2\nb')
    const work = { id: 'c-work', label: 'Work', icon: '💻', color: 'cobalt' as const, position: 0, archived: false, updatedAt: 1 }
    act(() => {
      adoptLineCategories([work])
      applyAll((all, ctx) => setCategory(all, ctx, [idOf(all, 'a1')], work.id))
    })
    const modes = within(screen.getByRole('group', { name: 'Mode' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(modes).toEqual(['Hours', 'Today', 'Pad', 'Categories'])
    await user.click(screen.getByRole('button', { name: 'Pad' }))
    expect(rowByText('💻a1')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Categories' }))
    expect(location.hash).toBe('#categories')
    const pick = () => screen.getByRole('button', { name: /^Category: / })
    expect(pick()).toHaveAccessibleName('Category: Work, 1 line. Pick another')
    expect(screen.queryByRole('tablist', { name: 'Pads' })).toBeNull()
    expect(texts()).toBe('a\n  a1')
    expect(document.querySelector('.cat-head')!.textContent).toBe('Inbox')
    expect(document.querySelector('.row .category')).toBeNull()
    expect(rowByText('a1')).toHaveClass('cat-cobalt')
    // Hours and back: the category is closed on the way out and opened again on the way in.
    await user.click(screen.getByRole('button', { name: 'Hours' }))
    expect(usePad.getState().catId).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Categories' }))
    expect(texts()).toBe('a\n  a1')
    // The dropdown lists the categories and, last, No category: the lines that have none.
    await user.click(pick())
    const items = within(screen.getByRole('menu', { name: 'Categories' })).getAllByRole('menuitemradio')
    expect(items.map((i) => i.textContent)).toEqual(['💻Work 1', 'No category 3'])
    expect(items[0]).toHaveAttribute('aria-checked', 'true')
    await user.click(items[1]!)
    expect(screen.queryByRole('menu', { name: 'Categories' })).toBeNull()
    expect(pick()).toHaveAccessibleName('Category: No category, 3 lines. Pick another')
    expect(texts()).toBe('a\n  a1\n  a2\nb')
    expect(document.querySelector('.row .category')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Inbox' }))
    expect(location.hash).toBe('#pads')
    expect(texts()).toBe('a\n  a1\n  a2\nb')
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    act(() => adoptLineCategories([]))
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
  const counts = () => padTabs().map((t) => t.querySelector('.n')?.textContent?.trim() ?? '')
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

  it('Today is no tab: it is behind Hours\' Today button, and shows the day\'s lines from every pad, the ones with an hour under "Hourly Schedule"', async () => {
    const user = userEvent.setup()
    await scene()
    expect(padTabs().map((t) => t.querySelector('.name')!.textContent)).toEqual(['Inbox', 'Work'])
    expect(listPads(all()).map((r) => r.text)).toEqual(['Work'])
    // The Inbox leaves out what the day holds, the late line too: only the line of no day is there.
    expect(drawn()).toEqual(['plain'])
    await goToday(user)
    // Its own lines first, the Inbox's then the other pads', then the late one under "Stale";
    // a line of no day is not there.
    expect(drawn()).toEqual(['call mum', 'ship it', '[Stale]', 'old bill', '[Hourly Schedule]', 'buy milk'])
    // The lines are the pads' own rows: an edit here is an edit there.
    await user.click(within(row('ship it')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(all()[idOf(all(), 'ship it')]).toMatchObject({ done: true, parentId: listPads(all())[0]!.id })
  })

  it('a section folds away under its heading and opens again, and a folded one is skipped by the keys', async () => {
    const user = userEvent.setup()
    await scene()
    await goToday(user)
    const head = (name: RegExp) => screen.getByRole('button', { name })
    expect(head(/^Stale, 1 line$/)).toHaveAttribute('aria-expanded', 'true')
    await user.click(head(/^Stale, 1 line$/))
    // The heading stays, with its count; its line is not drawn.
    expect(head(/^Stale, 1 line$/)).toHaveAttribute('aria-expanded', 'false')
    expect(drawn()).toEqual(['call mum', 'ship it', '[Stale]', '[Hourly Schedule]', 'buy milk'])
    expect(usePad.getState().folded).toEqual(['stale'])
    // Down from the last of the day's own lines goes past the folded section.
    await user.click(within(row('ship it')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{ArrowDown}')
    expect(usePad.getState().selection).toEqual([idOf(all(), 'buy milk')])
    // The last section folded: its heading is drawn after the last row.
    await user.keyboard('{Escape}')
    await user.click(head(/^Hourly Schedule, 1 line$/))
    expect(drawn()).toEqual(['call mum', 'ship it', '[Stale]', '[Hourly Schedule]'])
    expect(usePad.getState().selection).toEqual([])
    await user.click(head(/^Stale, 1 line$/))
    expect(drawn()).toEqual(['call mum', 'ship it', '[Stale]', 'old bill', '[Hourly Schedule]'])
  })

  it('Today is over the pad that was open: back in the Pad mode that pad is on screen, its tab selected', async () => {
    const user = userEvent.setup()
    await scene()
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    await goToday(user)
    expect(usePad.getState().dayId).not.toBeNull()
    await goPad(user)
    expect(usePad.getState().dayId).toBeNull()
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    expect(texts()).toBe('plain')
    await user.click(tab('Work'))
    expect(tab('Work')).toHaveAttribute('aria-selected', 'true')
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
    expect(drawn().slice(0, drawn().indexOf('[Hourly Schedule]'))).toContain('water the ferns')
    expect(drawn().slice(drawn().indexOf('[Hourly Schedule]'))).toEqual(['[Hourly Schedule]', 'buy milk'])
    // Under a line with an hour, the new line takes that hour.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('buy milk').querySelector('.text')! })
    await user.keyboard('{End}{Enter}and eggs{Escape}')
    expect(all()[idOf(all(), 'and eggs')]).toMatchObject({ parentId: null, slot: slotKey(day, 15) })
    expect(drawn().slice(drawn().indexOf('[Hourly Schedule]')).sort()).toEqual(['[Hourly Schedule]', 'and eggs', 'buy milk'])
    // Among the Inbox's rows each is right after the line it was typed under, the first with the day on its chip.
    expect(inbox()).toBe('call mum\nwater the ferns\nbuy milk\nand eggs\nold bill\nplain')
    expect(chip('water the ferns')).toHaveTextContent('Today')
    expect(chip('water the ferns')).not.toHaveClass('is-late')
    // The Inbox shows none of them: they have a day. The line of no day has no chip.
    await goPad(user)
    expect(texts()).toBe('plain')
    expect(chip('plain')).toBeNull()
  })

  it('a line typed in Today lands beside the line above it, in that line\'s pad; in an empty Today it goes to the top of the Inbox', async () => {
    const user = userEvent.setup()
    const day = await scene()
    await goToday(user)
    // Under a line of the Inbox: an Inbox line, right after it there.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('call mum').querySelector('.text')! })
    await user.keyboard('{End}{Enter}water the ferns{Escape}')
    // Under a line of another pad: a line of that pad, right after it.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('ship it').querySelector('.text')! })
    await user.keyboard('{End}{Enter}tell the team{Escape}')
    expect(all()[idOf(all(), 'water the ferns')]).toMatchObject({ parentId: null, slot: day })
    expect(all()[idOf(all(), 'tell the team')]).toMatchObject({ parentId: listPads(all())[0]!.id, slot: day })
    // The view keeps them where they were typed.
    expect(drawn()).toEqual(['call mum', 'water the ferns', 'ship it', 'tell the team', '[Stale]', 'old bill', '[Hourly Schedule]', 'buy milk'])
    expect(inbox()).toBe('call mum\nwater the ferns\nbuy milk\nold bill\nplain')
    // Under a late line: it shares that line's day, so it stays in Stale beside it.
    await userEvent.pointer({ keys: '[MouseLeft>]', target: row('old bill').querySelector('.text')! })
    await user.keyboard('{End}{Enter}pay it{Escape}')
    expect(all()[idOf(all(), 'pay it')]).toMatchObject({ parentId: null, slot: shiftDay(day, -1) })
    expect(drawn()).toEqual(['call mum', 'water the ferns', 'ship it', 'tell the team', '[Stale]', 'old bill', 'pay it', '[Hourly Schedule]', 'buy milk'])
    await goPad(user)
    expect(texts()).toBe('plain')
    await user.click(tab('Work'))
    expect(texts().split('\n').filter(Boolean)).toEqual(['ship it', 'tell the team'])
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
    // The Inbox does not show it: it has a day.
    await goPad(user)
    expect(texts()).toBe('a\nb')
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

  it('Hours\' Today button counts the day\'s own open lines: not the ones with an hour, not the done ones', async () => {
    const user = userEvent.setup()
    await mount('call mum\nbuy milk\nold bill\nplain')
    expect(counts()).toEqual(['4'])
    give()
    // The Inbox counts only the line the day does not hold.
    expect(counts()).toEqual(['1', '1'])
    // call mum, old bill (late) and Work's ship it. Buy milk has an hour.
    await user.click(screen.getByRole('button', { name: 'Hours' }))
    expect(await screen.findByLabelText(/^Today: 3 to schedule, /, {}, { timeout: 8000 })).toBeInTheDocument()
    // The button goes to the Today mode.
    await user.click(screen.getByLabelText(/^Today: /))
    await screen.findByRole('heading', { name: 'Today' })
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Hours' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(within(row('call mum')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{Meta>}{Enter}{/Meta}{Escape}')
    await user.click(within(row('ship it')).getByRole('button', { name: 'Select line' }))
    await user.keyboard('{Meta>}{Enter}{/Meta}{Escape}')
    await goPad(user)
    expect(counts()).toEqual(['1', ''])
    await user.click(screen.getByRole('button', { name: 'Hours' }))
    expect(await screen.findByLabelText(/^Today: 1 to schedule, /)).toBeInTheDocument()
  })

  it('a line given to today leaves the Inbox for Today once it is let go of, and the Inbox counts one less', async () => {
    const user = userEvent.setup()
    await mount('call mum\nbuy milk\nplain')
    const { day } = dayNow()
    expect(counts()).toEqual(['3'])
    await user.click(within(row('call mum')).getByRole('button', { name: 'Select line' }))
    expect(usePad.getState().selection).toEqual([idOf(all(), 'call mum')])
    act(() => void cmdSetSlot(day))
    // Still a row of the Inbox in the table, with the day. While it is selected it stays
    // where it is, with the day on its chip; let go of, the Inbox no longer shows it.
    expect(all()[idOf(all(), 'call mum')]).toMatchObject({ parentId: null, slot: day, deletedAt: null })
    expect(drawn()).toEqual(['call mum', 'buy milk', 'plain'])
    expect(chip('call mum')).toHaveTextContent('Today')
    act(() => usePad.setState({ selection: [], anchorId: null, focusId: null }))
    expect(texts()).toBe('buy milk\nplain')
    expect(drawn()).toEqual(['buy milk', 'plain'])
    expect(row('call mum')).toBeNull()
    expect(usePad.getState()).toMatchObject({ selection: [], anchorId: null, focusId: null })
    expect(counts()).toEqual(['2'])
    await goToday(user)
    expect(drawn()).toEqual(['call mum'])
    expect(chip('call mum')).toHaveTextContent('Today')
    // Taken out of the day there, it is the Inbox's to show again.
    await user.click(within(row('call mum')).getByRole('button', { name: 'Select line' }))
    act(() => void cmdSetSlot(null))
    expect(drawn()).toEqual([])
    await goPad(user)
    expect(texts()).toBe('call mum\nbuy milk\nplain')
    expect(counts()).toEqual(['3'])
  })

  it('a line given to a later day leaves the Inbox too, and is in Today under "Future Dates", after the "Hourly Schedule" ones', async () => {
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
    expect(drawn()).toEqual(['plain'])
    expect(counts()).toEqual(['1', '1'])
    await goToday(user)
    // The earliest first, under their own heading, last.
    expect(drawn()).toEqual(['call mum', 'ship it', '[Stale]', 'old bill', '[Hourly Schedule]', 'buy milk', '[Future Dates]', 'dentist', 'next week'])
    expect(chip('dentist')).not.toHaveClass('is-late')
  })

  it('a line that waits for a later day leaves the Inbox; Later is a tab after it that lists the line under its day', async () => {
    await mount('a\nb\nc')
    const { day } = dayNow()
    act(() => void cmdBoomerang(shiftDay(day, 2), [idOf(all(), 'b')]))
    expect(drawn()).toEqual(['a', 'c'])
    expect(screen.getAllByRole('tab').map((t) => t.querySelector('.name')!.textContent)).toEqual(['Inbox', 'Later'])
    // A line that waits is not the day's: Today stays empty and the Inbox counts its own two.
    expect(counts()).toEqual(['2'])
    await userEvent.click(tab('Later'))
    expect(document.querySelector('[role="tree"] .due-head h2')!.textContent!.trim()).toBe('Later')
    expect(screen.getAllByRole('treeitem')).toHaveLength(1)
    expect(document.body).not.toHaveTextContent(/boomerang/i)
  })
})
