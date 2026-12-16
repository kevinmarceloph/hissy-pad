import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { idOf } from '@hissypad/core'
import { App } from '../app/App'
import { CARD_EVENT } from '../platform/mac'
import { cmdNewPad, openPad, resetStore, tableShape, usePad } from '@hissypad/state'

async function mount(outline: string) {
  resetStore(outline)
  render(<App />)
  await screen.findByRole('tree')
}

const whole = () => tableShape()
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const line = () => screen.getByRole('textbox', { name: 'Line text' }) as HTMLTextAreaElement

describe('the new item card', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
  })

  it('the + beside Search adds a line at the top of the open pad; Return keeps it', async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(button('New item'))
    expect(screen.getByRole('dialog', { name: 'New item' })).toBeInTheDocument()
    expect(line()).toHaveFocus()
    await user.keyboard('Call Ana{Enter}')
    expect(screen.queryByRole('dialog', { name: 'New item' })).toBeNull()
    expect(whole()).toBe('Call Ana\nA\nB')
    expect(usePad.getState().zoomId).toBeNull()
    await screen.findByRole('tree')
  })

  it('sub items are the pad\'s own rows and toolbar, under the new line', async () => {
    const user = userEvent.setup()
    await mount('A')
    await user.click(button('New item'))
    await user.keyboard('Trip')
    await user.click(button('Add a sub item'))
    await user.keyboard('flights{Enter}dates{Tab}')
    expect(screen.getByRole('toolbar', { name: 'Current line' })).toBeInTheDocument()
    expect(whole()).toBe('Trip\n  flights\n    dates\nA')
    await user.click(button('Add'))
    expect(whole()).toBe('Trip\n  flights\n    dates\nA')
  })

  it('goes to the pad picked, and Cancel takes it all back', async () => {
    const user = userEvent.setup()
    await mount('A')
    const work = cmdNewPad('Work')
    openPad(null)
    await user.click(button('New item'))
    await user.keyboard('N')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Where the new item goes' }), 'Work')
    expect(usePad.getState().all[idOf(usePad.getState().all, 'N')]!.parentId).toBe(work)
    await user.click(button('Cancel'))
    expect(whole()).not.toContain('N')
    expect(usePad.getState().future).toEqual([])

    await user.click(button('New item'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Where the new item goes' }), 'Work')
    await user.keyboard('M')
    await user.click(button('See it in the pad'))
    expect(usePad.getState().padId).toBe(work)
    expect(usePad.getState().selection).toEqual([idOf(usePad.getState().all, 'M')])
  })

  it('a card left without a word adds nothing', async () => {
    const user = userEvent.setup()
    await mount('A')
    await user.click(button('New item'))
    await user.click(button('Add a sub item'))
    await user.click(button('Cancel'))
    expect(whole()).toBe('A')
  })

  // A captured line's card (the capture page's Edit, the Mac app's quick capture): the
  // line is there already, and the card edits it.
  it('opens on a line that was captured: Done keeps the changes, Cancel takes them back', async () => {
    const user = userEvent.setup()
    await mount('a thought\nB')
    const id = idOf(usePad.getState().all, 'a thought')
    window.dispatchEvent(new CustomEvent(CARD_EVENT, { detail: id }))
    expect(await screen.findByRole('dialog', { name: 'Captured item' })).toBeInTheDocument()
    // No link at its end: one field, as on a new item's card.
    expect(line().value).toBe('a thought')
    expect(screen.queryByRole('textbox', { name: 'Link' })).toBeNull()
    expect(usePad.getState().zoomId).toBe(id)
    await user.click(button('Add a sub item'))
    await user.keyboard('think it over')
    await user.click(button('Done'))
    expect(whole()).toBe('a thought\n  think it over\nB')

    window.dispatchEvent(new CustomEvent(CARD_EVENT, { detail: id }))
    await screen.findByRole('dialog', { name: 'Captured item' })
    await user.click(line())
    await user.keyboard(' and more')
    expect(whole()).toBe('a thought and more\n  think it over\nB')
    await user.click(button('Cancel'))
    expect(whole()).toBe('a thought\n  think it over\nB')
    expect(usePad.getState().zoomId).toBeNull()
  })

  it('a captured link is two fields, its name and its link, and still one line', async () => {
    const user = userEvent.setup()
    await mount('A page https://example.com/a\nB')
    const id = idOf(usePad.getState().all, 'A page https://example.com/a')
    window.dispatchEvent(new CustomEvent(CARD_EVENT, { detail: id }))
    await screen.findByRole('dialog', { name: 'Captured item' })
    const name = screen.getByRole('textbox', { name: 'Name' }) as HTMLTextAreaElement
    const link = screen.getByRole('textbox', { name: 'Link' }) as HTMLInputElement
    const keep = screen.getByRole('checkbox', { name: 'Keep the link on the line' }) as HTMLInputElement
    expect(name.value).toBe('A page')
    expect(link.value).toBe('https://example.com/a')
    expect(keep.checked).toBe(true)

    // The name alone changes; the link stays after it.
    await user.clear(name)
    await user.type(name, 'A better name')
    expect(whole()).toBe('A better name https://example.com/a\nB')
    // The link alone changes.
    await user.type(link, '?x=1')
    expect(whole()).toBe('A better name https://example.com/a?x=1\nB')
    // Left out: the line is the name. The link waits in its field and comes back.
    await user.click(keep)
    expect(whole()).toBe('A better name\nB')
    expect(link).toBeDisabled()
    expect(link.value).toBe('https://example.com/a?x=1')
    await user.click(keep)
    expect(whole()).toBe('A better name https://example.com/a?x=1\nB')
    // No name: the line is the link, and Done still keeps it.
    await user.clear(name)
    expect(whole()).toBe('https://example.com/a?x=1\nB')
    expect(button('Done')).toBeEnabled()
    await user.type(name, 'Named again')
    await user.click(keep)
    await user.click(button('Done'))
    expect(whole()).toBe('Named again\nB')
  })

  // What a captured line's card is set to is what the next one opens with (Kevin, 2026-12-16).
  it('the next captured card opens in the last one\'s pad, without its link, until reset', async () => {
    const user = userEvent.setup()
    await mount('One https://example.com/1\nTwo https://example.com/2\nThree https://example.com/3')
    const pad = cmdNewPad('Reading')!
    openPad(null)
    const at = (text: string) => idOf(usePad.getState().all, text)
    const one = at('One https://example.com/1')
    window.dispatchEvent(new CustomEvent(CARD_EVENT, { detail: one }))
    await screen.findByRole('dialog', { name: 'Captured item' })
    expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Where the new item goes' }), 'Reading')
    await user.click(screen.getByRole('checkbox', { name: 'Keep the link on the line' }))
    expect(button('Reset to defaults')).toBeInTheDocument()
    await user.click(button('Done'))
    expect(usePad.getState().all[one]).toMatchObject({ parentId: pad, text: 'One' })

    const two = at('Two https://example.com/2')
    window.dispatchEvent(new CustomEvent(CARD_EVENT, { detail: two }))
    await screen.findByRole('dialog', { name: 'Captured item' })
    expect(usePad.getState().all[two]).toMatchObject({ parentId: pad, text: 'Two' })
    expect((screen.getByRole('checkbox', { name: 'Keep the link on the line' }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('textbox', { name: 'Link' }) as HTMLInputElement).value).toBe('https://example.com/2')
    // Reset: this line is as a capture left it, and so is the next.
    await user.click(button('Reset to defaults'))
    expect(usePad.getState().all[two]).toMatchObject({ parentId: null, text: 'Two https://example.com/2' })
    expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull()
    await user.click(button('Done'))

    const three = at('Three https://example.com/3')
    window.dispatchEvent(new CustomEvent(CARD_EVENT, { detail: three }))
    await screen.findByRole('dialog', { name: 'Captured item' })
    expect(usePad.getState().all[three]).toMatchObject({ parentId: null, text: 'Three https://example.com/3' })
    await user.click(button('Done'))
  })
})
