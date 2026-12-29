import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cmdChatClear, cmdSuggestClear, loadPad, resetStore, useChat, usePad, type ChatEvent } from '@hissypad/state'
import { ChatDialog } from './Chat'

const signIn = (on: boolean) => usePad.setState({ session: on ? ({ user: { id: 'u1', email: 'me@example.test' } } as never) : null })
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const stream = (events: ChatEvent[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } })
const sug = (over: Record<string, unknown>) => ({ why: '', lines: [], pad: '', day: '', text: '', texts: [], ...over })
const field = () => screen.getByLabelText('Say something to Claude') as HTMLTextAreaElement

beforeEach(async () => {
  resetStore('Call the bank\nOld idea')
  await loadPad()
  useChat.setState({ messages: [], status: 'idle', looking: '', error: '', left: null })
  cmdChatClear()
  cmdSuggestClear()
  signIn(true)
})
afterEach(() => signIn(false))

it('sends what is typed with what is open, and draws the answer with each change under it', async () => {
  const invoke = vi.fn(async (_name: string, _opts: { body: Record<string, unknown> }) => ({
    data: stream([{ t: 'look', what: 'Read a pad: Inbox' }, { t: 'say', text: 'Archived the old one.' }, { t: 'did', what: 'Archived “Old idea”' }, { t: 'end', left: 4, changed: true }]), error: null,
  }))
  render(<ChatDialog where="inbox" onClose={() => {}} client={{ functions: { invoke } } as never} />)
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
  render(<ChatDialog where="inbox" onClose={() => {}} client={{ functions: { invoke } } as never} prepare={prepare} />)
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
  render(<ChatDialog where="inbox" onClose={() => {}} client={{ functions: { invoke } } as never} />)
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
  render(<ChatDialog where="inbox" onClose={() => {}} client={{ functions: { invoke } } as never} />)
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
