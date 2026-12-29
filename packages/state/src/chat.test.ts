import { resetStore } from './testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPad, usePad } from './store'
import {
  chatPadMode, chatSaid, cmdChatAnswerAsk, cmdChatClear, cmdChatGuidelines, cmdChatPadMode, cmdChatSend, CHAT_SIGN_IN, loadChat, loadChatSettings, resetChatSettings, useChat, useChatSettings,
  type ChatEvent, type ChatMessage,
} from './chat'

const signIn = (on = true) => usePad.setState({ session: on ? ({ user: { id: 'u1' } } as never) : null })
// The function's answer: a stream of events, cut into pieces wherever `cut` says, as a
// network would cut it.
const stream = (events: ChatEvent[], cut = 17): Response => {
  const wire = new TextEncoder().encode(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''))
  const body = new ReadableStream<Uint8Array>({
    start(out) {
      for (let at = 0; at < wire.length; at += cut) out.enqueue(wire.slice(at, at + cut))
      out.close()
    },
  })
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
}
// A stand-in for the function: answers each message with the next of `answers`.
const server = (...answers: (Response | Error)[]) => {
  const invoke = vi.fn(async (_name: string, _opts: { body: Record<string, unknown> }) => {
    const next = answers.shift()
    return next instanceof Error ? { data: null, error: next } : { data: next, error: null }
  })
  return { client: { functions: { invoke } } as never, invoke }
}
const refused = (status: number, body: unknown) => Object.assign(new Error('refused'), { context: { status, json: async () => body } })
const messages = () => useChat.getState().messages

let mem: ReturnType<typeof resetStore>
let synced: string[]
const sync = async () => { synced.push(useChat.getState().status) }
beforeEach(async () => {
  mem = resetStore('Call the bank')
  await loadPad()
  useChat.setState({ messages: [], status: 'idle', looking: '', error: '', left: null, granted: [] })
  resetChatSettings()
  synced = []
  signIn()
})

