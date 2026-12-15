import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { idOf, remove, shape } from '@hissypad/core'
import { applyAll, archiveShown, cmdNewPad, loadPad, openPad, resetStore, usePad } from '@hissypad/state'
import { App } from './App'
import { useToast } from './toast'

// The address says where the app is (core/spot.ts): a link opens that screen, and the app
// writes each place it goes to. Without the sidebar here (jsdom has no wide window).
const texts = () => shape(usePad.getState().rows)

// The device's rows, before the page is opened: what a test sets up is there when it loads.
async function device(outline: string) {
  resetStore(outline)
  await loadPad()
}
// The page opened at an address. (A moment first: the rows are written as they change.)
async function open(hash: string) {
  await new Promise((r) => setTimeout(r, 20))
  useToast.setState({ text: null, at: 0 })
  history.replaceState(null, '', '/' + hash)
  render(<App />)
}
// A step of the address made from outside: Back, a hand's edit, the Mac app's menu.
const goTo = (hash: string) => act(() => {
  history.replaceState(null, '', '/' + hash)
  fireEvent(window, new HashChangeEvent('hashchange'))
})

describe('the address', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    localStorage.clear()
  })
  afterEach(() => {
    history.replaceState(null, '', '/')
    document.title = 'HissyPad'
  })

  it('a link to a pad opens that pad, whichever the device had open, and names it in the title', async () => {
    await device('a\nb')
    const work = cmdNewPad('Work')!
    openPad(null)
    await open(`#pad/${work}`)
    await screen.findByRole('tree')
    await waitFor(() => expect(usePad.getState().padId).toBe(work))
    expect(location.pathname).toBe(`/pad/${work}`)
    expect(document.title).toBe('Work · HissyPad')
    await goTo('#pad/inbox')
    expect(usePad.getState().padId).toBeNull()
    expect(texts()).toBe('a\nb')
    expect(document.title).toBe('Inbox · HissyPad')
  })

  it('a link to a pad that is gone says so and shows the list of pads', async () => {
    await device('a')
    await open('#pad/0b0c9a52-3f1e-4c62-9c57-0d2f4a1f6a11')
    expect(await screen.findByRole('navigation', { name: 'Pads' })).toBeTruthy()
    expect(screen.getByRole('status')).toHaveTextContent('That pad is not on this device.')
    expect(location.pathname).toBe('/pads')
  })

  it('a link to a line opens its pad with the line selected, and the address is the pad\'s', async () => {
    await device('a\nb')
    const work = cmdNewPad('Work')!
    openPad(null)
    const b = idOf(usePad.getState().rows, 'b')
    openPad(work)
    await open(`#line/${b}`)
    await screen.findByRole('tree')
    await waitFor(() => expect(usePad.getState().selection).toEqual([b]))
    expect(usePad.getState().padId).toBeNull()
    expect(location.pathname).toBe('/pad/inbox')
  })

  it('a link to an archived line opens the Archive at it; one to a line that is gone says so', async () => {
    await device('a\nb')
    const b = idOf(usePad.getState().rows, 'b')
    applyAll((rows, ctx) => remove(rows, ctx, [b]))
    await open(`#line/${b}`)
    await waitFor(() => expect(archiveShown()).toBe(true))
    expect(usePad.getState().selection).toEqual([b])
    expect(location.pathname).toBe('/archive')
    await goTo('#line/nothing-here')
    expect(screen.getByRole('status')).toHaveTextContent('That line is not on this device.')
  })

  it('the Archive opened from the list is in the address, and going back to the pad leaves it', async () => {
    const user = userEvent.setup()
    await device('a')
    await open('#pads')
    await user.click(await screen.findByRole('button', { name: /^Archive/ }))
    expect(archiveShown()).toBe(true)
    expect(location.pathname).toBe('/archive')
    await goTo('#pad/inbox')
    expect(archiveShown()).toBe(false)
    expect(texts()).toBe('a')
  })

  it('an hour of a day is in the address of Hours, and the address opens it', async () => {
    await device('a')
    await open('#hours/2026-03-04T15')
    expect(await screen.findByText(/Mar(ch)? 4/, {}, { timeout: 8000 })).toBeTruthy()
    expect(location.pathname).toBe('/hours/2026-03-04T15')
    expect(document.title).toBe('Hours · HissyPad')
    // The Mac app's Hours menu, and the nav: the hour it is now.
    await goTo('#hours')
    await waitFor(() => expect(screen.queryByText(/Mar(ch)? 4/)).toBeNull())
    expect(location.pathname).toBe('/hours')
  })

  it('each place is a step of the browser\'s history; an address that is no place is left alone', async () => {
    const user = userEvent.setup()
    await device('a')
    await open('#pad')
    await screen.findByRole('tree')
    // The pad the device had open, said in full, in the same step.
    expect(location.pathname).toBe('/pad/inbox')
    const steps = history.length
    await new Promise((r) => setTimeout(r, 350))
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    expect(location.pathname).toBe('/settings')
    expect(history.length).toBe(steps + 1)
    await goTo('#access_token=abc')
    expect(location.hash).toBe('#access_token=abc')
    expect(screen.getByRole('region', { name: 'Settings' })).toBeTruthy()
  })

  it('a place is the path in a browser: a path opens it, and a link of before, after the #, is rewritten as one', async () => {
    await device('a\nb')
    const work = cmdNewPad('Work')!
    openPad(null)
    await open(`pad/${work}`)
    await screen.findByRole('tree')
    await waitFor(() => expect(usePad.getState().padId).toBe(work))
    expect(location.pathname).toBe(`/pad/${work}`)
    expect(location.hash).toBe('')
    await goTo('#pad/inbox')
    expect(usePad.getState().padId).toBeNull()
    expect(location.pathname).toBe('/pad/inbox')
    expect(location.hash).toBe('')
    // Back and Forward: the browser says popstate with the address already moved.
    await act(() => {
      history.replaceState(null, '', '/settings')
      fireEvent(window, new PopStateEvent('popstate'))
    })
    expect(screen.getByRole('region', { name: 'Settings' })).toBeTruthy()
    // What comes after a ? is kept: a sign-in's ?code= is Supabase's to read.
    await act(() => {
      history.replaceState(null, '', '/#today?x')
      history.replaceState(null, '', '/?debug=1#deleted')
      fireEvent(window, new HashChangeEvent('hashchange'))
    })
    expect(location.pathname + location.search + location.hash).toBe('/deleted?debug=1')
  })

  it('in the Mac app the place stays after the #, where its shell and menus have it', async () => {
    ;(window as Window & { hissypadMac?: unknown }).hissypadMac = { version: 'test', notifications: false }
    try {
      await device('a')
      await open('#pad')
      await screen.findByRole('tree')
      expect(location.pathname).toBe('/')
      expect(location.hash).toBe('#pad/inbox')
    } finally {
      delete (window as Window & { hissypadMac?: unknown }).hissypadMac
    }
  })

  it('Sort says which pad it deals, and its link opens that pad\'s Sort', async () => {
    await device('a\nb')
    const work = cmdNewPad('Work')!
    openPad(null)
    await open(`#sort/${work}`)
    expect(await screen.findByRole('heading', { name: 'Sort Work' })).toBeTruthy()
    expect(location.pathname).toBe(`/sort/${work}`)
  })
})
