import { resetStore, tableShape } from './testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { idOf } from '@hissypad/core'
import { shiftDay } from '@hissypad/core/hours'
import { dayNow, loadPad, openPad, usePad } from './store'
import { undo } from './history'
import { cmdNewPad } from './pads'
import {
  cmdSuggest, cmdSuggestApprove, cmdSuggestDaily, cmdSuggestDismiss, cmdSuggestSay, loadSuggest, readSuggestions, setSuggestDaily, suggestLines, suggestOpen, suggestOutline, suggestSource,
  suggestTarget, SUGGEST_MAX_CHARS, SUGGEST_MAX_LINES, SUGGEST_NOTHING, SUGGEST_SIGN_IN, useSuggest, type Suggestion,
} from './suggest'

const all = () => usePad.getState().all
const id = (text: string) => idOf(all(), text)
const today = () => dayNow().day
const inDays = (n: number) => shiftDay(today(), n)
const signIn = (on = true) => usePad.setState({ session: on ? ({ user: { id: 'u1' } } as never) : null })
const s = (over: Partial<Suggestion> & Pick<Suggestion, 'kind' | 'title'>): Suggestion => ({ why: '', lines: [], pad: '', day: '', text: '', texts: [], ...over })
// A stand-in for the function: answers each ask with the next of `answers`.
const server = (...answers: unknown[]) => {
  const invoke = vi.fn(async (_name: string, _opts: { body: Record<string, unknown> }) => {
    const next = answers.shift()
    return next instanceof Error ? { data: null, error: next } : { data: next, error: null }
  })
  return { client: { functions: { invoke } } as never, invoke }
}
const refused = (status: number, body: unknown) => Object.assign(new Error('refused'), { context: { status, json: async () => body } })

let mem: ReturnType<typeof resetStore>
beforeEach(async () => {
  mem = resetStore('Call the bank\nPasta recipe\n  with anchovies\nOld idea\nDone thing')
  await loadPad()
  useSuggest.setState({ status: 'idle', error: '', scope: '', day: '', note: '', items: [], said: [], outline: null, fresh: false, daily: false, left: null })
  signIn(false)
})

describe('what Claude is shown', () => {
  it('is the loose lines as an outline, each under a short name, with the places a line can go', () => {
    cmdNewPad('Cooking')
    openPad(null)
    const { ids, scope } = suggestSource('inbox')
    expect(scope).toBe('Inbox')
    const o = suggestOutline(all(), ids)
    expect(o.lines).toBe('L1 Call the bank [in Inbox]\nL2 Pasta recipe [in Inbox]\n  L3 with anchovies\nL4 Old idea [in Inbox]\nL5 Done thing [in Inbox]')
    expect(o.pads).toBe('P0 Inbox\nP1 Cooking')
    expect(o.refs.L3).toBe(id('with anchovies'))
    expect(o.places.P1).toEqual({ padId: id('Cooking'), subId: null })
    expect([o.shown, o.left]).toEqual([4, 0])
  })

  it('leaves out lines that are sorted already, and says how many did not fit', () => {
    usePad.setState({ all: { ...all(), [id('Old idea')]: { ...all()[id('Old idea')]!, slot: today() }, [id('Done thing')]: { ...all()[id('Done thing')]!, done: true } } })
    expect(suggestSource('inbox').ids.map((i) => all()[i]!.text)).toEqual(['Call the bank', 'Pasta recipe'])
    const many = Array.from({ length: SUGGEST_MAX_LINES + 5 }, (_, n) => `line ${n}`)
    resetStore(many.join('\n'))
    return loadPad().then(() => {
      const o = suggestOutline(all(), suggestSource('inbox').ids)
      expect([o.shown, o.left]).toEqual([SUGGEST_MAX_LINES, 5])
    })
  })

  it('cuts a pad of long lines to what the function takes, and says how many did not fit', async () => {
    const long = 'a long line with a link https://example.com/'.padEnd(320, 'x')
    resetStore(Array.from({ length: 380 }, (_, n) => `${n} ${long}`).join('\n'))
    await loadPad()
    const o = suggestOutline(all(), suggestSource('inbox').ids)
    expect(o.lines.length).toBeLessThanOrEqual(SUGGEST_MAX_CHARS + 400)
    expect(o.shown).toBeGreaterThan(100)
    expect(o.shown + o.left).toBe(380)
    expect(o.left).toBeGreaterThan(0)
    expect(o.lines.split('\n').length).toBe(o.shown)
  })

  it('with Sort it is what Sort deals of the pad that is open', () => {
    const pad = cmdNewPad('Cooking')
    openPad(pad)
    expect(suggestSource('sort')).toEqual({ ids: [], scope: 'Cooking' })
    openPad(null)
    expect(suggestSource('sort').ids.length).toBe(4)
  })
})

