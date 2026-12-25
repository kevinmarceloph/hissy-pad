import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { cmdCapture, loadPad, resetStore } from '@hissypad/state'
import { App } from './App'
import { useToast } from './toast'

// ?card=<id>: where the capture page goes with the line it saved (the Chrome extension's
// frame, the bookmarklet's window). Until the card is up the page shows nothing of the app:
// the mode it starts on was seen for a moment before the card (Kevin, 2026-12-25).
// (Not async: what is asserted right after it is the first paint.)
function open(search: string) {
  useToast.setState({ text: null, at: 0 })
  history.replaceState(null, '', '/' + search)
  render(<App />)
}

describe('the page asked for a captured line\'s card', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    localStorage.clear()
  })
  afterEach(() => { history.replaceState(null, '', '/') })

  it('draws no mode and no nav before the card, then the card', async () => {
    resetStore('b')
    await loadPad()
    // A line of this device's, with an id as the server makes them.
    const { id } = await cmdCapture({ text: 'a link' }, { url: undefined })
    await new Promise((r) => setTimeout(r, 20))
    open(`?card=${id}`)
    // The first paint: a quiet line, and nothing of Hours or the nav.
    expect(screen.getByText('Adding to your Inbox…')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Mode' })).toBeNull()
    expect(document.querySelector('.is-hours')).toBeNull()
    await waitFor(() => expect(document.querySelector('dialog.create')).not.toBeNull())
    expect(screen.queryByText('Adding to your Inbox…')).toBeNull()
    expect(location.search).toBe('')
  })

  it('goes on to the app when the line never comes', async () => {
    resetStore('a')
    await loadPad()
    await new Promise((r) => setTimeout(r, 20))
    open('?card=0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11')
    expect(screen.getByText('Adding to your Inbox…')).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The captured line is not here yet.'), { timeout: 14000 })
    expect(screen.queryByText('Adding to your Inbox…')).toBeNull()
  }, 16000)
})
