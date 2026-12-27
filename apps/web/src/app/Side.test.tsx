import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { boomerang, idOf, setDone, setSlot, shape, slotKey } from '@hissypad/core'
import { dayKey } from '@hissypad/core/hours'
import { applyAll, cmdNewPad, dayNow, laterShown, openPad, resetStore, todayShown, usePad } from '@hissypad/state'
import { App } from './App'
import { useToast } from './toast'
import { DESK_MIN, SIDE, resetDeskSide, useDeskSide } from './deskSide'
import { bindMacLinks } from '../platform/mac'
import { authRedirect } from '../platform/os'

type Shell = Window & { hissypadMac?: { version: string; notifications: boolean }; hissypadOpen?: (params: Record<string, string>) => void }

async function mount(outline?: string, hash = '#pads') {
  resetStore(outline)
  useToast.setState({ text: null, at: 0 })
  location.hash = hash
  render(<App />)
  await screen.findByRole('tree')
}

const texts = () => shape(usePad.getState().rows)
const pads = () => within(screen.getByRole('navigation', { name: 'Pads' }))

describe('the Mac app: a sidebar in place of the top bar', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    localStorage.clear()
    ;(window as Shell).hissypadMac = { version: 'test', notifications: false }
    resetDeskSide()
  })
  afterEach(() => {
    delete (window as Shell).hissypadMac
    location.hash = ''
  })

  it('lists the modes and every pad down the side, and marks the one on screen', async () => {
    await mount('a\nb')
    expect(screen.queryByRole('group', { name: 'Mode' })).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(pads().getByRole('button', { name: /Inbox/ }).getAttribute('aria-current')).toBe('page')
    // Today is not a pad of the list (2026-12-04): it is a mode of its own.
    expect(pads().queryByRole('button', { name: /Today/ })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hours' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sort' })).toBeTruthy()
  })

  it('folds the Pads list under its heading, and keeps the fold on the device', async () => {
    await mount('a\nb')
    expect(screen.getByRole('navigation', { name: 'Pads' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Pads', expanded: true }))
    expect(screen.queryByRole('navigation', { name: 'Pads' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Pads', expanded: false })).toBeTruthy()
    expect(useDeskSide.getState().folded).toEqual(['pads'])
    expect(screen.queryByRole('button', { name: 'Categories' })).toBeNull()
    expect(JSON.parse(localStorage.getItem('hissypad.side')!).folded).toEqual(['pads'])
    resetDeskSide()
    expect(useDeskSide.getState().folded).toEqual(['pads'])
    await userEvent.click(screen.getByRole('button', { name: 'Pads', expanded: false }))
    expect(screen.getByRole('navigation', { name: 'Pads' })).toBeTruthy()
  })

  it('opens Today from the side, and a pad from the side takes its place', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(await screen.findByRole('heading', { name: 'Today' }, { timeout: 8000 })).toBeTruthy()
    // Nothing is given to the day yet. (The day's lines open a beat after its heading is drawn.)
    await waitFor(() => expect(texts()).toBe(''))
    await user.click(pads().getByRole('button', { name: /Inbox/ }))
    expect(pads().getByRole('button', { name: /Inbox/ }).getAttribute('aria-current')).toBe('page')
    expect(texts()).toBe('a\nb')
  })

  it('has Future and Remind as items of their own under Today, each a screen with no tabs', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    const later = () => screen.getByRole('button', { name: 'Remind' })
    const future = () => screen.getByRole('button', { name: 'Future' })
    const today = () => screen.getByRole('button', { name: 'Today' })
    // Its number is its Now: the reminders that came.
    expect(later().querySelector('.n')).toBeNull()
    const { day } = dayNow()
    act(() => { applyAll((rows, ctx) => boomerang(rows, ctx, [idOf(rows, 'a')], day, day)) })
    expect(later().querySelector('.n')!.textContent).toBe('1')
    expect(later().title).toBe('Remind: 1 now')
    await user.click(later())
    expect(await screen.findByRole('heading', { name: 'Remind' }, { timeout: 8000 })).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(later().getAttribute('aria-current')).toBe('page')
    expect(today().getAttribute('aria-current')).toBeNull()
    expect(location.hash).toBe('#remind')
    await waitFor(() => expect(laterShown()).toBe(true))
    expect(texts()).toMatch(/^>\S+ a$/)
    // Future: the lines given to a later day, and no reminder.
    await user.click(future())
    expect(await screen.findByRole('heading', { name: 'Future' })).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect([future().getAttribute('aria-current'), later().getAttribute('aria-current')]).toEqual(['page', null])
    expect(location.hash).toBe('#future')
    await waitFor(() => expect(usePad.getState().laterPart).toBe('future'))
    expect(texts()).toBe('')
    await user.click(today())
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(today().getAttribute('aria-current')).toBe('page')
    expect(later().getAttribute('aria-current')).toBeNull()
    await waitFor(() => expect(todayShown()).toBe(true))
    // From the rail too.
    await user.click(screen.getByRole('button', { name: 'Hide the sidebar' }))
    await user.click(screen.getByRole('button', { name: 'Remind' }))
    expect(await screen.findByRole('heading', { name: 'Remind' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remind' }).getAttribute('aria-current')).toBe('page')
  })

  it('counts beside Today the lines waiting for an hour, and beside Hours the hours planned', async () => {
    await mount('a\nb\nc')
    const today = () => screen.getByRole('button', { name: 'Today' })
    const hours = () => screen.getByRole('button', { name: 'Hours' })
    // Nothing is given to the day: Today has no number, and no hour left has a line.
    expect(today().querySelector('.n')).toBeNull()
    expect(hours().querySelector('.n')!.textContent).toMatch(/^0\/\d+$/)
    const { day } = dayNow()
    const now = new Date()
    act(() => {
      applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'a'), idOf(rows, 'b')], day))
      applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(rows, 'c')], slotKey(dayKey(now), now.getHours())))
    })
    // a and b wait for an hour; c is in the hour it is now.
    expect(today().querySelector('.n')!.textContent).toBe('2')
    expect(today().title).toBe('Today: 2 to schedule')
    expect(hours().querySelector('.n')!.textContent).toMatch(/^1\/\d+$/)
    expect(hours().title).toMatch(/^Hours: 1 of \d+ hours? planned$/)
    // Crossed out, c's hour is still a planned one.
    act(() => applyAll((rows, ctx) => setDone(rows, ctx, [idOf(rows, 'c')], true)))
    expect(hours().querySelector('.n')!.textContent).toMatch(/^1\/\d+$/)
  })

  it('opens a pad from the side, from Sort too, and ends in the Pad mode', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    cmdNewPad('Work')
    openPad(null)
    // Sort is beside the pad's name in the column's title; the sidebar still marks the pad.
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    expect(location.hash).toBe('#sort/inbox')
    expect(screen.getByRole('heading', { name: 'Sort Inbox' })).toBeTruthy()
    expect(pads().getByRole('button', { name: /Inbox/ }).getAttribute('aria-current')).toBe('page')
    await user.click(pads().getByRole('button', { name: /Work/ }))
    await screen.findByRole('tree')
    expect(location.hash).toBe(`#pad/${usePad.getState().padId}`)
    expect(pads().getByRole('button', { name: /^Work/ }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('heading', { name: 'Work' })).toBeTruthy()
    expect(texts()).toBe('')
    // The open pad has its sheet a press away.
    await user.click(screen.getByRole('button', { name: 'Rename, fold in or delete Work' }))
    expect(screen.getByRole('textbox', { name: 'Pad name' })).toHaveProperty('value', 'Work')
  })

  it('makes a pad from the side and shows it', async () => {
    const user = userEvent.setup()
    await mount('a')
    await user.click(screen.getByRole('button', { name: 'Hours' }))
    await user.click(pads().getByRole('button', { name: 'New pad' }))
    await user.type(screen.getByRole('textbox', { name: 'Pad name' }), 'Trip')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await screen.findByRole('tree')
    expect(pads().getByRole('button', { name: /^Trip/ }).getAttribute('aria-current')).toBe('page')
  })

  it('opens the new item card when the File menu asks', async () => {
    await mount('a')
    window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: 'new' }))
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('asks the app to fill or restore the window on a double click at the top of the sidebar, not on a button there', async () => {
    const user = userEvent.setup()
    const asked: unknown[] = []
    ;(window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { hissypad: { postMessage: (m: unknown) => { asked.push(m); return Promise.resolve(null) } } } }
    await mount('a')
    const zooms = () => asked.filter((m) => (m as { type: string }).type === 'titleDoubleClick').length
    await user.dblClick(document.querySelector('.side-top h1')!)
    expect(zooms()).toBe(1)
    await user.dblClick(screen.getByRole('heading', { name: 'Inbox' }))
    expect(zooms()).toBe(2)
    await user.dblClick(screen.getByRole('button', { name: 'Search' }))
    await user.dblClick(screen.getByRole('button', { name: 'Hours' }))
    expect(zooms()).toBe(2)
    delete (window as unknown as { webkit?: unknown }).webkit
  })

  it("has the current task's card over Hours: the hour's first line left to do, marked doing and then crossed out from there", async () => {
    const user = userEvent.setup()
    await mount('a\nb\nc')
    const card = () => within(screen.getByRole('region', { name: 'Current task' }))
    expect(card().getByText('Nothing for this hour')).toBeTruthy()
    const now = new Date()
    const slot = slotKey(dayKey(now), now.getHours())
    const { all } = usePad.getState()
    applyAll((rows, ctx) => setSlot(rows, ctx, [idOf(all, 'b'), idOf(all, 'c')], slot))
    expect(await card().findByText('b')).toBeTruthy()
    expect(card().getByText('+1 more this hour')).toBeTruthy()
    // It comes before Hours in the sidebar.
    const hours = screen.getByRole('button', { name: 'Hours' })
    expect(screen.getByRole('region', { name: 'Current task' }).compareDocumentPosition(hours) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // A first click marks it as being done, and it stays the card's line.
    await user.click(card().getByRole('button', { name: 'Mark as doing: b' }))
    expect(usePad.getState().all[idOf(all, 'b')]).toMatchObject({ doing: true, done: false })
    expect(card().getByText(/· doing$/)).toBeTruthy()
    expect(card().getByText('+1 more this hour')).toBeTruthy()
    // A second crosses it out, and the next one takes its place.
    await user.click(card().getByRole('button', { name: 'Mark as done: b' }))
    expect(usePad.getState().all[idOf(all, 'b')]).toMatchObject({ doing: false, done: true })
    expect(card().getByText('c')).toBeTruthy()
    expect(card().queryByText(/more this hour/)).toBeNull()
    // The rest of the card opens Hours.
    await user.click(card().getByRole('button', { name: /^Now/ }))
    expect(location.hash).toBe('#hours')
  })

  it('folds the sidebar down to a rail of icons and back, and remembers it', async () => {
    const user = userEvent.setup()
    await mount('a')
    const app = () => document.querySelector('main.app') as HTMLElement
    expect(app().style.getPropertyValue('--side')).toBe(`${SIDE.base}px`)
    await user.click(screen.getByRole('button', { name: 'Hide the sidebar' }))
    expect(app().style.getPropertyValue('--side')).toBe(`${SIDE.rail}px`)
    expect(screen.queryByRole('navigation', { name: 'Pads' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Current task' })).toBeNull()
    // The modes and the tools are still a press away.
    expect(screen.getByRole('button', { name: 'Pads' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    expect(location.hash).toBe('#sort/inbox')
    expect(JSON.parse(localStorage.getItem('hissypad.side')!)).toMatchObject({ closed: true })
    fireEvent.keyDown(window, { key: '\\', metaKey: true })
    expect(screen.getByRole('button', { name: 'Hide the sidebar' })).toBeTruthy()
    expect(useDeskSide.getState().closed).toBe(false)
  })

  it('goes to another pad from the rail: the list of pads is the page, and a pad has the way back', async () => {
    const user = userEvent.setup()
    await mount('a')
    act(() => { cmdNewPad('Work') })
    act(() => { openPad(null) })
    await user.click(screen.getByRole('button', { name: 'Hide the sidebar' }))
    // Folding the sidebar leaves the pad up.
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeTruthy()
    expect(screen.getByRole('tree')).toBeTruthy()
    // The pad's first row has All pads, and so has the rail's Pads.
    await user.click(screen.getByRole('button', { name: 'All pads' }))
    expect(screen.getByRole('heading', { name: 'Pads' })).toBeTruthy()
    expect(screen.queryByRole('tree')).toBeNull()
    expect(location.hash).toBe('#pads')
    expect(screen.queryByRole('button', { name: /^Archive \d+ completed/ })).toBeNull()
    await user.click(pads().getByRole('button', { name: /Work/ }))
    expect(await screen.findByRole('heading', { name: 'Work' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Pads' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Pads' }))
    await user.click(pads().getByRole('button', { name: /Inbox/ }))
    expect(await screen.findByRole('heading', { name: 'Inbox' })).toBeTruthy()
    // With the sidebar open again its list is the one list, and the pad stays.
    await user.click(screen.getByRole('button', { name: 'Pads' }))
    await user.click(screen.getByRole('button', { name: 'Show the sidebar' }))
    expect(screen.getByRole('tree')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'All pads' })).toBeNull()
  })

  it('makes the sidebar wider and narrower from its edge, within limits', async () => {
    await mount('a')
    const app = () => document.querySelector('main.app') as HTMLElement
    const grip = screen.getByRole('separator', { name: 'Sidebar width' })
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 240 })
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 330 })
    fireEvent.pointerUp(grip, { pointerId: 1 })
    expect(app().style.getPropertyValue('--side')).toBe('330px')
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 400 })
    expect(app().style.getPropertyValue('--side')).toBe('330px')
    fireEvent.keyDown(grip, { key: 'ArrowRight' })
    expect(grip.getAttribute('aria-valuenow')).toBe(String(330 + SIDE.step))
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 346 })
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 20 })
    fireEvent.pointerUp(grip, { pointerId: 1 })
    expect(app().style.getPropertyValue('--side')).toBe(`${SIDE.min}px`)
    expect(JSON.parse(localStorage.getItem('hissypad.side')!)).toMatchObject({ width: SIDE.min })
    fireEvent.doubleClick(grip)
    expect(app().style.getPropertyValue('--side')).toBe(`${SIDE.base}px`)
  })

  it('signs in through its own link', () => {
    expect(authRedirect()).toBe('hissypad://auth')
    const calls: unknown[] = []
    const said: string[] = []
    const auth = {
      setSession: (s: unknown) => { calls.push(s); return Promise.resolve({ error: null }) },
      exchangeCodeForSession: (c: unknown) => { calls.push(c); return Promise.resolve({ error: null }) },
    }
    bindMacLinks({ auth } as never, (t) => said.push(t))
    const open = (window as Shell).hissypadOpen!
    open({ access_token: 'a', refresh_token: 'r', type: 'magiclink' })
    open({ code: 'c' })
    open({ error_description: 'Link expired' })
    expect(calls).toEqual([{ access_token: 'a', refresh_token: 'r' }, 'c'])
    expect(said).toEqual(['Sign-in did not go through: Link expired'])
  })
})

