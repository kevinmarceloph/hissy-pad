import { useEffect, useRef, useState } from 'react'
import {
  chatPadMode, chatWhere, cmdChatAnswerAsk, cmdChatClear, cmdChatGuidelines, cmdChatPadMode, cmdChatSend, cmdSuggest, cmdSuggestClear, loadChat, loadChatSettings, loadSuggest,
  setSuggestDaily, suggestOutline, suggestSeen, suggestSource, tabList,
  CHAT_MAX_GUIDELINES, CHAT_MAX_PICTURES, CHAT_MAX_SAID, CHAT_PAD_MODE_NAMES, CHAT_PAD_MODES, useChat, useChatSettings, usePad, useSuggest,
  type ChatMessage, type ChatPadAsk, type ChatPadMode, type SuggestItem,
} from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../platform/supabase'
import { isMacApp } from '../platform/os'
import { preparePicture, type Prepared } from '../platform/pictures'
import { Card } from './Suggest'

// The chat (packages/state/src/chat.ts; PLAN.md, "The chat"): the person talks with Claude
// about their lines, shows it a screenshot when they have one, and Claude reads the pads and
// changes them when asked, each change listed under its answer. Suggestions (app/Suggest.tsx)
// are how Claude starts one: the Suggest button asks it to read the loose lines, as before,
// and each suggestion can be approved, dismissed or talked over. The top bar mounts this in
// place of the suggestions' own dialog for an account whose plan has the chat.
//
// Two things are the account's and kept on the server (state/chat.ts, useChatSettings):
// the guidelines, which Claude reads with every message and can rewrite when asked, and
// which pads Claude reads. A pad set to Ask first is opened from the conversation: Claude
// asks, and Allow or Not now under its message answers.
//
// Nothing is sent until Send or Suggest is pressed. `prepare` makes a picked file small
// enough to send (platform/pictures.ts; a test hands in its own).

function Said({ m, onAsk }: { m: ChatMessage; onAsk?: ((pad: ChatPadAsk, allow: boolean) => void) | undefined }) {
  const mine = m.who === 'me'
  return (
    <li className={mine ? 'is-me' : 'is-claude'}>
      <b>{mine ? 'You' : 'Claude'}</b>
      {mine && (m.shown?.length ?? 0) > 0 && (
        <span className="chat-shots">{m.shown!.map((src, n) => <img key={n} src={src} alt={`Picture ${n + 1} you sent`} />)}</span>
      )}
      {mine && (m.saw ?? 0) > 0 && !m.shown?.length && <span className="chat-saw">{m.saw === 1 ? 'A picture' : `${m.saw} pictures`}</span>}
      {m.text && <span className="chat-text">{m.text}</span>}
      {(m.did?.length ?? 0) > 0 && (
        <ul className="chat-did" aria-label="What Claude changed">
          {m.did!.map((d, n) => <li key={n}>{d}</li>)}
        </ul>
      )}
      {m.failed && <span className="chat-failed" role="status">{m.failed}</span>}
      {(m.asks ?? []).map((pad) => (
        <span key={pad.key} className="chat-ask">
          <span>Claude asks to read <b>{pad.name}</b></span>
          {onAsk && <button type="button" onClick={() => onAsk(pad, true)}>Allow</button>}
          {onAsk && <button type="button" onClick={() => onAsk(pad, false)}>Not now</button>}
        </span>
      ))}
    </li>
  )
}

