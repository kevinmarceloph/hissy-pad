import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cmdChatClear, cmdSuggestClear, loadPad, resetChatSettings, resetStore, useChat, usePad, useChatSettings, type ChatEvent } from '@hissypad/state'
import { ChatDialog } from './Chat'

const signIn = (on: boolean) => usePad.setState({ session: on ? ({ user: { id: 'u1', email: 'me@example.test' } } as never) : null })
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const stream = (events: ChatEvent[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } })
const sug = (over: Record<string, unknown>) => ({ why: '', lines: [], pad: '', day: '', text: '', texts: [], ...over })
// The function as the dialog asks it: a question about the settings is answered from `kept`
// (and saved there), anything else goes to `invoke`, which so counts messages only.
let kept: { guidelines: string; pads: Record<string, string> }
const asClient = (invoke: (...args: never[]) => unknown) => ({
  functions: {
    invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
      const asked = opts?.body?.settings
      if (asked === undefined) return (invoke as (n: string, o: unknown) => unknown)(name, opts)
      if (asked !== true) kept = { ...kept, ...(asked as object) }
      return { data: kept, error: null }
    },
  },
}) as never
const field = () => screen.getByLabelText('Say something to Claude') as HTMLTextAreaElement

beforeEach(async () => {
  resetStore('Call the bank\nOld idea')
  await loadPad()
  useChat.setState({ messages: [], status: 'idle', looking: '', error: '', left: null, granted: [] })
  kept = { guidelines: '', pads: {} }
  resetChatSettings()
  cmdChatClear()
  cmdSuggestClear()
  signIn(true)
})
afterEach(() => signIn(false))

it('sends what is typed with what is open, and draws the answer with each change under it', async () => {
  const invoke = vi.fn(async (_name: string, _opts: { body: Record<string, unknown> }) => ({
    data: stream([{ t: 'look', what: 'Read a pad: Inbox' }, { t: 'say', text: 'Archived the old one.' }, { t: 'did', what: 'Archived “Old idea”' }, { t: 'end', left: 4, changed: true }]), error: null,
  }))
  render(<ChatDialog where="inbox" onClose={() => {}} client={asClient(invoke)} />)
  await flush()
  expect(screen.getByText(/Ask Claude to tidy a pad/)).toBeTruthy()
  expect(invoke).not.toHaveBeenCalled()
  fireEvent.change(field(), { target: { value: 'Archive what is stale here' } })
  await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }) })
  await flush()
  expect(invoke.mock.calls[0]![0]).toBe('chat')
  expect(invoke.mock.calls[0]![1].body).toMatchObject({ text: 'Archive what is stale here', where: 'the Inbox', said: [], pictures: [] })
  expect(field().value).toBe('')
  expect(screen.getByText('Archive what is stale here')).toBeTruthy()
  expect(screen.getByText('Archived the old one.')).toBeTruthy()
  expect(screen.getByLabelText('What Claude changed').textContent).toBe('Archived “Old idea”')
  expect(screen.getByText(/4 messages left today/)).toBeTruthy()
})

it('sends a pasted screenshot with the message, once', async () => {
  const invoke = vi.fn(async (_name: string, _opts: { body: Record<string, unknown> }) => ({ data: stream([{ t: 'say', text: 'Logged it.' }, { t: 'end', left: 20, changed: false }]), error: null }))
  const prepare = vi.fn(async () => ({ picture: { type: 'image/png' as const, data: 'iVBORw0KGgo=' }, shown: 'data:image/png;base64,iVBORw0KGgo=' }))
  render(<ChatDialog where="inbox" onClose={() => {}} client={asClient(invoke)} prepare={prepare} />)
  await flush()
  const shot = new File(['x'], 'shot.png', { type: 'image/png' })
  await act(async () => { fireEvent.paste(field(), { clipboardData: { files: [shot] } }) })
  await flush()
  expect(screen.getByAltText('Picture 1')).toBeTruthy()
  // A picture alone can be sent.
  await act(async () => { fireEvent.click(screen.getByText('Send')) })
  await flush()
  expect(invoke.mock.calls[0]![1].body.pictures).toEqual([{ type: 'image/png', data: 'iVBORw0KGgo=' }])
  expect(screen.queryByLabelText('Pictures to send')).toBeNull()
  expect(screen.getByAltText('Picture 1 you sent')).toBeTruthy()
})

it('puts the words back when the server turns the message away', async () => {
  const refused = Object.assign(new Error('refused'), { context: { status: 402, json: async () => ({ error: 'Chatting with Claude is not part of your plan.' }) } })
  const invoke = vi.fn(async () => ({ data: null, error: refused }))
  render(<ChatDialog where="inbox" onClose={() => {}} client={asClient(invoke)} />)
  await flush()
  fireEvent.change(field(), { target: { value: 'Hello' } })
  await act(async () => { fireEvent.click(screen.getByText('Send')) })
  await flush()
  expect(screen.getByText('Chatting with Claude is not part of your plan.')).toBeTruthy()
  expect(field().value).toBe('Hello')
  expect(useChat.getState().messages).toEqual([])
})

