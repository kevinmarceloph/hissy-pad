import { useEffect, useRef, useState } from 'react'
import { FEEDBACK_MAIL, FEEDBACK_MAX, feedbackApp, feedbackMailto, feedbackSaid, sendFeedback, usePad } from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../platform/supabase'
import { buildWords } from '../platform/build'

// Settings > Feedback…: a few words for whoever runs HissyPad (packages/state/src/
// feedback.ts). Signed in, they go to the server with which build this is, and are kept
// with the account so they can be answered. With no account nothing is sent from here:
// the same words go into an email the person sends themselves. The top bar mounts it when
// asked for, and it opens itself.
export function FeedbackDialog({ onClose, client = supabase, build = buildWords }: { onClose: () => void; client?: Pick<SupabaseClient, 'rpc'> | null; build?: () => string[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const signedIn = usePad((s) => s.session !== null)
  const [text, setText] = useState('')
  const [said, setSaid] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const direct = client !== null && signedIn
  const app = feedbackApp(build())

  useEffect(() => { dialog.current?.showModal?.() }, [])
  const send = async () => {
    setBusy(true)
    const how = await sendFeedback(client, text, app)
    setBusy(false)
    setSaid(feedbackSaid(how))
    if (how === 'sent') {
      setSent(true)
      setText('')
    }
  }

  return (
    <dialog ref={dialog} className="import feedback" aria-labelledby="feedback-title" onClose={onClose}>
      <form method="dialog">
        <h2 id="feedback-title">Feedback</h2>
        <p>What works, what does not, what you wish it did. Kevin reads every one.</p>
        <textarea
          value={text}
          onChange={(e) => { setText(e.target.value); setSaid(''); setSent(false) }}
          rows={7}
          maxLength={FEEDBACK_MAX}
          aria-label="Your feedback"
          placeholder="Type here"
          autoFocus
        />
        <p className="settings-says">
          {direct
            ? 'Sent with your account, so it can be answered, and which version of the app this is. Nothing of your lines goes with it.'
            : `Without an account nothing is sent from here: this opens an email to ${FEEDBACK_MAIL} with what you typed.`}
        </p>
        {said && <p role="status">{said}</p>}
        <div className="actions">
          <button type="submit">{sent ? 'Close' : 'Cancel'}</button>
          {direct
            ? <button type="button" className="primary" onClick={() => void send()} disabled={busy || text.trim() === ''}>{busy ? 'Sending…' : 'Send'}</button>
            : <a className="primary button" href={feedbackMailto(text, app)} aria-disabled={text.trim() === ''} onClick={(e) => { if (text.trim() === '') e.preventDefault() }}>Write an email</a>}
        </div>
      </form>
    </dialog>
  )
}
