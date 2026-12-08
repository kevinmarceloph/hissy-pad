import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { shape } from '@hissypad/core'
import { App } from '../app/App'
import { dayDate, shiftDay } from '@hissypad/core/hours'
import { dayNow, deliverBoomerangs, resetStore, stopBoomerangTimer, tableShape, usePad } from '@hissypad/state'

async function mount(outline: string) {
  resetStore(outline)
  history.replaceState(null, '', '#pads')
  const utils = render(<App />)
  await screen.findByRole('tree')
  return utils
}

// With nothing out yet the picker has no one-tap days: tomorrow is picked on its calendar.
async function untilTomorrow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: dayDate(shiftDay(dayNow().day, 1)) }, { timeout: 8000 }))
  await user.click(screen.getByRole('button', { name: 'Out until Tomorrow' }))
}

const rowByText = (t: string) => screen.getAllByRole('treeitem').find((el) => (el.textContent ?? '').replace(/​/g, '').trim() === t)!

describe('Boomerang', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    stopBoomerangTimer()
  })

  // The picker is in the chunk the app loads on first use, so the first wait is a long one.
  it('the floating button sends a line out until tomorrow; the Inbox lists it under its day and brings it back', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(within(rowByText('A')).getByRole('button', { name: /Select line/ }))
    await user.click(screen.getByRole('button', { name: /^Later/ }))
    await untilTomorrow(user)
    expect(tableShape()).toMatch(/^B\n>\d{4}-\d\d-\d\d A$/)
    expect(screen.getByRole('status').textContent).toMatch(/1 line is out until tomorrow/)

    // The Inbox has it as a row under its own lines, under its day's heading.
    expect(shape(usePad.getState().rows)).toMatch(/^B\n>\d{4}-\d\d-\d\d A$/)
    expect(await screen.findByRole('heading', { name: 'Tomorrow' })).toBeInTheDocument()
    // It is still a row of the pad shown, but it has been let go of.
    expect(rowByText('A')).toHaveAttribute('aria-selected', 'false')
    await user.click(within(rowByText('A')).getByRole('button', { name: /Select line/ }))
    await user.click(screen.getByRole('button', { name: /^Later/ }))
    await user.click(await screen.findByRole('button', { name: 'Back now' }))
    // Back at the top of the Inbox.
    expect(screen.getByRole('status').textContent).toMatch(/Back in the Inbox\./)
    expect(tableShape()).toBe('A\nB')
    expect(shape(usePad.getState().rows)).toBe('A\nB')
    expect(screen.queryByRole('heading', { name: 'Tomorrow' })).toBeNull()
  })

  it('a line that came back has its words underlined, which clicking in takes off', async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(within(rowByText('B')).getByRole('button', { name: /Select line/ }))
    await user.click(screen.getByRole('button', { name: /^Later/ }))
    await untilTomorrow(user)
    await act(async () => void (await deliverBoomerangs(new Date(Date.now() + 3 * 86400_000))))
    expect(tableShape()).toBe('*B\nA')
    // No dot beside the bullet: the words carry the mark (Kevin, 2026-12-08).
    expect(within(rowByText('B')).queryByRole('button', { name: /Came back/ })).toBeNull()
    const words = rowByText('B').querySelector('.text .fresh')!
    expect(words.textContent).toBe('B')
    await user.click(words)
    expect(tableShape()).toBe('B\nA')
    expect(rowByText('B').querySelector('.fresh')).toBeNull()
  })
})
