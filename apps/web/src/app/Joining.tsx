// All there is on screen from a sign-in until the account's rows are here (`joining` in the
// store, state/sync.ts): one quiet line, or why the first sync failed and two ways on.
import { forceSync, usePad } from '@hissypad/state'
import { signOut } from './Account'

export function Joining() {
  const sync = usePad((s) => s.sync)
  const failed = sync?.state === 'error'
  return (
    <main className="joining" aria-busy={!failed}>
      {failed ? (
        <div role="alert">
          <p>Your pad could not be read: {sync.error ?? 'unknown error'}.</p>
          <p>
            <button type="button" className="link" onClick={forceSync}>Try again</button>
            <button type="button" className="link" onClick={() => void signOut()}>Sign out</button>
          </p>
        </div>
      ) : (
        <p className="hint">Getting your pad…</p>
      )}
    </main>
  )
}
