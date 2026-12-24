import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { idOf, shape } from '@hissypad/core'
import { App } from '../app/App'
import { cmdBoomerang, cmdNewPad, dayNow, openPad, resetStore, slotWords, tableShape, usePad } from '@hissypad/state'
import { cmdSetSlot, setSlotPickerOpener } from '@hissypad/state/hours'
import { slotKey, todayKey } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'

async function mount(outline: string) {
  resetStore(outline)
  render(<App />)
  await screen.findByRole('tree')
}

const whole = () => tableShape()
// The card's text: the field while it is being typed in, the line drawn with its marks otherwise.
const card = () => screen.getByRole('textbox', { name: 'Line text' }) as HTMLElement
const cardText = () => { const el = card(); return el instanceof HTMLTextAreaElement ? el.value : el.textContent }
const button = (name: string | RegExp) => screen.getByRole('button', { name })
// The sides' defaults send a line away without moving it to a pad: right gives it to today
// with no hour, left sends it out on a boomerang until tomorrow (one day, until the picker
// is used with another distance).
const today = () => dayNow().day
const tomorrow = () => shiftDay(dayNow().day, 1)
const slotOf = (text: string) => Object.values(usePad.getState().all).find((r) => r.text === text && r.deletedAt === null)!.slot

describe('sort', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
  })

  it('Archive (the button after Skip, or A) sends the card to the Archive, Back restores it', async () => {
    const user = userEvent.setup()
    await mount('A\nB\nC')
    await user.click(button('Sort'))
    await user.keyboard('a')
    expect(cardText()).toBe('B')
    expect(whole()).toBe('B\nC')
    await user.click(button(/^Archive/))
    expect(whole()).toBe('C')
    await user.click(button('Back'))
    expect(cardText()).toBe('B')
    await user.keyboard('aa')
    expect(screen.getByText('3 archived')).toBeInTheDocument()
  })

  it("steps into a card's sub items, deals them and comes back up to the card", async () => {
    const user = userEvent.setup()
    await mount('A\nB\n  B1\n  B2\nC')
    await user.click(button('Sort'))
    // A has nothing under it: no way in.
    expect(screen.queryByRole('button', { name: /^Sort its/ })).toBeNull()
    await user.keyboard('s')
    await user.click(button('Sort its 2 sub items'))
    expect(cardText()).toBe('B1')
    expect(screen.getByRole('heading', { name: 'Sort B' })).toBeInTheDocument()
    await user.keyboard('{ArrowUp}')
    expect(cardText()).toBe('B2')
    expect(whole()).toBe('A\nB\n  ~B1\n  B2\nC')
    // Escape leaves the sub items, not Sort: the pad's session is on B, with one left under it.
    await user.keyboard('{Escape}')
    expect(cardText()).toBe('B')
    expect(screen.getByRole('heading', { name: 'Sort Inbox' })).toBeInTheDocument()
    await user.click(button('Sort its sub item'))
    await user.keyboard('a')
    expect(screen.getByText('All sorted.')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Up to Inbox' }).at(-1)!)
    expect(cardText()).toBe('B')
    expect(screen.queryByRole('button', { name: /^Sort its/ })).toBeNull()
    await user.keyboard('s')
    expect(cardText()).toBe('C')
  })

  it("the card's pad icon leaves Sort for the pad, with the line selected and scrolled to the top", async () => {
    const user = userEvent.setup()
    const scrolled: string[] = []
    Element.prototype.scrollIntoView = function (this: Element) { const id = (this as HTMLElement).dataset?.id; if (id) scrolled.push(id) }
    await mount('A\nB\nC')
    await user.click(button('Sort'))
    await user.keyboard('s')
    expect(cardText()).toBe('B')
    await user.click(button('See it in the pad'))
    expect(screen.queryByRole('textbox', { name: 'Line text' })).toBeNull()
    const s = usePad.getState()
    const b = Object.values(s.rows).find((r) => r.text === 'B')!
    expect(s.selection).toEqual([b.id])
    expect(scrolled).toContain(b.id)
  })

  it('deals the pad it was opened from: the title says which, with no list of pads and no pad to pick', async () => {
    const user = userEvent.setup()
    resetStore('A\n  A1\n  A2\nB')
    render(<App />)
    await screen.findByRole('tree')
    let work = ''
    act(() => {
      work = cmdNewPad('Work')
      openPad(null)
    })
    await user.click(button('Sort'))
    expect(screen.queryByRole('button', { name: 'All pads' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Pad to sort' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sort Inbox' })).toBeInTheDocument()
    expect(cardText()).toBe('A')
    // Close goes back to the pad, which is the one that was sorted.
    await user.click(button('Close'))
    expect(usePad.getState().padId).toBeNull()
    await user.click(button('All pads'))
    await user.click(within(screen.getByRole('navigation', { name: 'Pads' })).getByRole('button', { name: /Work/ }))
    await user.click(button('Sort'))
    expect(screen.getByRole('heading', { name: 'Sort Work' })).toBeInTheDocument()
    expect(screen.getByText('Nothing to sort in this pad.')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(usePad.getState().padId).toBe(work)
    expect(screen.getByRole('heading', { name: 'Work' })).toBeInTheDocument()
  })

  it('arrow keys and buttons send cards left, right and up; Back takes one back; the end shows a tally', async () => {
    const user = userEvent.setup()
    await mount('A\nB\n  B1\nC\nD')
    await user.click(button('Sort'))
    expect(cardText()).toBe('A')
    expect(screen.getByText(/4 to go/)).toBeInTheDocument()
    // Left is a boomerang: the card leaves the pad until tomorrow and the next one is dealt.
    expect(button('Left: Later')).toBeInTheDocument()
    await user.keyboard('{ArrowLeft}')
    expect(cardText()).toBe('B')
    expect(whole()).toBe(`B\n  B1\nC\nD\n>${tomorrow()} A`)
    expect(screen.getByRole('tree')).toHaveTextContent('B1') // its sub items, as the pad's rows
    // Right is Today: the line is given to the day and stays where it is. Up crosses it out too.
    await user.click(button('Right: Today'))
    await user.keyboard('{ArrowUp}')
    expect(whole()).toBe(`B\n  B1\n~C\nD\n>${tomorrow()} A`)
    expect([slotOf('B'), slotOf('B1'), slotOf('C'), slotOf('D')]).toEqual([today(), null, today(), null])
    await user.click(button('Back'))
    expect(cardText()).toBe('C')
    expect(whole()).toBe(`B\n  B1\nC\nD\n>${tomorrow()} A`)
    expect(slotOf('C')).toBeNull()
    await user.keyboard('s{ArrowRight}')
    expect(screen.getByText('All sorted.')).toBeInTheDocument()
    expect(screen.getByText('2 to Today, 1 to Later, 1 skipped')).toBeInTheDocument()
    expect(slotOf('D')).toBe(today())
    await user.click(button('Pads'))
    expect(screen.getByRole('tree')).toBeInTheDocument()
    // The Inbox has what was given to today (B and D are in Today) and the line that waits
    // for its day (A is in Later) under the rest, in its bottom section.
    expect(shape(usePad.getState().rows)).toMatch(/^C\nB\n  B1\nD\n>\S+ A$/)
  })

  it('the card edits before it goes: text, a new sub item, and arrows inside a field do not sort', async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(button('Sort'))
    await user.click(card())
    await user.keyboard('{ArrowLeft}!')
    expect(cardText()).toBe('!A')
    await user.click(button('Add a sub item'))
    await user.keyboard('first step{Enter}second{Enter}deep{Tab}')
    expect(screen.getByRole('toolbar', { name: 'Current line' })).toBeInTheDocument()
    expect(whole()).toBe('!A\n  first step\n  second\n    deep\nB')
    // Escape leaves the field with the line selected: the arrows are the selection's, not the cards'.
    await user.keyboard('{Escape}{ArrowUp}')
    expect(cardText()).toBe('!A')
    await user.keyboard('{Escape}{ArrowRight}')
    // Sent right: the line is given to today where it is, with what was put under it.
    expect(whole()).toBe('!A\n  first step\n  second\n    deep\nB')
    expect(slotOf('!A')).toBe(today())
    expect(slotOf('first step')).toBeNull()
    expect(cardText()).toBe('B')
  })

  it('the card\'s line is one line: Return closes the field and a pasted break becomes a space', async () => {
    const user = userEvent.setup()
    await mount('A\n  A1\nB')
    await user.click(button('Sort'))
    await user.click(card())
    await user.keyboard('{End}x{Enter}')
    expect(cardText()).toBe('Ax')
    expect(card()).not.toBeInstanceOf(HTMLTextAreaElement)
    await user.click(card())
    fireEvent.change(card(), { target: { value: 'one\ntwo' } })
    expect(cardText()).toBe('one two')
    expect(whole()).toBe('one two\n  A1\nB')
  })

  it('the card\'s text is drawn with its marks until it is pressed, then it is the field', async () => {
    const user = userEvent.setup()
    await mount('a **bold** and ==lit== word\nB')
    await user.click(button('Sort'))
    expect(card().querySelector('.mark.b')?.textContent).toBe('**bold**')
    expect(card().querySelector('.mark.h')?.textContent).toBe('==lit==')
    await user.click(card())
    expect(card()).toBeInstanceOf(HTMLTextAreaElement)
    expect(document.activeElement).toBe(card())
    expect(cardText()).toBe('a **bold** and ==lit== word')
    await user.keyboard('{Enter}')
    expect(card().querySelector('.mark.b')).not.toBeNull()
  })

  it('a drag past the threshold is a swipe; a short one springs back', async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(button('Sort'))
    const drag = (dx: number, dy: number) => {
      const el = screen.getByRole('article')
      fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 200, clientY: 300 })
      fireEvent.pointerMove(el, { pointerId: 1, clientX: 200 + dx / 2, clientY: 300 + dy / 2 })
      fireEvent.pointerMove(el, { pointerId: 1, clientX: 200 + dx, clientY: 300 + dy })
      fireEvent.pointerUp(el, { pointerId: 1, clientX: 200 + dx, clientY: 300 + dy })
    }
    drag(40, 0)
    expect(whole()).toBe('A\nB')
    expect(cardText()).toBe('A')
    // Left is a boomerang, so the card goes out until tomorrow and the next one is dealt.
    drag(-140, 10)
    expect(cardText()).toBe('B')
    expect(whole()).toBe(`B\n>${tomorrow()} A`)
    // Up: given to today and crossed out, in its place.
    drag(20, -150)
    expect(whole()).toBe(`~B\n>${tomorrow()} A`)
    expect(slotOf('B')).toBe(today())
  })

  // The pickers are in the chunk the app loads on first use, so the first wait is a long one.
  it("the left side's setting is a link that opens Later's picker: its answer is how far a card goes out", { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    await mount('A\nB\nC')
    // A line already out in 3 days is one of the picker's one-tap days.
    act(() => void cmdBoomerang(shiftDay(today(), 3), [idOf(usePad.getState().all, 'C')]))
    await user.click(button('Sort'))
    expect(screen.queryByLabelText('Pad for a left swipe')).toBeNull()
    await user.click(button(/^Left swipe: Later, Tomorrow/))
    expect(await screen.findByRole('heading', { name: 'Until when does a left swipe send a card out?' }, { timeout: 8000 })).toBeInTheDocument()
    await user.click(button(/, 1 line waiting$/))
    expect(screen.queryByRole('button', { name: /^Left swipe: Later, Tomorrow/ })).toBeNull()
    expect(cardText()).toBe('A') // setting it sends nothing
    await user.keyboard('{ArrowLeft}')
    expect(whole()).toBe(`B\n>${shiftDay(today(), 3)} C\n>${shiftDay(today(), 3)} A`)
  })

  it("the right side's setting is a link that opens the hour picker: a card goes in the hours picked", { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(button('Sort'))
    await user.click(button(/^Right swipe: Today, No hour/))
    expect(await screen.findByRole('heading', { name: 'Which day or hour does a right swipe put a card in?' }, { timeout: 8000 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Not scheduled' })).toBeNull()
    const hour = (dayNow().start + 12) % 24
    const slot = slotKey(today(), hour)
    await user.click(screen.getByRole('checkbox', { name: new RegExp(`^${hour % 12 === 0 ? 12 : hour % 12}${hour < 12 ? 'am' : 'pm'}`) }))
    await user.click(button(/^Put in Today/))
    expect(button(new RegExp(`^Right swipe: Today, ${hour % 12 === 0 ? 12 : hour % 12}${hour < 12 ? 'am' : 'pm'}`))).toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(slotOf('A')).toBe(slot)
  })

  it("Backspace in the card's only, empty sub item takes it away", async () => {
    const user = userEvent.setup()
    await mount('A\nB')
    await user.click(button('Sort'))
    await user.click(button('Add a sub item'))
    await user.keyboard('x{Backspace}{Backspace}')
    expect(whole()).toBe('A\nB')
    expect(document.querySelectorAll('.create-subs .row')).toHaveLength(0)
  })

  it('down cycles: the card goes to the bottom of the pad and is dealt again at the end; it still counts as to go', async () => {
    const user = userEvent.setup()
    await mount('A\nB\nC')
    await user.click(button('Sort'))
    expect(screen.getByText(/3 to go/)).toBeInTheDocument()
    await user.click(button('Down: cycle'))
    expect(cardText()).toBe('B')
    expect(whole()).toBe('B\nC\nA')
    expect(screen.getByText(/3 to go/)).toBeInTheDocument()
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
    await user.keyboard('{ArrowDown}')
    expect(cardText()).toBe('C')
    expect(whole()).toBe('C\nA\nB')
    await user.keyboard('{ArrowRight}')
    expect(cardText()).toBe('A')
    expect(screen.getByText(/2 to go/)).toBeInTheDocument()
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    await user.click(button('Back'))
    expect(cardText()).toBe('C')
    await user.keyboard('{ArrowRight}{ArrowLeft}{ArrowLeft}')
    expect(screen.getByText('All sorted.')).toBeInTheDocument()
    expect(screen.getByText('1 to Today, 2 to Later')).toBeInTheDocument()
    expect(whole()).toBe(`C\n>${tomorrow()} A\n>${tomorrow()} B`)
    expect(slotOf('C')).toBe(today())
  })

  it("the card's top right shows the hour it is in and an Hours-icon button that opens the picker for that line", async () => {
    const user = userEvent.setup()
    await mount('A\nB\nC')
    const line = (text: string) => Object.values(usePad.getState().rows).find((r) => r.text === text)!
    const a = line('A')
    const slot = slotKey(todayKey(), 15)
    // A line that has an hour already is sorted: it is not dealt.
    cmdSetSlot(slot, [line('C').id])
    await user.click(button('Sort'))
    expect(screen.getByText(/2 to go/)).toBeInTheDocument()
    expect(cardText()).toBe('A')
    expect(button('Put in an hour')).toBeInTheDocument()
    // The card on screen is given an hour: it says it.
    act(() => void cmdSetSlot(slot, [a.id]))
    // In the store's own words: during that hour it reads "Now", not "Today 3pm".
    expect(screen.getByText(slotWords(slot))).toBeInTheDocument()
    const asked: string[][] = []
    setSlotPickerOpener((ids) => asked.push([...ids]))
    await user.click(button(/^Hour: .*, change$/))
    expect(asked).toEqual([[a.id]])
    await user.keyboard('{ArrowLeft}')
    expect(cardText()).toBe('B')
    expect(button('Put in an hour')).toBeInTheDocument()
  })
})