export function ChatDialog({ where, onClose, client = supabase, prepare = preparePicture }: {
  where: 'sort' | 'inbox'
  onClose: () => void
  client?: Pick<SupabaseClient, 'functions'> | null
  prepare?: (file: Blob) => Promise<Prepared | null>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const chat = useChat()
  const s = useSuggest()
  const signedIn = usePad((p) => p.session !== null)
  const all = usePad((p) => p.all)
  const [loaded, setLoaded] = useState(false)
  const [text, setText] = useState('')
  const [shots, setShots] = useState<Prepared[]>([])
  const [shotError, setShotError] = useState('')
  // Where in the conversation the suggestions were asked for: they are drawn there. The
  // ones kept from before open the conversation.
  const [suggestedAt, setSuggestedAt] = useState(0)
  const set = useChatSettings()
  const padId = usePad((p) => p.padId)
  // The guidelines as they are being typed, or null while they are the saved ones.
  const [draft, setDraft] = useState<string | null>(null)
  const here = isMacApp() ? 'this Mac' : 'this browser'

  useEffect(() => {
    dialog.current?.showModal?.()
    void Promise.all([loadChat(), loadSuggest()]).then(() => { setLoaded(true); suggestSeen() })
    void loadChatSettings(client, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the dialog opens
  }, [])

  const sending = chat.status === 'sending'
  const asking = s.status === 'asking'
  const busy = sending || asking
  const last = chat.messages[chat.messages.length - 1]
  // The newest of the conversation stays in view as it is written.
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.messages.length, last?.text, last?.did?.length, chat.looking, s.status])

  // What Suggest would look at now.
  const source = suggestSource(where)
  const outline = suggestOutline(all, source.ids)
  const kept = s.status === 'ready' && (where === 'inbox' || s.scope === source.scope)
  // A pad Claude never reads is not sent to it by Suggest either.
  const shut = chatPadMode(set.pads, where === 'inbox' ? null : padId) === 'never'
  const suggest = () => {
    setSuggestedAt(chat.messages.length)
    void cmdSuggest(client, where)
  }

  const add = async (files: readonly Blob[]) => {
    setShotError('')
    const room = CHAT_MAX_PICTURES - shots.length
    if (files.length > room) setShotError(`At most ${CHAT_MAX_PICTURES} pictures go with one message.`)
    const made = await Promise.all(files.slice(0, Math.max(0, room)).map((f) => prepare(f)))
    if (made.some((m) => m === null)) setShotError('That picture could not be read. A PNG, a JPEG or a screenshot works.')
    setShots((was) => [...was, ...made.filter((m): m is Prepared => m !== null)].slice(0, CHAT_MAX_PICTURES))
  }
  const images = (list: FileList | null | undefined): File[] => Array.from(list ?? []).filter((f) => f.type.startsWith('image/'))

  const send = () => {
    const words = text.trim()
    if ((!words && shots.length === 0) || busy) return
    const sent = shots
    setText('')
    setShots([])
    setShotError('')
    void cmdChatSend(client, words, sent.map((p) => p.picture), chatWhere(), sent.map((p) => p.shown)).then((went) => {
      // Turned away (the day's messages, no network): the words are back to be sent again.
      if (went) return
      setText((now) => now || words)
      setShots((now) => (now.length ? now : sent))
    })
  }
  const answerAsk = (pad: ChatPadAsk, allow: boolean) => void cmdChatAnswerAsk(client, pad, allow, chatWhere())
  const guidelines = draft ?? set.guidelines
  const saveGuidelines = () => void cmdChatGuidelines(client, guidelines).then((saved) => { if (saved) setDraft(null) })
  const pads = tabList(all, true)
  const discuss = (item: SuggestItem) => {
    setText(`About your suggestion “${item.title}”: `)
    field.current?.focus()
  }
  const fresh = () => {
    cmdChatClear()
    cmdSuggestClear()
    setSuggestedAt(0)
  }

  const suggestions = (kept || asking || s.status === 'failed') && (
    <li className="chat-suggested" key="suggested">
      <b>Claude suggests <span className="sort-pad">{kept ? s.scope : source.scope}</span></b>
      {asking && <span role="status">Claude is reading your loose lines. This can take a minute.</span>}
      {s.status === 'failed' && <span role="status">{s.error}</span>}
      {kept && s.note && <span className="chat-text">{s.note}</span>}
      {kept && s.items.length === 0 && <span className="chat-text">Nothing to suggest: these lines look in good shape.</span>}
      {kept && s.items.length > 0 && (
        <ul className="suggest-list">
          {s.items.map((item, n) => <Card key={`${n}:${item.title}`} item={item} index={n} busy={busy} onDiscuss={discuss} />)}
        </ul>
      )}
    </li>
  )
  const at = Math.min(suggestedAt, chat.messages.length)
  const empty = loaded && chat.messages.length === 0 && !suggestions

  return (
    <dialog ref={dialog} className="import suggest chat" aria-labelledby="chat-title" onClose={onClose}>
      <form method="dialog" onSubmit={(e) => { if (document.activeElement === field.current) e.preventDefault() }}>
        <h2 id="chat-title">Claude <span className="sort-pad">{chatWhere()}</span></h2>
        {!signedIn && <p role="status">Sign in to chat with Claude: it reads your lines through your account.</p>}

        <div
          className="chat-log" ref={log}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
          onDrop={(e) => { const files = images(e.dataTransfer.files); if (files.length) { e.preventDefault(); void add(files) } }}
        >
          {empty && signedIn && (
            <p className="chat-intro">
              Ask Claude to tidy a pad, break something down, plan a day or note what you did in an hour. It reads your pads and changes them when you ask. Paste or attach a screenshot and it reads that too. Or press Suggest and it starts, from the loose lines of {source.scope}.
            </p>
          )}
          <ol className="suggest-chat" aria-label="The conversation">
            {chat.messages.slice(0, at).map((m, n) => <Said key={n} m={m} onAsk={!busy && n === chat.messages.length - 1 ? answerAsk : undefined} />)}
            {suggestions}
            {chat.messages.slice(at).map((m, n) => <Said key={at + n} m={m} onAsk={!busy && at + n === chat.messages.length - 1 ? answerAsk : undefined} />)}
          </ol>
          {sending && <p role="status" className="chat-working">{chat.looking ? `${chat.looking}…` : last?.text ? 'Claude is working…' : 'Claude is thinking…'}</p>}
        </div>
        {chat.error && !sending && <p role="status">{chat.error}</p>}

        {signedIn && (
          <>
            {shots.length > 0 && (
              <ul className="chat-attached" aria-label="Pictures to send">
                {shots.map((p, n) => (
                  <li key={n}>
                    <img src={p.shown} alt={`Picture ${n + 1}`} />
                    <button type="button" aria-label={`Remove picture ${n + 1}`} onClick={() => setShots(shots.filter((_, i) => i !== n))}>×</button>
                  </li>
                ))}
              </ul>
            )}
            {shotError && <p role="status">{shotError}</p>}
            <div className="suggest-say">
              <textarea
                ref={field}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
                onPaste={(e) => { const files = images(e.clipboardData.files); if (files.length) { e.preventDefault(); void add(files) } }}
                rows={2}
                maxLength={CHAT_MAX_SAID}
                aria-label="Say something to Claude"
                placeholder="Ask, or paste a screenshot"
                autoFocus
              />
              <input ref={picker} type="file" accept="image/*" multiple hidden aria-label="Attach pictures" onChange={(e) => { void add(images(e.target.files)); e.target.value = '' }} />
              <button type="button" onClick={() => picker.current?.click()} disabled={shots.length >= CHAT_MAX_PICTURES} title="Attach a picture or a screenshot">Attach</button>
              <button type="button" className="primary" onClick={send} disabled={busy || (text.trim() === '' && shots.length === 0)}>Send</button>
            </div>
          </>
        )}
        {chat.left !== null && chat.left <= 10 && <p className="settings-says">{chat.left} {chat.left === 1 ? 'message' : 'messages'} left today.</p>}
        {/* Folded, so the conversation has the room: what is sent, and the day's own suggestions. */}
        <details className="chat-about">
          <summary>What is sent, and what Claude can do</summary>
          <p className="settings-says">
            What you say, the pictures you attach and the lines Claude reads are sent to Anthropic, whose Claude reads them. HissyPad's server keeps none of it, and the conversation stays on {here}. Claude reads only the pads you let it (below), changes a line only when you ask, and what it changed is listed under its answer; Undo does not take those back, so ask it to. It cannot delete a line.
          </p>
          {signedIn && (
            <label className="suggest-daily">
              <input type="checkbox" checked={s.daily} onChange={(e) => setSuggestDaily(e.target.checked)} />
              <span>Suggest for the Inbox once a day, when HissyPad is first open on {here}</span>
            </label>
          )}
        </details>
        {signedIn && (
          <details className="chat-about">
            <summary>Guidelines</summary>
            <p className="settings-says">
              Standing notes Claude reads with every message, in every conversation: how you like your lines written, what your pads are for, what it may do without asking. Claude adds to them when you tell it something that should hold from now on.
            </p>
            <textarea
              className="chat-guidelines"
              value={guidelines}
              onChange={(e) => setDraft(e.target.value)}
              rows={5}
              maxLength={CHAT_MAX_GUIDELINES}
              aria-label="Guidelines for Claude"
              placeholder={set.status === 'reading' ? 'Reading…' : 'For example: Keep lines short, no full stops. Job leads go in Job hunt, under the site they came from.'}
              disabled={set.status !== 'ready'}
            />
            <div className="chat-set-actions">
              <button type="button" onClick={saveGuidelines} disabled={draft === null || draft.trim() === set.guidelines || set.saving}>{set.saving ? 'Saving…' : 'Save guidelines'}</button>
            </div>
          </details>
        )}
        {signedIn && (
          <details className="chat-about">
            <summary>Pads Claude can read</summary>
            <p className="settings-says">
              Read: Claude reads the pad when it needs to. Ask first: it has to ask you in the conversation, and your yes lasts until New chat. Never: it is not told the pad exists. New pads start on Read.
            </p>
            <ul className="chat-pads">
              {pads.map((p) => (
                <li key={p.id ?? 'inbox'}>
                  <label>
                    <span>{p.name}</span>
                    <select
                      value={chatPadMode(set.pads, p.id)}
                      onChange={(e) => void cmdChatPadMode(client, p.id, e.target.value as ChatPadMode)}
                      disabled={set.status !== 'ready' || set.saving}
                      aria-label={`Whether Claude reads ${p.name}`}
                    >
                      {CHAT_PAD_MODES.map((m) => <option key={m} value={m}>{CHAT_PAD_MODE_NAMES[m]}</option>)}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
          </details>
        )}
        {signedIn && set.error && <p role="status">{set.error}</p>}
        <div className="actions">
          {(chat.messages.length > 0 || kept) && <button type="button" onClick={fresh} disabled={busy}>New chat</button>}
          <button type="submit">Close</button>
          {signedIn && loaded && (
            <button type="button" onClick={suggest} disabled={busy || shut || outline.shown === 0} title={shut ? `Claude is set never to read ${source.scope}` : outline.shown === 0 ? 'There is nothing loose to look at here' : `Claude reads the loose lines of ${source.scope} and suggests where to start`}>
              {asking ? 'Reading…' : kept ? 'Suggest again' : 'Suggest'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
