import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { colorTheme, idOf, shape } from '@hissypad/core'
import { cmdAddToPad, cmdNewPad, cmdToggleDone, resetStore, select, setSortSource, setThemeChoice, usePad, useSortSource } from '@hissypad/state'
import { App } from './App'
import { useToast } from './toast'

// The Settings screen (the gear): its rows.
const settings = () => within(screen.getByRole('region', { name: 'Settings' }))

async function mount(outline?: string) {
  resetStore(outline)
  useToast.setState({ text: null, at: 0 })
  render(<App />)
  await screen.findByRole('tree')
}

const texts = () => shape(usePad.getState().rows)
const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('top bar', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    localStorage.clear()
    setThemeChoice({ colors: 'paper', font: 'serif', scheme: 'system' })
    localStorage.clear()
  })

  it('Clear completed shows only once something is crossed out, then removes it and says how many', async () => {
    const user = userEvent.setup()
    await mount('a\nb\n  b1\nc')
    expect(screen.queryByRole('button', { name: /completed/ })).toBeNull()
    const b = idOf(usePad.getState().rows, 'b')
    select([b], b)
    cmdToggleDone()
    await user.click(await screen.findByRole('button', { name: /^Archive \d+ completed$/ }))
    expect(texts()).toBe('a\nc')
    expect(screen.getByRole('status')).toHaveTextContent('Archived 2 lines.')
    expect(screen.queryByRole('button', { name: /completed/ })).toBeNull()
  })

  it('the theme choice is applied to the page and remembered', async () => {
    const user = userEvent.setup()
    await mount('a')
    await user.click(button('Settings'))
    await user.selectOptions(screen.getByLabelText('Light or dark'), 'Dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('hissypad.theme')).toBe('dark')
    await user.selectOptions(screen.getByLabelText('Light or dark'), 'System')
    expect(document.documentElement.dataset.theme).toBe('')
  })

  it('the colors and the font are picked in Settings, drawn over the stylesheet and remembered; Paper and Serif take the rules away', async () => {
    const user = userEvent.setup()
    await mount('a')
    await user.click(button('Settings'))
    const root = document.documentElement
    const rules = () => document.getElementById('hissypad-theme')?.textContent ?? ''
    expect(screen.getByRole('radio', { name: 'Paper' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Serif' })).toBeChecked()
    expect(rules()).toBe('')

    await user.click(screen.getByRole('radio', { name: 'Slate' }))
    expect(root.dataset.colors).toBe('')
    expect(rules()).toContain(`--paper:${colorTheme('slate').light.paper}`)
    expect(rules()).toContain(`--paper:${colorTheme('slate').dark.paper}`)
    expect(localStorage.getItem('hissypad.colors')).toBe('slate')
    expect(localStorage.getItem('hissypad.theme.css')).toBe(rules())

    await user.click(screen.getByRole('radio', { name: 'Mono' }))
    expect(rules()).toContain('--font:ui-monospace')
    expect(localStorage.getItem('hissypad.font')).toBe('mono')

    await user.click(screen.getByRole('radio', { name: 'Paper' }))
    await user.click(screen.getByRole('radio', { name: 'Serif' }))
    expect(rules()).toBe('')
    expect(root.dataset.colors).toBeUndefined()
    expect(localStorage.getItem('hissypad.colors')).toBeNull()
    expect(localStorage.getItem('hissypad.theme.css')).toBeNull()
  })

  it('the switcher goes between Pad and Hours and marks the open one; Sort is a screen of the pad, behind the button at the right of the pad\'s name', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    expect(button('Pads')).toHaveAttribute('aria-pressed', 'true')
    // A pad's first row: Sort, then the way back to the list of pads, last at the right.
    const tools = [...document.querySelectorAll('.pad-head > button')].map((b) => b.getAttribute('aria-label'))
    expect(tools).toEqual(['Sort', 'All pads'])
    await user.click(button('Sort'))
    expect(location.pathname).toBe('/sort/inbox')
    // Still the Pad mode: Sort deals the pad it was opened from.
    expect(button('Pads')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('textbox', { name: 'Line text' })).toHaveTextContent('a')
    // No way to the list of pads in Sort and no pad to pick: its title says the pad.
    expect(screen.queryByRole('button', { name: 'All pads' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Pad to sort' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sort Inbox' })).toBeInTheDocument()
    // Close, and the Pad mode's own button, go back to the pad.
    await user.click(button('Close'))
    expect(screen.getByRole('tree')).toBeInTheDocument()
    expect(location.pathname).toBe('/pad/inbox')
    await user.click(button('Sort'))
    await user.click(button('Pads'))
    expect(screen.getByRole('tree')).toBeInTheDocument()
    await user.click(button('Hours'))
    expect(button('Hours')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'All pads' })).toBeNull()
    // Back in Pads the pad is still the one on screen.
    await user.click(button('Pads'))
    expect(screen.getByRole('tree')).toBeInTheDocument()
  })

  it('with no sidebar Pads is two screens: the list of pads, then a pad with the way back', async () => {
    const user = userEvent.setup()
    await mount('a\nb\n\nc')
    const list = () => screen.queryByRole('navigation', { name: 'Pads' })
    // On a pad: its name, no list, and "Archive N completed" only where a pad is.
    expect(list()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeInTheDocument()
    // The way back, and a second press of the nav's Pads, both go to the list.
    await user.click(button('All pads'))
    expect(location.pathname).toBe('/pads')
    expect(screen.queryByRole('tree')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Pads' })).toBeInTheDocument()
    expect(within(list()!).getAllByRole('button').map((b) => b.textContent)).toEqual(['Inbox', 'All Items', 'Archive', '+New pad'])
    // The list has no line toolbar, no Sort and nothing to archive.
    expect(screen.queryByRole('button', { name: 'Sort' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Archive \d+ completed$/ })).toBeNull()
    await user.click(within(list()!).getByRole('button', { name: /^Inbox/ }))
    expect(location.pathname).toBe('/pad/inbox')
    expect(screen.getByRole('tree')).toBeInTheDocument()
    await user.click(button('Pads'))
    expect(list()).not.toBeNull()
    // The mode keeps the screen it was on: from Hours, Pads is the list again.
    await user.click(button('Hours'))
    await user.click(button('Pads'))
    expect(list()).not.toBeNull()
    // The Archive is an entry of the list, and has nothing to deal.
    await user.click(within(list()!).getByRole('button', { name: 'Archive' }))
    expect(document.querySelector('.pad-head h2')).toHaveTextContent('Archive')
    expect(screen.queryByRole('button', { name: 'Sort' })).toBeNull()
    // #pads is the list and #pad a pad, from the address too.
    location.hash = '#pads'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(await screen.findByRole('navigation', { name: 'Pads' })).toBeInTheDocument()
  })

  it('with no mode in the address the app opens on Hours', async () => {
    history.replaceState(null, '', '/')
    resetStore('a\nb')
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Hours', pressed: true })).toBeInTheDocument()
    expect(screen.queryByRole('tree')).toBeNull()
  })

  it('Timeblock is a mode after Hours, with an address of its own', async () => {
    const user = userEvent.setup()
    resetStore('a\nb')
    render(<App />)
    await screen.findByRole('group', { name: 'Mode' })
    await user.click(button('Timeblock'))
    expect(button('Timeblock')).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByRole('region', { name: 'Timeblock' })).toBeInTheDocument()
    expect(location.pathname).toBe('/timeblock')
    expect(document.title).toBe('Timeblock · HissyPad')
  })

  it('Hours comes first, and #hours, #pads and #sort open each mode and follow the switcher', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/#sort')
    resetStore('a\nb')
    render(<App />)
    await screen.findByRole('textbox', { name: 'Line text' })
    // Sort is a screen of the pad: the switcher says Pad.
    expect(button('Pads')).toHaveAttribute('aria-pressed', 'true')
    // The nav, in its order (Kevin, 2026-12-09): Search is no part of it.
    const modes = within(screen.getByRole('group', { name: 'Mode' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(modes).toEqual(['Hours', 'Timeblock', 'Today', 'Focus', 'Diary', 'Sort view', 'New item', 'Pads', 'Settings'])
    // Search is no part of it: it is the app's name before the nav, on every screen.
    const name = screen.getByRole('button', { name: 'Search' })
    expect(name.textContent).toBe('HissyPad')
    expect(name.closest('h1')).toBeTruthy()
    await user.click(button('Hours'))
    expect(location.pathname).toBe('/hours')
    await user.click(button('Pads'))
    expect(location.pathname).toBe('/pads')
    location.hash = '#hours'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(await screen.findByRole('button', { name: 'Hours', pressed: true })).toBeInTheDocument()
  })

  it('the nav has the Sort view: every pad or the pads ticked, in order or at random, with no pad to close back to', async () => {
    const user = userEvent.setup()
    await mount('a\nFolder\n  b\n  c')
    const work = cmdNewPad('Work')!
    cmdAddToPad(work, 'w')
    await user.click(button('Sort view'))
    expect(location.pathname).toBe('/sort/mix')
    expect(button('Sort view')).toHaveAttribute('aria-pressed', 'true')
    expect(button('Pads')).toHaveAttribute('aria-pressed', 'false')
    // In order: what each pad's own Sort deals, pad after pad. No Close, no Take 5.
    expect(screen.getByRole('heading', { name: 'Sort' })).toBeInTheDocument()
    expect(screen.getByText(/^3 to go/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Take 5' })).toBeNull()
    // Random: the lines inside the folder are dealt too, and a card says its pad.
    await user.click(screen.getByRole('checkbox', { name: 'Random' }))
    expect(screen.getByText(/^4 to go/)).toBeInTheDocument()
    expect(useSortSource.getState().random).toBe(true)
    // Only the pads ticked.
    await user.click(button(/^Sorting Everywhere/))
    const pads = within(screen.getByRole('dialog', { name: 'What Sort deals' }))
    expect(pads.getByRole('checkbox', { name: 'Everywhere' })).toBeChecked()
    await user.click(pads.getByRole('checkbox', { name: 'Work' }))
    expect(pads.getByRole('checkbox', { name: 'Everywhere' })).not.toBeChecked()
    await user.click(pads.getByRole('button', { name: 'Done' }))
    expect(button(/^Sorting Work/)).toHaveTextContent('Work')
    expect(screen.getByText(/^1 to go/)).toBeInTheDocument()
    expect(screen.getByText('1 of 1 · Work')).toBeInTheDocument()
    // A card is sent where it is, and the end offers another deal.
    await user.keyboard('{ArrowUp}')
    expect(Object.values(usePad.getState().all).find((r) => r.text === 'w')!.done).toBe(true)
    expect(screen.getByText('All sorted.')).toBeInTheDocument()
    expect(button('Shuffle and deal again')).toBeInTheDocument()
    // A pad's own Sort is still the pad's screen: the switcher says Pads there.
    await user.click(button('Pads'))
    setSortSource({ pads: null, random: false })
  })

  it('the gear opens Settings, a second press stays there and Back goes to where it was opened from', async () => {
    const user = userEvent.setup()
    await mount('a')
    await user.click(button('Sort'))
    await user.click(button('Settings'))
    expect(location.pathname).toBe('/settings')
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    // A row with a dialog opens it over the screen.
    await user.click(settings().getByRole('button', { name: 'Import…' }))
    expect(screen.getByRole('dialog', { name: 'Import' })).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog', { name: 'Import' })).getByRole('button', { name: 'Cancel' }))
    await user.click(button('Settings'))
    expect(location.pathname).toBe('/settings')
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    await user.click(settings().getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: 'Sort Inbox' })).toBeInTheDocument()
  })

  it('Done, Deleted and Fresh start are on the Settings screen, behind the gear; Fresh start still counts as the pad', async () => {
    const user = userEvent.setup()
    await mount('a\nb')
    expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull()
    await user.click(button('Settings'))
    expect(button('Settings')).toHaveAttribute('aria-pressed', 'true')
    expect(settings().getByRole('button', { name: 'Recently done' })).toBeInTheDocument()
    expect(settings().getByRole('button', { name: 'Deleted' })).toBeInTheDocument()
    expect(settings().queryByRole('button', { name: 'Categories' })).toBeNull()
    expect(settings().getByRole('button', { name: 'Day start and chimes' })).toBeInTheDocument()
    expect(settings().getByRole('button', { name: 'Capture…' })).toBeInTheDocument()
    expect(settings().getByRole('button', { name: 'Import…' })).toBeInTheDocument()
    await user.click(settings().getByRole('button', { name: 'Fresh start…' }))
    expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull()
    expect(button('Pads')).toHaveAttribute('aria-pressed', 'true')
    await user.click(button('Cancel'))
    expect(screen.getByRole('tree')).toBeInTheDocument()
  })
})