describe('an answer', () => {
  it('keeps only what this device can carry out', () => {
    const o = suggestOutline(all(), suggestSource('inbox').ids)
    const read = readSuggestions({
      note: ' Two themes. ',
      suggestions: [
        s({ kind: 'done', title: 'Cross out', lines: ['L5'] }),
        s({ kind: 'move', title: 'No such place', lines: ['L1'], pad: 'P9' }),
        s({ kind: 'schedule', title: 'A day that is over', lines: ['L1'], day: inDays(-1) }),
        s({ kind: 'archive', title: 'A line the outline never had', lines: ['L1', 'L77'] }),
        s({ kind: 'edit', title: 'Two lines cannot share words', lines: ['L1', 'L2'], text: 'x' }),
        { kind: 'explode', title: 'No such kind' },
        s({ kind: 'think', title: 'What is the bank call about?' }),
      ],
    }, all(), o.refs, o.places, today())
    expect(read?.note).toBe('Two themes.')
    expect(read?.items.map((i) => i.title)).toEqual(['Cross out', 'What is the bank call about?'])
    expect(readSuggestions({ note: 'x' }, all(), o.refs, o.places, today())).toBeNull()
  })
})

describe('asking', () => {
  it('needs an account, and something loose to look at', async () => {
    const { client, invoke } = server()
    expect(await cmdSuggest(client)).toBe('failed')
    expect(useSuggest.getState().error).toBe(SUGGEST_SIGN_IN)
    signIn()
    resetStore('Only this')
    await loadPad()
    usePad.setState({ all: { ...all(), [id('Only this')]: { ...all()[id('Only this')]!, done: true } } })
    signIn()
    expect(await cmdSuggest(client)).toBe('failed')
    expect(useSuggest.getState().error).toBe(SUGGEST_NOTHING)
    expect(invoke).not.toHaveBeenCalled()
  })

  it('sends the outline and keeps what came back, on the device', async () => {
    signIn()
    const { client, invoke } = server({ note: 'A bit of everything.', left: 39, suggestions: [s({ kind: 'done', title: 'Cross out Done thing', lines: ['L5'] })] })
    expect(await cmdSuggest(client)).toBe('ready')
    const body = invoke.mock.calls[0]![1].body
    expect(invoke.mock.calls[0]![0]).toBe('suggest')
    expect(body).toMatchObject({ today: today(), scope: 'Inbox', left: 0, said: [], last: [], pads: 'P0 Inbox' })
    expect(String(body.lines)).toContain('L1 Call the bank')
    const st = useSuggest.getState()
    expect([st.status, st.note, st.left, st.fresh, suggestOpen()]).toEqual(['ready', 'A bit of everything.', 39, false, 1])
    expect(suggestLines(st.items[0]!)).toEqual(['Done thing'])
    // Kept for the next time the app starts.
    await new Promise((r) => setTimeout(r, 0))
    useSuggest.setState({ status: 'idle', items: [], outline: null })
    await loadSuggest()
    expect(useSuggest.getState().items.map((i) => i.title)).toEqual(['Cross out Done thing'])
  })

  it('says what the server said when it turned the ask away', async () => {
    signIn()
    const { client } = server(refused(429, { error: 'That is all the suggestions for today.', left: 0 }), new Error('offline'))
    expect(await cmdSuggest(client)).toBe('failed')
    expect(useSuggest.getState()).toMatchObject({ error: 'That is all the suggestions for today.', left: 0 })
    expect(await cmdSuggest(client)).toBe('failed')
    expect(useSuggest.getState().error).toContain('Are you online?')
  })
})