describe('saying something to Claude', () => {
  it('needs an account, and sends nothing without one', async () => {
    signIn(false)
    const { client, invoke } = server()
    expect(await cmdChatSend(client, 'hello', [], '', [], sync)).toBe(false)
    expect(useChat.getState().error).toBe(CHAT_SIGN_IN)
    expect(invoke).not.toHaveBeenCalled()
    expect(messages()).toEqual([])
  })

  it('sends this device\'s changes first, then the words, what is on screen and what was said before', async () => {
    useChat.setState({ messages: [{ who: 'me', text: 'Earlier', saw: 1 }, { who: 'claude', text: 'An answer', did: ['Moved 2 lines to Work'] }] })
    const { client, invoke } = server(stream([{ t: 'say', text: 'Sure.' }, { t: 'end', left: 20, changed: false }]))
    expect(await cmdChatSend(client, '  Tidy this pad  ', [], 'the pad Job hunt', [], sync)).toBe(true)
    expect(invoke.mock.calls[0]![0]).toBe('chat')
    expect(invoke.mock.calls[0]![1].body).toEqual({
      said: [{ who: 'me', text: 'Earlier', saw: 1 }, { who: 'claude', text: 'An answer' }],
      text: 'Tidy this pad', pictures: [], where: 'the pad Job hunt', granted: [],
    })
    // Once, before the message: nothing was changed, so nothing is pulled after.
    expect(synced).toEqual(['sending'])
  })

  it('builds the answer as it arrives: the words, what is being read, each change', async () => {
    const { client } = server(stream([
      { t: 'look', what: 'Read a pad: Job hunt' }, { t: 'say', text: 'I moved the Hubstaff ' }, { t: 'say', text: 'leads out.' },
      { t: 'did', what: 'Moved 3 lines to Archive ideas' }, { t: 'did', what: 'Archived “Hubstaff Talent profile”' }, { t: 'end', left: 11, changed: true },
    ]))
    await cmdChatSend(client, 'Clean up Hubstaff', [], '', [], sync)
    expect(messages()).toEqual([
      { who: 'me', text: 'Clean up Hubstaff' },
      { who: 'claude', text: 'I moved the Hubstaff leads out.', did: ['Moved 3 lines to Archive ideas', 'Archived “Hubstaff Talent profile”'] },
    ])
    expect(useChat.getState()).toMatchObject({ status: 'idle', looking: '', left: 11, error: '' })
    // What Claude changed is on the server: it is pulled once the answer is whole.
    expect(synced).toEqual(['sending', 'idle'])
  })

  it('sends a picture once, with its message, and keeps only that there was one', async () => {
    const picture = { type: 'image/png' as const, data: 'iVBORw0KGgo=' }
    const { client, invoke } = server(stream([{ t: 'say', text: 'Logged.' }, { t: 'end', left: 5, changed: true }]), stream([{ t: 'say', text: 'Yes.' }, { t: 'end', left: 4, changed: false }]))
    await cmdChatSend(client, 'Log this for 3pm', [picture], '', ['blob:shot'], sync)
    expect(invoke.mock.calls[0]![1].body.pictures).toEqual([picture])
    expect(messages()[0]).toEqual({ who: 'me', text: 'Log this for 3pm', saw: 1, shown: ['blob:shot'] })
    await cmdChatSend(client, 'Did it work?', [], '', [], sync)
    expect(invoke.mock.calls[1]![1].body).toMatchObject({ pictures: [], said: [{ who: 'me', text: 'Log this for 3pm', saw: 1 }, { who: 'claude', text: 'Logged.' }] })
    // Kept on the device with no picture in it.
    const kept = JSON.parse((await mem.getMeta('chat'))!) as ChatMessage[]
    expect(kept[0]).toEqual({ who: 'me', text: 'Log this for 3pm', saw: 1 })
  })

  it('takes a message back when the server turns it away, with the server\'s words', async () => {
    const { client } = server(refused(429, { error: 'That is all the messages for today. There will be more tomorrow.', left: 0 }))
    expect(await cmdChatSend(client, 'One more', [], '', [], sync)).toBe(false)
    expect(messages()).toEqual([])
    expect(useChat.getState()).toMatchObject({ status: 'idle', left: 0, error: 'That is all the messages for today. There will be more tomorrow.' })
  })

  it('says so when Claude could not answer, and still pulls what it had changed', async () => {
    const { client } = server(stream([{ t: 'did', what: 'Archived 2 lines' }, { t: 'fail', error: 'Claude could not answer just now. Try again in a moment.', left: 7 }, { t: 'end', left: 7, changed: true }]))
    await cmdChatSend(client, 'Go', [], '', [], sync)
    expect(messages()[1]).toEqual({ who: 'claude', text: '', did: ['Archived 2 lines'], failed: 'Claude could not answer just now. Try again in a moment.' })
    expect(synced).toEqual(['sending', 'idle'])
    // An answer with no words is not replayed as something Claude said.
    expect(chatSaid(messages())).toEqual([{ who: 'me', text: 'Go' }])
  })

  it('says an answer was cut off when the stream ends without its end', async () => {
    const { client } = server(stream([{ t: 'say', text: 'Half an ans' }]))
    await cmdChatSend(client, 'Go', [], '', [], sync)
    expect(messages()[1]!.text).toBe('Half an ans')
    expect(messages()[1]!.failed).toMatch(/cut off/)
    expect(useChat.getState().status).toBe('idle')
  })

  it('sends one message at a time', async () => {
    let release = () => {}
    const slow = { functions: { invoke: vi.fn(() => new Promise((done) => { release = () => done({ data: stream([{ t: 'end', left: 1, changed: false }]), error: null }) })) } } as never
    const first = cmdChatSend(slow, 'One', [], '', [], sync)
    await Promise.resolve()
    expect(await cmdChatSend(slow, 'Two', [], '', [], sync)).toBe(false)
    await vi.waitFor(() => expect((slow as { functions: { invoke: ReturnType<typeof vi.fn> } }).functions.invoke).toHaveBeenCalled())
    release()
    await first
    expect(messages().map((m) => m.text)).toEqual(['One', ''])
  })
})

describe('the conversation on the device', () => {
  it('is read back as it was kept, and forgotten when it is cleared', async () => {
    const { client } = server(stream([{ t: 'say', text: 'Hello.' }, { t: 'did', what: 'Added “Milk” to Inbox' }, { t: 'end', left: 3, changed: true }]))
    await cmdChatSend(client, 'Hi', [], '', [], sync)
    const was = messages()
    useChat.setState({ messages: [] })
    await loadChat()
    expect(messages()).toEqual(was)
    cmdChatClear()
    expect(messages()).toEqual([])
    await vi.waitFor(async () => expect(await mem.getMeta('chat')).toBeFalsy())
    expect(useChat.getState().left).toBe(3)
  })

  it('reads a bad value as nothing kept', async () => {
    await mem.setMeta('chat', '{"who":')
    await loadChat()
    expect(messages()).toEqual([])
    await mem.setMeta('chat', JSON.stringify([{ who: 'me', text: 'ok' }, { who: 'other', text: 'x' }, null, { who: 'claude', text: 'fine', did: ['A', 3] }]))
    await loadChat()
    expect(messages()).toEqual([{ who: 'me', text: 'ok' }, { who: 'claude', text: 'fine', did: ['A'] }])
  })
})

