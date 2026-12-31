import { useEffect, useRef, useState } from 'react'
import {
  cmdSuggest, cmdSuggestApprove, cmdSuggestClear, cmdSuggestDismiss, cmdSuggestSay, loadSuggest, setSuggestDaily, suggestLines, suggestOutline, suggestSeen, suggestSource, suggestTarget,
  CHAT_PRICE, SUGGEST_DOES, usePad, useSuggest, type SuggestItem,
} from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../platform/supabase'
import { isMacApp } from '../platform/os'
import { PADDLE_KEYS } from '../platform/paddle'

// Suggestions (packages/state/src/suggest.ts; PLAN.md, "Suggestions"): Claude reads the loose
// lines of what Sort is on (`where` 'sort') or of the Inbox, and suggests what to do with
// them. Each suggestion is a card to approve or dismiss, and the field under them talks
// back to refine the set. Nothing is asked until the button is pressed: an ask sends the
// lines to Anthropic and counts against the day's asks. The top bar mounts it when asked
// for (Sort's Suggest link, Settings > Suggestions…), and it opens itself.
const SHOWN_LINES = 4

// (The chat draws the same cards, with a way to talk one over: app/Chat.tsx.)
export function Card({ item, index, busy, onDiscuss }: { item: SuggestItem; index: number; busy: boolean; onDiscuss?: (item: SuggestItem) => void }) {
  // (Read again as the lines change: an approved card's lines may have new words.)
  usePad((s) => s.all)
  const lines = suggestLines(item)
  const target = suggestTarget(item)
  const does = SUGGEST_DOES[item.kind]
  return (
    <li className={`suggest-card is-${item.state}`} aria-label={item.title}>
      <p className="suggest-kind">{does}{target ? ` ${target}` : ''}</p>
      <p className="suggest-title">{item.title}</p>
      {lines.length > 0 && (
        <ul className="suggest-lines" aria-label="The lines it is about">
          {lines.slice(0, SHOWN_LINES).map((l, n) => <li key={n}>{l}</li>)}
          {lines.length > SHOWN_LINES && <li className="suggest-more">and {lines.length - SHOWN_LINES} more</li>}
        </ul>
      )}
      {item.kind === 'add' && <ul className="suggest-new" aria-label="The lines it adds">{item.texts.map((t, n) => <li key={n}>{t}</li>)}</ul>}
      {item.kind === 'edit' && <p className="suggest-new" aria-label="The new words">{item.text}</p>}
      {item.why && <p className="suggest-why">{item.why}</p>}
      {item.state === 'open'
        ? (
          <div className="suggest-acts">
            {onDiscuss && <button type="button" className="link suggest-discuss" onClick={() => onDiscuss(item)} disabled={busy} aria-label={`Talk it over: ${item.title}`}>Talk it over</button>}
            <button type="button" onClick={() => cmdSuggestDismiss(index)} disabled={busy} aria-label={`Dismiss: ${item.title}`}>Dismiss</button>
            <button type="button" className="primary" onClick={() => cmdSuggestApprove(index)} disabled={busy} aria-label={`Approve: ${item.title}`} title={`${does}. Undo takes it back`}>Approve</button>
          </div>
        )
        : <p className="suggest-settled">{item.state === 'approved' ? 'Approved' : 'Dismissed'}</p>}
    </li>
  )
}

