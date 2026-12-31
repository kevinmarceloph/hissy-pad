import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { diaryNotes, diaryParas, shape } from '@hissypad/core'
import { createMemoryBackend } from '@hissypad/core/hours'
import { cmdStepLine, resetStore, usePad } from '@hissypad/state'
import { configureHoursBackend, openHours, resetHours } from '@hissypad/state/hours'
import { App } from '../app/App'
import { useToast } from '../app/toast'

async function mount(outline = 'Buy milk\nCall the dentist\n  Ask about Friday\nWrite the lander') {
  resetStore(outline)
  useToast.setState({ text: null, at: 0 })
  history.replaceState(null, '', '/diary')
  render(<App />)
  return (await screen.findByRole('textbox', { name: 'Write' })) as HTMLElement
}

const diary = async () => (await openHours()).diary.getState()
const paras = async () => { const s = await diary(); return diaryParas(s.rows, s.draft.reopened) }
const region = () => within(screen.getByRole('region', { name: 'Diary' }))
const said = () => [...document.querySelectorAll('.diary-text')].map((el) => [...el.querySelectorAll('.diary-line')].map((l) => l.textContent).join('\n'))

// Selects words of a locked paragraph, as a drag over them would.
function selectWords(words: string) {
  for (const el of document.querySelectorAll('.diary-text')) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const node = walk.currentNode
      const at = node.textContent?.indexOf(words) ?? -1
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + words.length)
      const sel = window.getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      return
    }
  }
  throw new Error(`no paragraph says "${words}"`)
}

