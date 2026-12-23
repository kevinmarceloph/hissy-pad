import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useToast } from '../app/toast'
import userEvent from '@testing-library/user-event'
import { idOf, shape } from '@hissypad/core'
import { App } from '../app/App'
import { focusShown, resetStore, select, tableShape, usePad } from '@hissypad/state'

const st = () => usePad.getState()
const id = (text: string) => idOf(st().all, text)
const texts = () => shape(st().rows)
const focus = () => screen.queryByRole('dialog', { name: 'Focus' })
// The toolbar's or a card's Focus, not the nav's (the Focus view: Doing.test.tsx).
const focusButton = () => {
  const found = screen.getAllByRole('button', { name: 'Focus' }).find((b) => !b.closest('.modes, .top.side'))
  if (!found) throw new Error('no Focus button')
  return found
}

async function mount(outline: string, at = '/pad/inbox') {
  resetStore(outline)
  history.replaceState(null, '', at)
  render(<App />)
  if (at.startsWith('/sort')) await screen.findByRole('heading', { name: /Sort/ })
  else await screen.findByRole('tree')
}

describe('focus', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    localStorage.clear()
  })
  afterEach(() => {
    history.replaceState(null, '', '/')
  })

  it('the toolbar\'s Focus shows the selected line and what is under it alone, and says so in the address', async () => {
    const user = userEvent.setup()
    await mount('A\n  A1\n    A1a\nB')
    act(() => select([id('A1')], id('A1')))
    await user.click(focusButton())
    const dialog = focus()!
    expect(dialog).toBeInTheDocument()
    expect(texts()).toBe('A1\n  A1a')
    expect(within(dialog).getAllByRole('treeitem')).toHaveLength(2)
    // Nothing of the pad behind it answers the keys: one set of rows is on the page.
    expect(screen.getAllByRole('tree')).toHaveLength(1)
    expect(location.pathname).toBe(`/focus/${id('A1')}`)
    expect(document.title).toBe('Focus · HissyPad')
    // What it is under, outermost first; a line of it widens the focus.
    const trail = within(dialog).getByRole('navigation', { name: 'Where these lines are' })
    expect(trail).toHaveTextContent('Inbox›A')
    await user.click(within(trail).getByRole('button', { name: 'A' }))
    expect(texts()).toBe('A\n  A1\n    A1a')
    expect(location.pathname).toBe(`/focus/${id('A')}`)
  })

  it('typing there writes the lines where they live, and the button at the top right leaves', async () => {
    const user = userEvent.setup()
    await mount('A\n  A1\nB')
    act(() => select([id('A')], id('A')))
    await user.click(focusButton())
    await user.click(within(focus()!).getByRole('button', { name: 'Add a sub item at the end' }))
    await user.keyboard('A2')
    expect(tableShape()).toBe('A\n  A1\n  A2\nB')
    // The toolbar is the dialog's own, and its Focus button now leaves.
    expect(within(focus()!).getByRole('toolbar', { name: 'Current line' })).toBeInTheDocument()
    expect(within(focus()!).getAllByRole('button', { name: 'Leave focus' })).toHaveLength(2)
    await user.click(within(focus()!).getAllByRole('button', { name: 'Leave focus' })[0]!)
    expect(focus()).toBeNull()
    expect(focusShown()).toBe(false)
    expect(texts()).toBe('A\n  A1\n  A2\nB')
    expect(location.pathname).toBe('/pad/inbox')
    await screen.findByRole('tree')
  })

  it('a link to a focus opens it, and a line that is not here says so', async () => {
    await mount('A\n  A1\nB')
    const go = (path: string) => act(() => {
      history.pushState(null, '', path)
      fireEvent(window, new PopStateEvent('popstate'))
    })
    go(`/focus/${id('B')},${id('A1')}`)
    await screen.findByRole('dialog', { name: 'Focus' })
    expect(texts()).toBe('A1\nB')
    // Back, as the browser says it: the pad again.
    go('/pad/inbox')
    expect(focus()).toBeNull()
    expect(texts()).toBe('A\n  A1\nB')
    go('/focus/nope')
    expect(focus()).toBeNull()
    expect(useToast.getState().text).toBe('That line is not on this device.')
  })

  it('Sort\'s card has the button, and leaving the focus is back on the card', async () => {
    const user = userEvent.setup()
    await mount('A\n  A1\nB', '/sort/inbox')
    await user.click(await waitFor(focusButton))
    expect(focus()).toBeInTheDocument()
    expect(texts()).toBe('A\n  A1')
    await user.click(screen.getByRole('button', { name: 'Leave focus' }))
    expect(focus()).toBeNull()
    expect(screen.getByRole('heading', { name: /Sort/ })).toBeInTheDocument()
    expect(st().zoomId).toBe(id('A'))
    expect(texts()).toBe('A1')
  })

  it('the new item\'s card has the button: the item is kept and focused', async () => {
    const user = userEvent.setup()
    await mount('A')
    await user.click(screen.getByRole('button', { name: 'New item' }))
    await user.keyboard('Essay')
    await user.click(focusButton())
    expect(screen.queryByRole('dialog', { name: 'New item' })).toBeNull()
    expect(focus()).toBeInTheDocument()
    expect(texts()).toBe('Essay')
    expect(tableShape()).toBe('Essay\nA')
  })

  it('each focused line is drawn as a card, with what is under it, and a pad behind has none', async () => {
    const user = userEvent.setup()
    await mount('A\n  A1\n  A2\nB\nC')
    expect(document.querySelector('.row.in-card')).toBeNull()
    act(() => select([id('A'), id('B')], id('A')))
    await user.click(focusButton())
    const places = [...focus()!.querySelectorAll('.row')].map((r) => [...r.classList].find((c) => /^card-/.test(c)))
    expect(places).toEqual(['card-first', 'card-mid', 'card-last', 'card-only'])
    // The round buttons over an hour's card are not drawn here: the toolbar has them.
    expect(focus()!.querySelector('.card-tools')).toBeNull()
  })
})