describe('approving', () => {
  const ready = async (...suggestions: Suggestion[]) => {
    signIn()
    await cmdSuggest(server({ note: '', suggestions }).client)
  }

  it('moves, schedules, sends to Later, crosses out, archives and rewords, each as one undo step', async () => {
    cmdNewPad('Cooking')
    openPad(null)
    await ready(
      s({ kind: 'move', title: 'Recipes to Cooking', lines: ['L2'], pad: 'P1' }),
      s({ kind: 'schedule', title: 'Bank tomorrow', lines: ['L1'], day: inDays(1) }),
      s({ kind: 'later', title: 'Idea next week', lines: ['L4'], day: inDays(7) }),
      s({ kind: 'done', title: 'It is done', lines: ['L5'] }),
      s({ kind: 'edit', title: 'Say what the call is for', lines: ['L1'], text: 'Call the bank about the card fee' }),
    )
    expect(suggestTarget(useSuggest.getState().items[0]!)).toBe('to Cooking')
    expect(cmdSuggestApprove(0)).toBe(true)
    expect(tableShape()).toContain('@Cooking\n  Pasta recipe\n    with anchovies')
    undo()
    expect(tableShape()).not.toContain('@Cooking\n  Pasta')
    cmdSuggestApprove(1)
    expect(all()[id('Call the bank')]!.slot).toBe(inDays(1))
    cmdSuggestApprove(2)
    expect(all()[id('Old idea')]).toMatchObject({ due: inDays(7), slot: null })
    cmdSuggestApprove(3)
    expect(all()[id('Done thing')]!.done).toBe(true)
    cmdSuggestApprove(4)
    expect(all()[id('Call the bank about the card fee')]!.slot).toBe(inDays(1))
    expect(useSuggest.getState().items.map((i) => i.state)).toEqual(['approved', 'approved', 'approved', 'approved', 'approved'])
    // Approved once: a second tap does nothing.
    const before = all()
    expect(cmdSuggestApprove(3)).toBe(false)
    expect(all()).toBe(before)
  })

  it('adds lines: sub items under a line, new lines in a place with a day, a thought as a note', async () => {
    cmdNewPad('Cooking')
    openPad(null)
    await ready(
      s({ kind: 'add', title: 'Break the call down', lines: ['L1'], texts: ['find the card number', 'ask about the fee'] }),
      s({ kind: 'add', title: 'Cook it this week', pad: 'P1', day: inDays(2), texts: ['Buy anchovies', 'Cook the pasta'] }),
      s({ kind: 'think', title: 'Is the old idea still alive?', lines: ['L4'] }),
      s({ kind: 'think', title: 'What would make this week a good one?' }),
    )
    for (const n of [0, 1, 2, 3]) cmdSuggestApprove(n)
    expect(tableShape()).toBe([
      'What would make this week a good one?',
      'Call the bank', '  find the card number', '  ask about the fee',
      'Pasta recipe', '  with anchovies',
      'Old idea', '  Is the old idea still alive?',
      'Done thing',
      '@Cooking', '  Buy anchovies', '  Cook the pasta', '  ', // (a new pad's own blank line)
    ].join('\n'))
    expect(all()[id('Buy anchovies')]!.slot).toBe(inDays(2))
    expect(all()[id('Cook the pasta')]!.slot).toBe(inDays(2))
  })

  it('sets aside one whose line is gone since, and dismissing changes no line', async () => {
    await ready(s({ kind: 'archive', title: 'Let the idea go', lines: ['L4'] }), s({ kind: 'done', title: 'Done', lines: ['L5'] }))
    const row = all()[id('Old idea')]!
    usePad.setState({ all: { ...all(), [row.id]: { ...row, deletedAt: 'x', trashed: true } } })
    const before = all()
    expect(cmdSuggestApprove(0)).toBe(false)
    cmdSuggestDismiss(1)
    expect(all()).toBe(before)
    expect(useSuggest.getState().items.map((i) => i.state)).toEqual(['dismissed', 'dismissed'])
  })
})

