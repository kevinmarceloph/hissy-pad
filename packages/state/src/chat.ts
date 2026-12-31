// The chat (PLAN.md, "The chat"): the person talks with Claude about their lines, with
// pictures when they have one to show, and Claude reads and changes the lines itself.
//
// Unlike suggestions (suggest.ts), where the device writes an outline and makes every edit,
// here the server does the reading and the writing: the `chat` function runs Claude with
// the connector's tools over the account's rows (supabase/functions/chat; its shape.ts has
// the wire's shapes, repeated here and held together by apps/web/src/chat.test.ts). So this
// device sends what it has not sent before a message goes out, and pulls when Claude has
// changed something: a change of Claude's reaches the screen as a sync does, and is not a
// step of this device's undo.
//
// The conversation is kept on the device (its meta), never synced, and sent again with each
// message: the server keeps none of it. A picture is sent once, with its message.
import { create } from 'zustand'
import type { SupabaseClient } from '@supabase/supabase-js'
import { archiveShown, doingShown, everythingShown, getLocalStore, inSortMode, laterShown, slotWords, todayShown, usePad } from './store'
import { padName } from './pads'
import { sortScopeName } from './sort'
import { refresh } from './sync'
import { blocked } from './floor'
import { reportError } from './report'

// ---- the wire (supabase/functions/chat/shape.ts) ------------------------------------------

export const CHAT_MAX_SAID = 8_000
export const CHAT_MAX_TURNS = 40
export const CHAT_MAX_PICTURES = 4
export const CHAT_MAX_PICTURE = 5_000_000 // characters of base64
export const CHAT_PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export type ChatPictureType = typeof CHAT_PICTURE_TYPES[number]
export interface ChatPicture { type: ChatPictureType; data: string }

export type ChatEvent =
  | { t: 'say'; text: string }
  | { t: 'look'; what: string }
  | { t: 'did'; what: string }
  | { t: 'ask'; key: string; name: string }
  | { t: 'end'; left: number; changed: boolean; guided?: boolean }
  | { t: 'fail'; error: string; left?: number }

// One event off the stream, or null for anything else: read by key, so a server that says
// more than this build knows is not an error.
export function readChatEvent(line: string): ChatEvent | null {
  if (!line.startsWith('data:')) return null
  let v: unknown
  try { v = JSON.parse(line.slice(5)) } catch { return null }
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  const s = (k: string) => (typeof o[k] === 'string' ? o[k] as string : '')
  switch (o.t) {
    case 'say': return s('text') ? { t: 'say', text: s('text') } : null
    case 'look': return s('what') ? { t: 'look', what: s('what') } : null
    case 'did': return s('what') ? { t: 'did', what: s('what') } : null
    case 'ask': return s('key') && s('name') ? { t: 'ask', key: s('key'), name: s('name') } : null
    case 'end': return { t: 'end', left: typeof o.left === 'number' ? o.left : -1, changed: o.changed === true, ...(o.guided === true ? { guided: true } : {}) }
    case 'fail': return { t: 'fail', error: s('error') || NO_ANSWER, ...(typeof o.left === 'number' ? { left: o.left } : {}) }
    default: return null
  }
}

// ---- the conversation ---------------------------------------------------------------------

export interface ChatMessage {
  who: 'me' | 'claude'
  text: string
  saw?: number        // me: how many pictures went with it
  shown?: string[]    // me: those pictures, to draw (this session only, never kept)
  did?: string[]      // claude: the changes it made, as the server said each
  failed?: string     // claude: why the answer stopped short
  asks?: ChatPadAsk[] // claude: the pads it asked to read (the last message's are answered with Allow or Not now)
}
export interface ChatPadAsk { key: string; name: string }

export interface ChatStore {
  messages: ChatMessage[]
  status: 'idle' | 'sending'
  looking: string       // what Claude is reading just now
  error: string         // why the last message did not go out
  left: number | null   // messages left today, as the server last said
  granted: string[]     // the pads kept for asking that were opened in this conversation
}

const EMPTY: ChatStore = { messages: [], status: 'idle', looking: '', error: '', left: null, granted: [] }
export const useChat = create<ChatStore>(() => ({ ...EMPTY }))

const KEY = 'chat'
const GRANTED_KEY = 'chat.granted'
const KEPT = 80 // messages kept on the device

function keep() {
  const kept = useChat.getState().messages.slice(-KEPT).map(({ shown: _shown, ...m }) => m)
  void getLocalStore().setMeta(KEY, kept.length ? JSON.stringify(kept) : '').catch(() => {})
  const { granted } = useChat.getState()
  void getLocalStore().setMeta(GRANTED_KEY, granted.length ? JSON.stringify(granted) : '').catch(() => {})
}

