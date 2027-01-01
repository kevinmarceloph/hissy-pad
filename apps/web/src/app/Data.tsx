// Settings > Export… and Settings > Delete account… (Going public, 2026-12-08). Both are
// about the person's own data: take it with you, or take it away.
import { useState, type RefObject } from 'react'
import { cmdDeleteAccount, cmdExport, DELETE_CONFIRM, deleteConfirmed, storeKeepsCharging, usePad, useSyncPlan } from '@hissypad/state'
import { supabase } from '../platform/supabase'
import { saveFile, type Saved } from '../platform/download'
import { isMacApp } from '../platform/os'
import { signOut } from './Account'

// Hours' rows, when Hours has a store on this device (it always does once configured; a
// failure to open leaves the JSON without them, and says so in the file as `hours: null`).
async function hoursSnapshot() {
  try {
    const { openHours } = await import('@hissypad/state/hours')
    return (await openHours()).store.snapshot()
  } catch {
    return null
  }
}

const SAID: Record<Saved, string> = {
  saved: '',
  cancelled: 'Not saved.',
  'old-app': 'This copy of the Mac app cannot save files yet: update it, or export from the site in a browser.',
}

export function ExportDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const here = isMacApp() ? 'this Mac' : 'this browser'

  async function take(kind: 'text' | 'json') {
    setBusy(true)
    setNote('')
    const files = cmdExport(kind === 'json' ? await hoursSnapshot() : null)
    const file = files[kind]
    const saved = await saveFile(file.name, file.body, kind === 'json' ? 'application/json' : 'text/plain')
    setBusy(false)
    setNote(saved === 'saved' ? `Saved ${file.name}.` : SAID[saved])
  }

  return (
    <dialog ref={dialog} className="import" aria-labelledby="export-title" onClose={() => setNote('')}>
      <form method="dialog">
        <h2 id="export-title">Export</h2>
        <p>Everything {here} holds, as files of your own. Signed in, that is your whole account as of the last sync.</p>
        <p><b>Plain text</b>: every pad as an indented outline, to read or paste anywhere. <b>Everything</b>: one JSON file with every line (archived and deleted ones too) and your hours and settings.</p>
        {note && <p role="status">{note}</p>}
        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
          <button type="button" disabled={busy} onClick={() => void take('text')}>Plain text</button>
          <button type="button" className="primary" disabled={busy} onClick={() => void take('json')}>Everything (JSON)</button>
        </div>
      </form>
    </dialog>
  )
}

export function DeleteAccountDialog({ dialog, onExport }: { dialog: RefObject<HTMLDialogElement | null>; onExport: () => void }) {
  const who = usePad((s) => s.session?.user.email ?? null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const keeps = storeKeepsCharging(useSyncPlan((s) => s.status))
  const here = isMacApp() ? 'this Mac' : 'this browser'

  async function run() {
    if (!deleteConfirmed(typed)) return
    setBusy(true)
    setProblem('')
    const out = await cmdDeleteAccount(supabase, signOut)
    if (!out.ok) {
      setBusy(false)
      return setProblem(`Nothing was deleted: ${out.error}`)
    }
    window.location.replace(window.location.pathname)
  }

  return (
    <dialog ref={dialog} className="import" aria-labelledby="delete-account-title" onClose={() => { setTyped(''); setProblem('') }}>
      <form onSubmit={(e) => { e.preventDefault(); void run() }}>
        <h2 id="delete-account-title">Delete account</h2>
        <p>This deletes {who ? <b>{who}</b> : 'your account'} and every line, hour and setting in it from the server, at once and for good. There is no undo and no copy kept.</p>
        <p>{here[0]!.toUpperCase() + here.slice(1)} is emptied too. Your other devices keep what they have until they are signed out.</p>
        {keeps && <p role="note">{keeps}</p>}
        <p>Want a copy first? <button type="button" className="link" onClick={onExport}>Export</button></p>
        <label className="field">
          <span>Type “{DELETE_CONFIRM}” to confirm</span>
          <input type="text" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type delete to confirm" />
        </label>
        {problem && <p role="alert">{problem}</p>}
        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="danger" disabled={busy || !deleteConfirmed(typed)}>{busy ? 'Deleting…' : 'Delete my account'}</button>
        </div>
      </form>
    </dialog>
  )
}