describe('talking back', () => {
  it('sends the chat and the suggestions so far, and takes the new set with the settled ones kept', async () => {
    signIn()
    const { client, invoke } = server(
      { note: 'First.', suggestions: [s({ kind: 'done', title: 'Done', lines: ['L5'] }), s({ kind: 'archive', title: 'Let the idea go', lines: ['L4'] })] },
      { note: 'Fair, kept for later instead.', suggestions: [s({ kind: 'later', title: 'Idea next month', lines: ['L4'], day: inDays(30) })] },
      refused(429, { error: 'That is all for today.', left: 0 }),
    )
    await cmdSuggest(client)
    cmdSuggestApprove(0)
    await cmdSuggestSay(client, ' I still want the idea ')
    const body = invoke.mock.calls[1]![1].body as { said: unknown; last: { title: string; state: string }[]; lines: string }
    expect(body.said).toEqual([{ who: 'claude', text: 'First.' }, { who: 'me', text: 'I still want the idea' }])
    expect(body.last.map((l) => [l.title, l.state])).toEqual([['Done', 'approved'], ['Let the idea go', 'open']])
    expect(body.lines).toBe(invoke.mock.calls[0]![1].body.lines)
    const st = useSuggest.getState()
    expect(st.items.map((i) => [i.title, i.state])).toEqual([['Idea next month', 'open'], ['Done', 'approved']])
    expect(st.said).toEqual([{ who: 'claude', text: 'First.' }, { who: 'me', text: 'I still want the idea' }, { who: 'claude', text: 'Fair, kept for later instead.' }])
    // Turned away: what was said stays, and so do the suggestions.
    await cmdSuggestSay(client, 'and another thing')
    expect(useSuggest.getState()).toMatchObject({ status: 'ready', error: 'That is all for today.' })
    expect(useSuggest.getState().items.length).toBe(2)
    expect(useSuggest.getState().said.at(-1)).toEqual({ who: 'me', text: 'and another thing' })
  })
})

describe('the daily run', () => {
  it('asks once a day for the Inbox when the setting is on, and marks the answer new', async () => {
    const answer = { note: 'Morning.', suggestions: [s({ kind: 'done', title: 'Done', lines: ['L5'] })] }
    const { client, invoke } = server(answer, answer)
    signIn()
    expect(await cmdSuggestDaily(client)).toBe(false) // off
    setSuggestDaily(true)
    signIn(false)
    expect(await cmdSuggestDaily(client)).toBe(false) // no account
    signIn()
    expect(await cmdSuggestDaily(client)).toBe(true)
    expect(useSuggest.getState()).toMatchObject({ fresh: true, scope: 'Inbox', status: 'ready' })
    expect(await cmdSuggestDaily(client)).toBe(false) // already today
    expect(invoke).toHaveBeenCalledTimes(1)
    await mem.setMeta('suggest.day', inDays(-1))
    expect(await cmdSuggestDaily(client)).toBe(true)
    await loadSuggest()
    expect(useSuggest.getState().daily).toBe(true)
  })

  it('a run that fails leaves what was there', async () => {
    signIn()
    await cmdSuggest(server({ note: 'Kept.', suggestions: [s({ kind: 'done', title: 'Done', lines: ['L5'] })] }).client)
    setSuggestDaily(true)
    expect(await cmdSuggestDaily(server(new Error('offline')).client)).toBe(false)
    expect(useSuggest.getState()).toMatchObject({ status: 'ready', note: 'Kept.' })
  })
})
