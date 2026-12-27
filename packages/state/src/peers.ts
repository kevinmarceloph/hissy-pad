// The other windows of this device (the Mac app's windows since 2026-12-28, a browser's
// tabs): pages that each have a store of their own in memory over the one local storage.
// What one writes there it also says to the others, which take the rows into memory and
// write nothing, so a line made in one window is in the others at once.
//
// A platform hands in how a message is sent (`configurePeers`) and calls `receivePeer` with
// what arrives. In the Mac app one window syncs (the first, which is never closed) and the
// others are followers: they run no engine, and what they write is pushed by the first.
// A browser's tabs each sync, as before.
import type { LocalStore, NodeRow } from '@hissypad/core'
import type { HoursBackend, StoredRow } from '@hissypad/core/hours'

export type PeerMessage =
  // Rows written to the local store: `dirty` when they wait to be pushed.
  | { kind: 'rows'; rows: NodeRow[]; dirty: boolean }
  // Rows taken out as if they had never been (the welcome sample: LocalStore's `forget`).
  | { kind: 'forget'; ids: string[] }
  // Hours' rows as its backend keeps them.
  | { kind: 'hours'; rows: StoredRow[] }
  // What the window that syncs says of it, for the others' sync lines.
  | { kind: 'status'; sync?: unknown; hours?: unknown }
  // A window opened and asks for the status. Sync now. Read everything again.
  | { kind: 'hello' }
  | { kind: 'sync' }
  | { kind: 'reread' }
  // Stop syncing: the device is about to be emptied. Start again from what is stored: it
  // was emptied.
  | { kind: 'stop' }
  | { kind: 'reload' }
  // Someone signed in or out, or a first sync is over: a follower starts again, and the
  // window that syncs reads the session again.
  | { kind: 'account' }
  // This device's theme was changed.
  | { kind: 'theme' }

const KINDS = new Set<string>(['rows', 'forget', 'hours', 'status', 'hello', 'sync', 'reread', 'stop', 'reload', 'account', 'theme'])

export interface PeerPlatform {
  post(message: PeerMessage): void
  // True in a window that leaves the syncing to another.
  follower?: boolean
  // Start this window again from what is stored.
  reload?(): void
}

let platform: PeerPlatform | null = null
export function configurePeers(p: PeerPlatform | null) {
  platform = p
}
export const isFollower = (): boolean => platform?.follower === true
export const reloadSelf = (): void => platform?.reload?.()

export function postPeer(message: PeerMessage): void {
  try {
    platform?.post(message)
  } catch { /* a window that cannot be told catches up when it next loads */ }
}

type Handler = (message: PeerMessage) => void
const handlers = new Set<Handler>()
export function onPeer(handler: Handler): () => void {
  handlers.add(handler)
  return () => handlers.delete(handler)
}

// A message from another window. Anything that is not one of ours is dropped.
export function receivePeer(raw: unknown): void {
  const m = raw as { kind?: unknown; rows?: unknown; ids?: unknown } | null
  if (!m || typeof m !== 'object' || typeof m.kind !== 'string' || !KINDS.has(m.kind)) return
  if ((m.kind === 'rows' || m.kind === 'hours') && !Array.isArray(m.rows)) return
  if (m.kind === 'forget' && !Array.isArray(m.ids)) return
  if (m.kind === 'reload') return reloadSelf()
  for (const handler of [...handlers]) handler(m as PeerMessage)
}

// A local store that says what it wrote to the other windows, once it is written.
export function sharedLocal<S extends LocalStore>(local: S): S {
  return {
    ...local,
    async upsertMany(rows, opts) {
      await local.upsertMany(rows, opts)
      if (rows.length) postPeer({ kind: 'rows', rows: [...rows], dirty: opts.dirty })
    },
    async forget(ids) {
      await local.forget(ids)
      if (ids.length) postPeer({ kind: 'forget', ids: [...ids] })
    },
  }
}

// The same for Hours' rows.
export function sharedHours(backend: HoursBackend): HoursBackend {
  return {
    ...backend,
    async save(rows) {
      await backend.save(rows)
      if (rows.length) postPeer({ kind: 'hours', rows: [...rows] })
    },
  }
}
