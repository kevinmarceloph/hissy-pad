// The Archive as a tab of the pads (2026-12-01): the button beside the list of pads shows
// every archived line in place of the pad, drawn by the pad's own editor.
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { idOf, scopePad, shape } from '@hissypad/core'
import { cmdDeleteSelection, resetStore, select, usePad } from '@hissypad/state'
import { App } from '../app/App'
import { openName, openPad, toList } from '../../test/pads'

const all = () => usePad.getState().all
const id = (t: string) => Object.values(all()).find((r) => r.text === t)!.id
const inbox = () => shape(scopePad(all(), null))
const rowOf = (t: string) => screen.getAllByRole('treeitem').find((el) => el.querySelector('.text')?.textContent?.startsWith(t))!
const drawn = () => screen.getAllByRole('treeitem').map((el) => el.querySelector('.text')!.textContent)

async function mount() {
  location.hash = '#pad'
  resetStore('keep\nTrip\n  Flights\n  Hotel\nmilk')
  render(<App />)
  await screen.findByRole('tree')
  const trip = idOf(usePad.getState().rows, 'Trip')
  select([trip], trip)
  cmdDeleteSelection()
  select([], null)
}

// The Archive is the list of pads' entry after the pads.
async function openArchive(user: ReturnType<typeof userEvent.setup>) {
  await toList(user)
  await user.click(within(screen.getByRole('navigation', { name: 'Pads' })).getByRole('button', { name: 'Archive' }))
}

describe('the Archive', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
  })

  it('shows the archived lines in place of the pad, with the pad each was in; the list of pads goes back', async () => {
    const user = userEvent.setup()
    await mount()
    await openArchive(user)
    expect(openName()).toBe('Archive')
    // The line on top says its pad after its words.
    expect(drawn()).toEqual(['TripInbox', 'Flights', 'Hotel'])
    // Nothing is dealt, nothing is archived from here, and nothing is added.
    expect(screen.queryByRole('button', { name: 'Sort' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Archive \d+ completed$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add a line at the end' })).toBeNull()
    await openPad(user, 'Inbox')
    expect(usePad.getState().archive).toBe(false)
    expect(openName()).toBe('Inbox')
  })

  it('a line is edited where it is; the toolbar has no moves and no Archive, and Delete under More', async () => {
    const user = userEvent.setup()
    await mount()
    await openArchive(user)
    await user.click(within(rowOf('Hotel')).getByRole('button', { name: /Select line/ }))
    const bar = screen.getByRole('toolbar', { name: 'Selected lines' })
    expect(within(bar).getByRole('button', { name: 'Move up' })).toBeDisabled()
    expect(within(bar).getByRole('button', { name: 'Indent' })).toBeDisabled()
    expect(within(bar).queryByRole('button', { name: 'Archive' })).toBeNull()
    await user.keyboard('{Enter}')
    await user.keyboard(' Lisboa')
    expect(all()[id('Hotel Lisboa')]!.deletedAt).not.toBeNull()
    expect(inbox()).toBe('keep\nmilk')
    await user.keyboard('{Escape} ')
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(all()[id('Hotel Lisboa')]).toMatchObject({ trashed: true })
    expect(drawn()).toEqual(['TripInbox', 'Flights'])
  })

  it('Move to takes a line out of the Archive, and Search finds archived lines from a pad or from there', async () => {
    const user = userEvent.setup()
    await mount()
    await openArchive(user)
    expect(screen.queryByRole('button', { name: 'Search the Archive' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await user.type(screen.getByRole('combobox', { name: 'Search every pad', hidden: true }), 'Hotel')
    expect(screen.getAllByRole('option', { hidden: true }).map((o) => o.querySelector('.txt')!.textContent)).toEqual(['Hotel'])
    await user.keyboard('{Enter}')
    expect(usePad.getState().selection).toEqual([id('Hotel')])
    await user.click(screen.getByRole('button', { name: 'Move to…' }))
    await user.click(screen.getByRole('menuitem', { name: 'Inbox' }))
    expect(inbox()).toBe('Hotel\nkeep\nmilk')
    expect(drawn()).toEqual(['TripInbox', 'Flights'])
  })
})