it('has Claude start: Suggest lists what it suggests, to approve, dismiss or talk over', async () => {
  const invoke = vi.fn(async (name: string) => (name === 'suggest'
    ? { data: { note: 'Two loose ends.', left: 5, suggestions: [sug({ kind: 'archive', title: 'Let the old idea go', lines: ['L2'] })] }, error: null }
    : { data: stream([{ t: 'end', left: 1, changed: false }]), error: null }))
  render(<ChatDialog where="inbox" onClose={() => {}} client={asClient(invoke)} />)
  await flush()
  await act(async () => { fireEvent.click(screen.getByText('Suggest')) })
  await flush()
  expect(invoke.mock.calls[0]![0]).toBe('suggest')
  expect(screen.getByText('Two loose ends.')).toBeTruthy()
  expect(screen.getByLabelText('Approve: Let the old idea go')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Talk it over: Let the old idea go'))
  expect(field().value).toBe('About your suggestion “Let the old idea go”: ')
})

it('asks for an account and offers no field without one', async () => {
  signIn(false)
  render(<ChatDialog where="inbox" onClose={() => {}} client={null} />)
  await flush()
  expect(screen.getByText(/Sign in to chat with Claude/)).toBeTruthy()
  expect(screen.queryByLabelText('Say something to Claude')).toBeNull()
})

it('keeps guidelines for the account, and Claude\'s own change to them shows', async () => {
  kept = { guidelines: 'Short lines', pads: {} }
  const invoke = vi.fn(async (_name: string, _opts: { body: Record<string, unknown> }) => {
    kept = { ...kept, guidelines: 'Short lines\nLeads go in Job hunt' } // as update_guidelines would
    return { data: stream([{ t: 'say', text: 'Noted.' }, { t: 'did', what: 'Updated the guidelines' }, { t: 'end', left: 9, changed: false, guided: true }]), error: null }
  })
  render(<ChatDialog where="inbox" onClose={() => {}} client={asClient(invoke)} />)
  await flush()
  const box = screen.getByLabelText('Guidelines for Claude') as HTMLTextAreaElement
  expect(box.value).toBe('Short lines')
  const save = screen.getByRole('button', { name: 'Save guidelines', hidden: true }) as HTMLButtonElement
  expect(save.disabled).toBe(true)
  fireEvent.change(box, { target: { value: 'Short lines, no full stops' } })
  await act(async () => { fireEvent.click(save) })
  await flush()
  expect(kept.guidelines).toBe('Short lines, no full stops')
  expect(invoke).not.toHaveBeenCalled()
  fireEvent.change(field(), { target: { value: 'From now on leads go in Job hunt' } })
  await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }) })
  await flush()
  await flush()
  expect((screen.getByLabelText('Guidelines for Claude') as HTMLTextAreaElement).value).toBe('Short lines\nLeads go in Job hunt')
})

it('sets which pads Claude reads, and answers its ask to read one', async () => {
  const invoke = vi.fn(async (_name: string, _opts: { body: Record<string, unknown> }) => ({
    data: stream(invoke.mock.calls.length === 1
      ? [{ t: 'say', text: 'I need your Inbox for that.' }, { t: 'ask', key: 'inbox', name: 'Inbox' }, { t: 'end', left: 9, changed: false }]
      : [{ t: 'say', text: 'Thanks.' }, { t: 'end', left: 8, changed: false }]),
    error: null,
  }))
  render(<ChatDialog where="inbox" onClose={() => {}} client={asClient(invoke)} />)
  await flush()
  const pick = screen.getByLabelText('Whether Claude reads Inbox') as HTMLSelectElement
  expect(pick.value).toBe('auto')
  await act(async () => { fireEvent.change(pick, { target: { value: 'ask' } }) })
  await flush()
  expect(kept.pads).toEqual({ inbox: 'ask' })
  expect(useChatSettings.getState().pads).toEqual({ inbox: 'ask' })
  fireEvent.change(field(), { target: { value: 'What is loose?' } })
  await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }) })
  await flush()
  expect(invoke.mock.calls[0]![1].body.granted).toEqual([])
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Allow' })) })
  await flush()
  expect(invoke.mock.calls[1]![1].body).toMatchObject({ text: 'Yes, you can read Inbox.', granted: ['inbox'] })
  // Answered: the question stays in the conversation, without its buttons.
  expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
  // Never: Suggest does not send the pad either.
  await act(async () => { fireEvent.change(screen.getByLabelText('Whether Claude reads Inbox'), { target: { value: 'never' } }) })
  await flush()
  expect((screen.getByRole('button', { name: 'Suggest' }) as HTMLButtonElement).disabled).toBe(true)
  expect(useChat.getState().granted).toEqual([])
})