// What this device kept of the conversation.
export async function loadChat(): Promise<void> {
  const raw = await getLocalStore().getMeta(KEY).catch(() => null)
  let messages: ChatMessage[] = []
  try {
    const v = raw ? JSON.parse(raw) as unknown : null
    if (Array.isArray(v)) {
      messages = v.flatMap((m): ChatMessage[] => {
        const o = m as Partial<ChatMessage> | null
        if (!o || (o.who !== 'me' && o.who !== 'claude') || typeof o.text !== 'string') return []
        return [{
          who: o.who, text: o.text,
          ...(typeof o.saw === 'number' && o.saw > 0 ? { saw: o.saw } : {}),
          ...(Array.isArray(o.did) ? { did: o.did.filter((d): d is string => typeof d === 'string') } : {}),
          ...(typeof o.failed === 'string' ? { failed: o.failed } : {}),
          ...(Array.isArray(o.asks) ? { asks: o.asks.filter((a): a is ChatPadAsk => typeof a?.key === 'string' && typeof a?.name === 'string') } : {}),
        }]
      })
    }
  } catch { /* a bad value reads as nothing kept */ }
  // (A message sent while this was read is not written over.)
  if (useChat.getState().messages.length !== 0 || useChat.getState().status !== 'idle') return
  let granted: string[] = []
  try {
    const g = JSON.parse((await getLocalStore().getMeta(GRANTED_KEY).catch(() => null)) || '[]') as unknown
    if (Array.isArray(g)) granted = g.filter((k): k is string => typeof k === 'string')
  } catch { /* nothing was opened */ }
  if (useChat.getState().messages.length === 0 && useChat.getState().status === 'idle') useChat.setState({ messages, granted: messages.length ? granted : [] })
}

// Start over: the conversation is forgotten here, which is the only place it was.
export function cmdChatClear() {
  if (useChat.getState().status === 'sending') return
  useChat.setState({ ...EMPTY, left: useChat.getState().left })
  keep()
}

// What is sent as "said before": the words, and how many pictures a message had. An answer
// that never came (a failure with no words) is left out, and so is the message it was for
// when that one is sent again.
export function chatSaid(messages: readonly ChatMessage[]): { who: 'me' | 'claude'; text: string; saw?: number }[] {
  return messages
    .filter((m) => m.text.trim() !== '' || (m.who === 'me' && (m.saw ?? 0) > 0))
    .map((m) => ({ who: m.who, text: m.text.slice(0, CHAT_MAX_SAID), ...(m.who === 'me' && m.saw ? { saw: m.saw } : {}) }))
    .slice(-CHAT_MAX_TURNS)
}

// What the person has open, in words Claude reads, so "this pad" and "these" mean something.
// The store's view, whatever screen is over it: from Settings it is what was last open.
export function chatWhere(): string {
  const s = usePad.getState()
  if (inSortMode()) return `Sort, going through ${sortScopeName()}`
  if (archiveShown(s)) return 'the Archive'
  if (everythingShown(s)) return 'All Items, every pad on one screen'
  if (doingShown(s)) return 'Focus, the lines being done'
  if (laterShown(s)) return s.laterPart === 'future' ? 'Future, the lines given to a later day' : 'Remind, the lines with a reminder'
  if (todayShown(s)) return 'Today'
  if (s.slotId !== null) return `the hour ${slotWords(s.slotId)}, in Hours`
  if (s.dayId !== null) return 'Today'
  return s.padId === null ? 'the Inbox' : `the pad ${padName(s.all, s.padId)}`
}

// ---- sending ------------------------------------------------------------------------------

type Client = Pick<SupabaseClient, 'functions'>

export const CHAT_SIGN_IN = 'Sign in to chat with Claude: it reads your lines through your account.'
export const CHAT_NOT_IN_PLAN = 'Chatting with Claude is not part of your plan.'
const OFFLINE = 'Could not reach Claude. Are you online?'
const NO_ANSWER = 'Claude could not answer just now. Try again in a moment.'
const CUT_OFF = 'The answer was cut off. What Claude had changed by then is in your pads.'

// The function's own words when it turned the message away (a cap, the plan, not set up).
async function refusal(error: unknown): Promise<{ error: string; left?: number } | null> {
  const res = (error as { context?: unknown } | null)?.context
  if (!res || typeof (res as Response).json !== 'function') return null
  try {
    const body = await (res as Response).json() as { error?: unknown; left?: unknown }
    return typeof body?.error === 'string' ? { error: body.error, ...(typeof body.left === 'number' ? { left: body.left } : {}) } : null
  } catch { return null }
}

