// All there is on screen from a sign-in until the account's rows are here (`joining` in the
// store, state/sync.ts): one quiet line, or why the first sync failed and two ways on.
import { forceSync, joiningCount, usePad } from '@hissypad/state'
import { signOut } from './Account'

export function Joining() {
  const sync = usePad((s) => s.sync)
  const pulled = usePad((s) => s.pulled)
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
        <div role="status">
          <span className="joining-ring" aria-hidden="true" />
          <p className="hint">Getting your pad…</p>
          {/* A line of its own that is there from the start, so the count moves nothing. */}
          <p className="joining-count">{joiningCount(pulled)}</p>
        </div>
      )}
    </main>
  )
}