describe('in a browser', () => {
  it('has the sidebar on a wide window', async () => {
    Element.prototype.scrollIntoView = () => {}
    localStorage.clear()
    resetDeskSide()
    const was = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q === `(min-width: ${DESK_MIN}px)`, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
    try {
      await mount('a')
      expect(screen.queryByRole('group', { name: 'Mode' })).toBeNull()
      expect(screen.getByRole('navigation', { name: 'Pads' })).toBeTruthy()
      expect(document.querySelector('.app')!.classList.contains('is-desk')).toBe(true)
      expect(authRedirect()).toBe(window.location.origin)
    } finally {
      window.matchMedia = was
      location.hash = ''
    }
  })

  it('keeps the top bar on a narrow one and comes back to the page after a sign-in', async () => {
    Element.prototype.scrollIntoView = () => {}
    await mount('a', '#pad')
    expect(screen.getByRole('group', { name: 'Mode' })).toBeTruthy()
    // And no sidebar: the pad has the way back to the list of pads in its first row.
    expect(screen.getByRole('button', { name: 'All pads' })).toBeTruthy()
    expect(authRedirect()).toBe(window.location.origin)
  })

  it('opens a link to Future on a narrow window as the Today screen on its Future tab', async () => {
    Element.prototype.scrollIntoView = () => {}
    resetStore('a')
    location.hash = '#future'
    render(<App />)
    const tab = await screen.findByRole('tab', { name: 'Future' }, { timeout: 8000 })
    await waitFor(() => expect(tab.getAttribute('aria-selected')).toBe('true'))
    expect(screen.getByRole('group', { name: 'Mode' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Today' }).getAttribute('aria-pressed')).toBe('true')
    // The address still says the tab: a reload comes back to it.
    expect(location.pathname).toBe('/future')
    location.hash = ''
  })
})