// The answer's events, one at a time, as the stream brings them.
async function* events(res: Response): AsyncGenerator<ChatEvent> {
  if (!res.body) return
  const reader = res.body.getReader()
  const text = new TextDecoder()
  let held = ''
  for (;;) {
    const { done, value } = await reader.read()
    held += done ? text.decode() : text.decode(value, { stream: true })
    const lines = held.split('\n')
    held = done ? '' : lines.pop() ?? ''
    for (const line of lines) {
      const e = readChatEvent(line.trim())
      if (e) yield e
    }
    if (done) return
  }
}

// Changes the last message (Claude's, while it answers).
const answer = (change: (m: ChatMessage) => ChatMessage) => {
  const { messages } = useChat.getState()
  const last = messages[messages.length - 1]
  if (last?.who === 'claude') useChat.setState({ messages: [...messages.slice(0, -1), change(last)] })
}

// Say something to Claude, with pictures or none. `where` is what is on screen, in words
// ("the pad Job hunt"), so "this pad" means something. `shown` are the pictures as the
// screen draws them. Answers whether the message went out.
export async function cmdChatSend(
  client: Client | null, text: string, pictures: readonly ChatPicture[] = [], where = '', shown: readonly string[] = [],
  sync: () => Promise<void> = refresh,
): Promise<boolean> {
  const s = useChat.getState()
  const words = text.trim().slice(0, CHAT_MAX_SAID)
  if (s.status === 'sending' || (!words && pictures.length === 0) || blocked()) return false
  if (!client || usePad.getState().session === null) {
    useChat.setState({ error: CHAT_SIGN_IN })
    return false
  }
  const said = chatSaid(s.messages)
  const mine: ChatMessage = { who: 'me', text: words, ...(pictures.length ? { saw: pictures.length, shown: [...shown] } : {}) }
  useChat.setState({ status: 'sending', error: '', looking: '', messages: [...s.messages, mine, { who: 'claude', text: '' }] })
  let changed = false
  let ended = false
  let guided = false
  try {
    // Claude reads the server's rows: what this device has not sent yet goes first.
    await sync().catch(() => {})
    const { data, error } = await client.functions.invoke('chat', {
      method: 'POST',
      body: { said, text: words, pictures, where, granted: useChat.getState().granted },
    })
    if (error || !(data instanceof Response)) {
      const why = (error ? await refusal(error) : null) ?? { error: OFFLINE }
      // Nothing was said back: the message is taken out again, for its words to be sent again.
      useChat.setState({ status: 'idle', error: why.error, messages: s.messages, ...(why.left !== undefined ? { left: why.left } : {}) })
      return false
    }
    for await (const e of events(data)) {
      if (e.t === 'say') {
        useChat.setState({ looking: '' })
        answer((m) => ({ ...m, text: m.text + e.text }))
      } else if (e.t === 'look') useChat.setState({ looking: e.what })
      else if (e.t === 'did') {
        changed = true
        answer((m) => ({ ...m, did: [...(m.did ?? []), e.what] }))
      } else if (e.t === 'ask') {
        answer((m) => ((m.asks ?? []).some((a) => a.key === e.key) ? m : { ...m, asks: [...(m.asks ?? []), { key: e.key, name: e.name }] }))
      } else if (e.t === 'fail') {
        ended = true
        answer((m) => ({ ...m, failed: e.error }))
        if (e.left !== undefined) useChat.setState({ left: e.left })
      } else {
        ended = true
        changed = changed || e.changed
        guided = e.guided === true
        if (e.left >= 0) useChat.setState({ left: e.left })
      }
    }
    if (!ended) answer((m) => ({ ...m, failed: CUT_OFF }))
  } catch (e) {
    reportError(e, 'chat')
    answer((m) => ({ ...m, failed: m.text || m.did?.length ? CUT_OFF : OFFLINE }))
  }
  useChat.setState({ status: 'idle', looking: '' })
  keep()
  // What Claude changed is on the server: bring it here.
  if (changed) await sync().catch(() => {})
  // Claude rewrote the guidelines: read them as they are now.
  if (guided) await loadChatSettings(client, true)
  return true
}

// The person's answer to Claude's ask to read a pad (the buttons under its message). A yes
// opens the pad for the rest of this conversation: New chat closes it again.
export function cmdChatAnswerAsk(client: Client | null, pad: ChatPadAsk, allow: boolean, where = '', sync: () => Promise<void> = refresh): Promise<boolean> {
  const s = useChat.getState()
  if (s.status === 'sending') return Promise.resolve(false)
  if (allow && !s.granted.includes(pad.key)) useChat.setState({ granted: [...s.granted, pad.key] })
  return cmdChatSend(client, allow ? `Yes, you can read ${pad.name}.` : `Not now: leave ${pad.name} closed.`, [], where, [], sync)
}

