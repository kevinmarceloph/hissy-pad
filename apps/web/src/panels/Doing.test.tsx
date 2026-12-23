// The Focus view (Kevin, 2026-12-23): a mode of its own that lists the lines being done.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { idOf, setState, shape } from '@hissypad/core'
import { App } from '../app/App'
import { applyAll, doingShown, focusShown, resetStore, usePad } from '@hissypad/state'

const st = () => usePad.getState()
const id = (text: string) => idOf(st().all, text)
const mark = (texts: string[], state: 'open' | 'doing' | 'done') =>
  act(() => void applyAll((all, ctx) => setState(all, ctx, texts.map((t) => idOf(all, t)), state), { label: 'test' }))
const nav = () => within(screen.getByRole('group', { name: 'Mode' })).getByRole('button', { name: 'Focus' })
const view = () => screen.getByRole('region', { name: 'Focus' })

async function mount(outline: string, at = '/pad/inbox') {
  resetStore(outline)
  history.replaceState(null, '', at)
  render(<App />)
  await waitFor(() => expect(st().load).toBe('ready'))
}

describe('the Focus view', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    localStorage.clear()
  })
  afterEach(() => {
    history.replaceState(null, '', '/')
  })

  it('is a mode of the nav at /focus, listing the lines being done as cards', async () => {
    const user = userEvent.setup()
    await mount('A\n  A1\nB\nC')
    await screen.findByRole('tree')
    mark(['A', 'C'], 'doing')
    await user.click(nav())
    expect(nav()).toHaveAttribute('aria-pressed', 'true')
    expect(location.pathname).toBe('/focus')
    expect(document.title).toBe('Focus · HissyPad')
    expect(doingShown()).toBe(true)
    expect(shape(st().rows)).toBe('A\n  A1\nC')
    expect(within(view()).getByText('2 doing')).toBeInTheDocument()
    expect(view().querySelectorAll('.row.in-card').length).toBeGreaterThan(0)
    // No dialog: the nav stays, and the pad behind is not drawn.
    expect(screen.queryByRole('dialog', { name: 'Focus' })).toBeNull()
    expect(screen.getAllByRole('tree')).toHaveLength(1)
  })

  it('lets go of a line taken out of doing, either way, and says when none is left', async () => {
    await mount('A\nB\nC', '/focus')
    mark(['A', 'B'], 'doing')
    await waitFor(() => expect(shape(st().rows)).toBe('A\nB'))
    mark(['A'], 'done')
    expect(shape(st().rows)).toBe('B')
    mark(['B'], 'open')
    expect(focusShown()).toBe(false)
    expect(within(view()).getByText(/Nothing is being done/)).toBeInTheDocument()
    expect(screen.queryByRole('tree')).toBeNull()
    mark(['C'], 'doing')
    expect(shape(st().rows)).toBe('C')
    expect(within(view()).getByRole('tree')).toBeInTheDocument()
  })

  it('gives the pad back when another mode is gone to', async () => {
    const user = userEvent.setup()
    await mount('A\nB', '/focus')
    mark(['A'], 'doing')
    await waitFor(() => expect(focusShown()).toBe(true))
    await user.click(within(screen.getByRole('group', { name: 'Mode' })).getByRole('button', { name: 'Pads' }))
    await waitFor(() => expect(st().doing).toBe(false))
    expect(focusShown()).toBe(false)
    expect(shape(st().rows)).toBe('A\nB')
  })

  it('the toolbar narrows it to a line as a dialog, and leaving that is the view again', async () => {
    const user = userEvent.setup()
    await mount('A\n  A1\nB', '/focus')
    mark(['A', 'B'], 'doing')
    await waitFor(() => expect(focusShown()).toBe(true))
    act(() => usePad.setState({ selection: [id('B')], anchorId: id('B'), focusId: id('B') }))
    await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Focus' }))
    const dialog = await screen.findByRole('dialog', { name: 'Focus' })
    expect(shape(st().rows)).toBe('B')
    expect(location.pathname).toBe(`/focus/${id('B')}`)
    await user.click(within(dialog).getByRole('button', { name: 'Leave focus' }))
    await waitFor(() => expect(doingShown()).toBe(true))
    expect(shape(st().rows)).toBe('A\n  A1\nB')
    expect(location.pathname).toBe('/focus')
  })
})