describe('the account\'s settings for the chat', () => {
  // The function's settings half: reads and saves what it is asked.
  const settingsServer = (kept: { guidelines: string; pads: Record<string, string> }) => {
    const invoke = vi.fn(async (_name: string, opts: { body: Record<string, unknown> }) => {
      const asked = opts.body.settings
      if (asked !== undefined && asked !== true) Object.assign(kept, asked)
      return asked === undefined ? { data: stream([{ t: 'ask', key: 'p1', name: 'Journal' }, { t: 'end', left: 3, changed: false }]), error: null } : { data: { ...kept }, error: null }
    })
    return { client: { functions: { invoke } } as never, invoke, kept }
  }

  it('reads them once, and saves the guidelines and a pad\'s mode', async () => {
    const { client, invoke, kept } = settingsServer({ guidelines: 'Short lines', pads: { p1: 'ask' } })
    await loadChatSettings(client)
    await loadChatSettings(client)
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(useChatSettings.getState()).toMatchObject({ guidelines: 'Short lines', pads: { p1: 'ask' }, status: 'ready' })
    expect(await cmdChatGuidelines(client, '  No full stops  ')).toBe(true)
    expect(kept.guidelines).toBe('No full stops')
    expect(await cmdChatPadMode(client, null, 'never')).toBe(true)
    expect(kept.pads).toEqual({ p1: 'ask', inbox: 'never' })
    expect(await cmdChatPadMode(client, 'p1', 'auto')).toBe(true)
    expect(kept.pads).toEqual({ inbox: 'never' })
    expect(chatPadMode(useChatSettings.getState().pads, null)).toBe('never')
    expect(chatPadMode(useChatSettings.getState().pads, 'p1')).toBe('auto')
  })

  it('says so when the server cannot be reached, and asks nothing signed out', async () => {
    const down = { functions: { invoke: vi.fn(async () => ({ data: null, error: new Error('down') })) } } as never
    await loadChatSettings(down)
    expect(useChatSettings.getState().status).toBe('failed')
    expect(await cmdChatGuidelines(down, 'x')).toBe(false)
    expect(useChatSettings.getState().error).not.toBe('')
    signIn(false)
    const { client, invoke } = settingsServer({ guidelines: '', pads: {} })
    resetChatSettings()
    await loadChatSettings(client)
    expect(invoke).not.toHaveBeenCalled()
  })

  it('opens a pad Claude asked for until the chat is cleared, and closes it when its mode changes', async () => {
    const { client, invoke } = settingsServer({ guidelines: '', pads: { p1: 'ask' } })
    await cmdChatSend(client, 'What did I write this week?', [], '', [], sync)
    const last = messages()[messages().length - 1]!
    expect(last.asks).toEqual([{ key: 'p1', name: 'Journal' }])
    expect(await cmdChatAnswerAsk(client, last.asks![0]!, false, '', sync)).toBe(true)
    expect(useChat.getState().granted).toEqual([])
    expect(invoke.mock.calls[1]![1].body).toMatchObject({ text: 'Not now: leave Journal closed.', granted: [] })
    await cmdChatAnswerAsk(client, last.asks![0]!, true, '', sync)
    expect(invoke.mock.calls[2]![1].body).toMatchObject({ text: 'Yes, you can read Journal.', granted: ['p1'] })
    // Kept with the conversation on the device.
    useChat.setState({ messages: [], granted: [] })
    await loadChat()
    expect(useChat.getState().granted).toEqual(['p1'])
    await cmdChatPadMode(client, 'p1', 'never')
    expect(useChat.getState().granted).toEqual([])
    await cmdChatAnswerAsk(client, last.asks![0]!, true, '', sync)
    cmdChatClear()
    expect(useChat.getState().granted).toEqual([])
  })
})