// ---- the account's settings for the chat ---------------------------------------------------
//
// Kept on the server with the account (chat_settings), read and saved through the chat
// function: the guidelines, which Claude reads with every message and can rewrite when
// asked, and which pads Claude reads. The function's shape.ts has the rules; the limits are
// repeated here.

export const CHAT_MAX_GUIDELINES = 4_000
export const CHAT_PAD_MODES = ['auto', 'ask', 'never'] as const
export type ChatPadMode = typeof CHAT_PAD_MODES[number]
export const CHAT_PAD_MODE_NAMES: Record<ChatPadMode, string> = { auto: 'Read', ask: 'Ask first', never: 'Never' }
export const CHAT_INBOX_KEY = 'inbox'
// A pad's key in the settings: its row id, or the Inbox's word.
export const chatPadKey = (padId: string | null): string => padId ?? CHAT_INBOX_KEY

export interface ChatSettingsStore {
  guidelines: string
  pads: Record<string, 'ask' | 'never'>
  status: 'unread' | 'reading' | 'ready' | 'failed'
  saving: boolean
  error: string
}
const NO_SETTINGS: ChatSettingsStore = { guidelines: '', pads: {}, status: 'unread', saving: false, error: '' }
export const useChatSettings = create<ChatSettingsStore>(() => ({ ...NO_SETTINGS }))
export const resetChatSettings = () => useChatSettings.setState({ ...NO_SETTINGS })
export const chatPadMode = (pads: Record<string, 'ask' | 'never'>, padId: string | null): ChatPadMode => pads[chatPadKey(padId)] ?? 'auto'

const SETTINGS_FAILED = 'Could not reach the server for the chat\'s settings.'
function readSettings(v: unknown): Pick<ChatSettingsStore, 'guidelines' | 'pads'> | null {
  if (typeof v !== 'object' || v === null) return null
  const o = v as { guidelines?: unknown; pads?: unknown }
  if (typeof o.guidelines !== 'string') return null
  const pads: Record<string, 'ask' | 'never'> = {}
  if (typeof o.pads === 'object' && o.pads !== null) for (const [k, m] of Object.entries(o.pads)) if (m === 'ask' || m === 'never') pads[k] = m
  return { guidelines: o.guidelines, pads }
}
async function askSettings(client: Client, settings: true | { guidelines?: string; pads?: Record<string, 'ask' | 'never'> }) {
  const { data, error } = await client.functions.invoke('chat', { method: 'POST', body: { settings } })
  if (error) return { error: (await refusal(error))?.error ?? SETTINGS_FAILED }
  return readSettings(data) ?? { error: SETTINGS_FAILED }
}

// Reads the settings once a session of the app, or again when `again`.
export async function loadChatSettings(client: Client | null, again = false): Promise<void> {
  const s = useChatSettings.getState()
  if (!client || usePad.getState().session === null || s.status === 'reading' || (s.status === 'ready' && !again)) return
  useChatSettings.setState({ status: 'reading', error: '' })
  const got = await askSettings(client, true).catch(() => ({ error: SETTINGS_FAILED }))
  if ('error' in got) useChatSettings.setState({ status: s.status === 'ready' ? 'ready' : 'failed', error: got.error })
  else useChatSettings.setState({ ...got, status: 'ready', error: '' })
}

async function saveSettings(client: Client | null, change: { guidelines?: string; pads?: Record<string, 'ask' | 'never'> }): Promise<boolean> {
  if (!client || usePad.getState().session === null) return false
  useChatSettings.setState({ saving: true, error: '' })
  const got = await askSettings(client, change).catch(() => ({ error: SETTINGS_FAILED }))
  if ('error' in got) {
    useChatSettings.setState({ saving: false, error: got.error })
    return false
  }
  useChatSettings.setState({ ...got, status: 'ready', saving: false, error: '' })
  return true
}

export const cmdChatGuidelines = (client: Client | null, text: string) => saveSettings(client, { guidelines: text.trim().slice(0, CHAT_MAX_GUIDELINES) })

// Whether Claude reads a pad: at once, only after asking, or never. A pad that stops being
// read at once is closed for this conversation too.
export function cmdChatPadMode(client: Client | null, padId: string | null, mode: ChatPadMode): Promise<boolean> {
  const key = chatPadKey(padId)
  const pads = { ...useChatSettings.getState().pads }
  if (mode === 'auto') delete pads[key]
  else pads[key] = mode
  if (mode !== 'auto') {
    useChat.setState({ granted: useChat.getState().granted.filter((g) => g !== key) })
    keep()
  }
  return saveSettings(client, { pads })
}