describe('the Diary', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) })
    localStorage.clear()
    localStorage.setItem('hissypad.started', '1')
    resetHours()
    configureHoursBackend(createMemoryBackend())
  })

  it('is a mode of its own, and opens with the caret in the box', async () => {
    const box = await mount()
    expect(location.pathname).toBe('/diary')
    expect(document.title).toBe('Diary · HissyPad')
    expect(screen.getByRole('button', { name: 'Diary' })).toHaveAttribute('aria-pressed', 'true')
    expect(box).toHaveFocus()
  })

  it('Enter locks the paragraph, Shift+Enter is a new line in it, and what is locked is no field', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('What matters this week{Shift>}{Enter}{/Shift}and why{Enter}The next thought')
    expect(said()).toEqual(['What matters this week\nand why'])
    expect((await paras()).map((p) => p.text)).toEqual(['What matters this week\nand why'])
    expect(screen.getByRole('textbox', { name: 'Write' })).toHaveTextContent('The next thought')
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
  })

  it('Backspace in the empty box right after Enter takes the paragraph back', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('Frist{Enter}{Backspace}')
    expect(said()).toEqual([])
    expect(screen.getByRole('textbox', { name: 'Write' })).toHaveTextContent('Frist')
    await user.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}irst{Enter}')
    expect(said()).toEqual(['First'])
    expect(await paras()).toHaveLength(1)
  })

  it('a comment goes beside its paragraph, and a long one is folded until it is asked for', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('One{Enter}')
    await user.click(region().getByRole('button', { name: 'Comment' }))
    const long = 'A long comment about this. '.repeat(12).trim()
    await user.paste(long)
    await user.keyboard('{Escape}')
    const s = await diary()
    expect(diaryNotes(s.rows).get((await paras())[0]!.id)!.map((n) => n.text)).toEqual([long])
    const note = document.querySelector('.diary-note')!
    expect(note).toHaveClass('is-folded')
    expect(note.textContent).not.toContain(long)
    await user.click(screen.getByRole('button', { name: 'Show all' }))
    expect(document.querySelector('.diary-note-text')).toHaveTextContent(long)
    expect(region().getByRole('button', { name: 'Comment. 1 so far' })).toBeInTheDocument()
    // An edit that empties it removes it.
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.clear(screen.getByRole('textbox', { name: 'Comment' }))
    await user.keyboard('{Escape}')
    expect(document.querySelector('.diary-note')).toBeNull()
  })

  it('a reply links the paragraph being written to an earlier one, and each leads to the other', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('The list is too long{Enter}Something else{Enter}')
    await user.click(region().getAllByRole('button', { name: 'Reply' })[0]!)
    expect(screen.getByRole('textbox', { name: 'Write' })).toHaveFocus()
    await user.keyboard('Cut it in half{Enter}')
    const list = await paras()
    expect(list[2]!.about).toBe(list[0]!.id)
    expect(region().getByRole('button', { name: /The list is too long/ })).toBeInTheDocument()
    expect(region().getByRole('button', { name: '1 reply' })).toBeInTheDocument()
  })

  it('a title groups the paragraphs after it until it is closed', async () => {
    const user = userEvent.setup()
    await mount()
    await user.click(region().getByRole('button', { name: 'Title' }))
    await user.keyboard('Priorities{Enter}')
    expect(screen.getByRole('textbox', { name: 'Write' })).toHaveFocus()
    await user.keyboard('One{Enter}Two{Enter}')
    expect(within(region().getByRole('group', { name: 'Priorities' })).getAllByRole('article')).toHaveLength(2)
    await user.click(region().getByRole('button', { name: 'Close title' }))
    await user.keyboard('Three{Enter}')
    expect((await paras()).map((p) => p.title)).toEqual(['Priorities', null, ''])
    expect(within(region().getByRole('group', { name: 'Priorities' })).getAllByRole('article')).toHaveLength(2)
  })

  it('"@" names a line of the pads, and its card is in the paragraph\'s stream', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('I should @dent')
    const option = await screen.findByRole('option', { name: /Call the dentist/ })
    expect(option).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('textbox', { name: 'Write' })).toHaveTextContent('I should @Call the dentist')
    await user.keyboard('today{Enter}')
    expect(said()).toEqual(['I should @Call the dentist today'])
    const rows = usePad.getState().all
    const line = Object.values(rows).find((r) => r.text === 'Call the dentist')!
    expect((await paras())[0]!.links).toEqual([{ from: 9, to: 26, line: line.id }])
    const card = within(region().getByRole('complementary', { name: 'Lines and comments' }))
    // Its details: the words, the lines under it, where it lives.
    expect(card.getByRole('button', { name: /Call the dentist.*\+1.*Inbox/ })).toBeInTheDocument()
    await user.click(card.getByRole('button', { name: /Call the dentist/ }))
    await waitFor(() => expect(location.pathname).not.toBe('/diary'))
  })

  it('selected words become a new item, linked', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('First the pictures, then renew the passport, then rest{Enter}')
    selectWords('renew the passport')
    await user.click(await screen.findByRole('button', { name: 'Make it an item' }))
    expect(shape(usePad.getState().all).split('\n')[0]).toBe('renew the passport')
    const made = Object.values(usePad.getState().all).find((r) => r.text === 'renew the passport')!
    expect((await paras())[0]!.links).toEqual([{ from: 25, to: 43, line: made.id }])
    expect(said()).toEqual(['First the pictures, then renew the passport, then rest'])
    expect(screen.getByRole('status')).toHaveTextContent('Added to the Inbox, and linked.')
    expect(region().getByRole('link', { name: 'renew the passport' })).toBeInTheDocument()
  })

  it('selected words are linked to a line that exists, found from the words', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('Milk is on the list again{Enter}')
    selectWords('Milk')
    await user.click(await screen.findByRole('button', { name: 'Link to a line…' }))
    const find = await screen.findByRole('searchbox', { name: 'Find a line to link to' })
    expect(find).toHaveValue('Milk')
    await screen.findByRole('option', { name: /Buy milk/ })
    await user.keyboard('{Enter}')
    const line = Object.values(usePad.getState().all).find((r) => r.text === 'Buy milk')!
    expect((await paras())[0]!.links).toEqual([{ from: 0, to: 4, line: line.id }])
    // The card's × takes the link off; the line stays.
    await user.click(region().getByRole('button', { name: 'Take the link off' }))
    expect((await paras())[0]!.links).toEqual([])
    expect(usePad.getState().all[line.id]!.deletedAt).toBeNull()
  })

  it('writes rich text: a list as it is typed, a style from its Markdown, kept when locked', async () => {
    const user = userEvent.setup()
    const box = await mount()
    await user.keyboard('- milk{Enter}**eggs**{Enter}{Enter}')
    // Enter in an item made the next one, and in the empty item after it ended the list and locked.
    expect(box).toHaveTextContent('')
    const p = (await paras())[0]!
    expect(p.text).toBe('- milk\n- eggs')
    expect(p.styles).toEqual({ bold: [[9, 13]] })
    const lines = [...document.querySelectorAll('.diary-text .diary-line')]
    expect(lines.map((l) => [l.className, l.textContent])).toEqual([['diary-line is-bullet', 'milk'], ['diary-line is-bullet', 'eggs']])
    expect(document.querySelector('.diary-text .is-bold')).toHaveTextContent('eggs')
  })

  it('counts the words, by day and by month, against a goal that can be changed', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('one two three{Enter}four')
    expect(document.querySelector('.diary-n')).toHaveTextContent('4 words today of 750')
    expect(document.querySelector('.diary-day-n')).toHaveTextContent('3 words')
    const today = screen.getByRole('button', { name: /4 words, today/ })
    expect(today).toHaveAttribute('aria-current', 'date')
    await user.click(screen.getByRole('button', { name: '750' }))
    const goal = screen.getByRole('spinbutton', { name: 'Words a day' })
    await user.clear(goal)
    await user.type(goal, '4{Enter}')
    expect((await diary()).goal).toBe(4)
    expect(screen.getByRole('button', { name: /4 words, the goal, today/ })).toBeInTheDocument()
  })

  it('logs what is done to a line the diary names, in that paragraph\'s stream', async () => {
    const user = userEvent.setup()
    await mount()
    await user.keyboard('I should @dent')
    await screen.findByRole('option', { name: /Call the dentist/ })
    await user.keyboard('{Enter}today{Enter}')
    const line = Object.values(usePad.getState().all).find((r) => r.text === 'Call the dentist')!
    cmdStepLine(line.id)
    const stream = within(region().getByRole('complementary', { name: 'Lines and comments' }))
    expect(await stream.findByText('Doing')).toBeInTheDocument()
    // A log is no comment.
    expect(diaryNotes((await diary()).rows).size).toBe(0)
  })
})
