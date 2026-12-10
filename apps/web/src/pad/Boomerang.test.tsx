import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { idOf, shape } from '@hissypad/core'
import { App } from '../app/App'
import { dayDate, shiftDay } from '@hissypad/core/hours'
import { cmdBoomerang, cmdNewPad, dayNow, importOutline, resetStore, stopBoomerangTimer, tableShape, usePad } from '@hissypad/state'

async function mount(outline: string) {
  resetStore(outline)
  history.replaceState(null, '', '#pads')
  const utils = render(<App />)
  await screen.findByRole('tree')
  return utils
}

// With no reminder yet the picker has no one-tap days: tomorrow is picked on its calendar.
async function untilTomorrow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: dayDate(shiftDay(dayNow().day, 1)) }, { timeout: 8000 }))
  await user.click(screen.getByRole('button', { name: 'Until Tomorrow' }))
}

// A row by its words (its flags come after them).
const rowByText = (t: string) => screen.getAllByRole('treeitem').find((el) => (el.textContent ?? '').replace(/\u200b/g, '').trim().startsWith(t))!
const tab = (name: string) => screen.getAllByRole('tab').find((el) => el.querySelector('.name')?.textContent === name)!
// Later is the Today screen's other tab (2026-12-10; a tab of the row of pads before).
async function goLater(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Today' }))
  await user.click(await screen.findByRole('tab', { name: /^Later/ }, { timeout: 8000 }))
}
const goPads = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Pads' }))
const drawn = () => screen.queryAllByRole('treeitem').map((el) => el.querySelector('.text')?.firstChild?.textContent ?? '')

describe('Later', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    stopBoomerangTimer()
  })

  // The picker is in the chunk the app loads on first use, so the first wait is a long one.
  it('the floating button gives a line a day: it goes to the bottom section of the Inbox and to Later, and Now brings it back underlined, with a flag', { timeout: 20000 }, async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(within(rowByText('A')).getByRole('button', { name: /Select line/ }))
    await user.click(screen.getByRole('button', { name: /^Later/ }))
    await untilTomorrow(user)
    expect(tableShape()).toMatch(/^B\n>\d{4}-\d\d-\d\d A$/)
    expect(screen.getByRole('status').textContent).toMatch(/1 line is in Later until tomorrow/)
    // The line is still the Inbox's row, where it was; the Inbox draws it in its bottom section until its day.
    expect(usePad.getState().all[idOf(usePad.getState().all, 'A')]!.parentId).toBeNull()
    expect(shape(usePad.getState().rows)).toMatch(/^B\n>\S+ A$/)
    expect(screen.getByRole('button', { name: 'Later, 1 line' })).toBeInTheDocument()

    // Later lists it under its day, with the pad it is in.
    await goLater(user)
    // (A day ahead is folded until its heading is pressed; the heading says how many lines it has.)
    await user.click(await screen.findByRole('button', { name: 'Tomorrow, 1 line' }))
    expect(screen.getByRole('button', { name: 'Sort Tomorrow' })).toBeInTheDocument()
    expect(rowByText('A').querySelector('.slot.source')!.textContent).toBe('Inbox')
    expect(rowByText('A').querySelector('.slot.later')).toBeNull()
    await user.click(within(rowByText('A')).getByRole('button', { name: /Select line/ }))
    await user.click(screen.getByRole('button', { name: /^Later/ }))
    await user.click(await screen.findByRole('button', { name: 'Now' }))
    expect(screen.getByRole('status').textContent).toMatch(/1 line is in Later, under Now\./)
    expect(screen.getByRole('button', { name: 'Now, 1 line' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('button', { name: 'Tomorrow, 1 line' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Later, 1 now' })).toHaveAttribute('aria-selected', 'true')

    // Back in the Inbox, where it was: underlined, with the flag that says Now.
    await goPads(user)
    expect(tab('Inbox')).toHaveAttribute('aria-selected', 'true')
    expect(drawn()).toEqual(['A', 'B'])
    expect(rowByText('A').querySelector('.text .fresh')!.textContent).toBe('A')
    expect(rowByText('A').querySelector('.slot.later.is-back')!.textContent).toBe('Now')
    // No reminder: an ordinary line again.
    await user.click(within(rowByText('A')).getByRole('button', { name: /Select line/ }))
    await user.click(screen.getByRole('button', { name: /^Later/ }))
    await user.click(await screen.findByRole('button', { name: 'No reminder' }))
    expect(tableShape()).toBe('A\nB')
    expect(rowByText('A').querySelector('.fresh, .slot.later')).toBeNull()
  })

  it('a line of a pad stays on screen in its pad, with a flag that says the day', { timeout: 15000 }, async () => {
    await mount('A\nB')
    const work = cmdNewPad('Work')
    act(() => void importOutline('w1\nw2', 'top'))
    const id = idOf(usePad.getState().all, 'w1')
    act(() => void cmdBoomerang(shiftDay(dayNow().day, 1), [id]))
    expect(usePad.getState().all[id]!.parentId).toBe(work)
    expect(rowByText('w1').querySelector('.slot.later')!.textContent).toBe('Tomorrow')
    expect(rowByText('w1').querySelector('.fresh')).toBeNull()
  })

  it('a line that just arrived has its words underlined, which clicking in takes off', async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    const id = idOf(usePad.getState().all, 'B')
    act(() => usePad.setState((st) => ({ all: { ...st.all, [id]: { ...st.all[id]!, fresh: true } }, rows: { ...st.rows, [id]: { ...st.rows[id]!, fresh: true } } })))
    const words = rowByText('B').querySelector('.text .fresh')!
    expect(words.textContent).toBe('B')
    await user.click(words)
    expect(usePad.getState().all[id]!.fresh).toBe(false)
    expect(rowByText('B').querySelector('.fresh')).toBeNull()
  })
})