export function SuggestDialog({ where, onClose, client = supabase }: { where: 'sort' | 'inbox'; onClose: () => void; client?: Pick<SupabaseClient, 'functions'> | null }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const s = useSuggest()
  const signedIn = usePad((p) => p.session !== null)
  const all = usePad((p) => p.all)
  const [loaded, setLoaded] = useState(false)
  const [text, setText] = useState('')
  const here = isMacApp() ? 'this Mac' : 'this browser'

  useEffect(() => {
    dialog.current?.showModal?.()
    void loadSuggest().then(() => { setLoaded(true); suggestSeen() })
  }, [])

  // What an ask would look at now, for the words over the button.
  const source = suggestSource(where)
  const outline = suggestOutline(all, source.ids)
  const asking = s.status === 'asking'
  // What was suggested before is shown when it is about the same lines; another scope starts over.
  const kept = s.status === 'ready' && (where === 'inbox' || s.scope === source.scope)
  const again = () => void cmdSuggest(client, where)
  const send = () => {
    const words = text.trim()
    if (!words || asking) return
    setText('')
    void cmdSuggestSay(client, words)
  }
  const shownOf = outline.left > 0 ? `the first ${outline.shown} of ${outline.shown + outline.left}` : `${outline.shown}`

  return (
    <dialog ref={dialog} className="import suggest" aria-labelledby="suggest-title" onClose={onClose}>
      <form method="dialog">
        <h2 id="suggest-title">Suggestions <span className="sort-pad">{kept ? s.scope : source.scope}</span></h2>
        {!signedIn && <p role="status">Sign in to get suggestions: Claude reads your lines through your account.</p>}

        {signedIn && loaded && !kept && !asking && (
          <>
            <p>
              {outline.shown === 0
                ? 'There is nothing loose to look at here: every line has a day, an hour or a reminder, or is done.'
                : `Claude reads ${shownOf} loose ${outline.shown === 1 ? 'line' : 'lines'} of ${source.scope}, with what is under ${outline.shown === 1 ? 'it' : 'them'}, and suggests where they go, what comes next and what to let go of. Nothing changes until you approve it.`}
            </p>
            {s.status === 'failed' && <p role="status">{s.error}</p>}
          </>
        )}
        {asking && !kept && <p role="status">Claude is reading your lines. This can take a minute.</p>}

        {kept && (
          <>
            {s.note && s.said.length === 0 && <p className="suggest-note">{s.note}</p>}
            {s.items.length === 0 && <p>Nothing to suggest: these lines look in good shape.</p>}
            <ul className="suggest-list">
              {s.items.map((item, n) => <Card key={`${n}:${item.title}`} item={item} index={n} busy={asking} />)}
            </ul>
            {s.said.length > 0 && (
              <ol className="suggest-chat" aria-label="What was said">
                {s.said.map((m, n) => <li key={n} className={m.who === 'me' ? 'is-me' : 'is-claude'}><b>{m.who === 'me' ? 'You' : 'Claude'}</b> {m.text}</li>)}
              </ol>
            )}
            {asking && <p role="status">Claude is thinking it over…</p>}
            {s.error && !asking && <p role="status">{s.error}</p>}
            <div className="suggest-say">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
                rows={2}
                maxLength={2000}
                aria-label="Tell Claude what to change"
                placeholder="Tell Claude what to change, or answer a question"
                disabled={asking}
              />
              <button type="button" onClick={send} disabled={asking || text.trim() === ''}>Send</button>
            </div>
          </>
        )}

        {signedIn && (
          <label className="suggest-daily">
            <input type="checkbox" checked={s.daily} onChange={(e) => setSuggestDaily(e.target.checked)} />
            <span>Suggest for the Inbox once a day, when HissyPad is first open on {here}</span>
          </label>
        )}
        <p className="settings-says">
          An ask sends these lines to Anthropic, whose Claude reads them. They are not kept on HissyPad's server, and what is suggested stays on {here}.
          {s.left !== null && s.left <= 10 ? ` ${s.left} ${s.left === 1 ? 'ask' : 'asks'} left today.` : ''}
        </p>
        {/* An account whose plan has the chat gets it in place of this dialog (app/Chat.tsx). */}
        {signedIn && PADDLE_KEYS?.chat && <p className="settings-says">With Claude in your plan ({CHAT_PRICE}, sync included) this is a chat: it reads your pads, takes a screenshot, and makes the changes when you ask. Settings &gt; Sync.</p>}
        <div className="actions">
          {kept && <button type="button" onClick={cmdSuggestClear} disabled={asking}>Clear</button>}
          <button type="submit">Close</button>
          {signedIn && loaded && (
            <button type="button" className="primary" onClick={again} disabled={asking || outline.shown === 0}>
              {asking && !kept ? 'Reading…' : kept ? 'Suggest again' : 'Suggest'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
