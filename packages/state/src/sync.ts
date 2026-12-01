// Wires the core sync engine to the Zustand store and Supabase auth. Local-only until a
// session exists; then every local change, realtime event, reconnect or tab focus asks the
// engine to sync.
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { createSyncEngine, type NodeRow, type Remote, type SyncEngine, type SyncStatus } from '@hissypad/core'
import { createSupabaseRemote } from './remote'
import { applyAll, clock, getLocalStore, SEED_KEY, setAll, setOnLocalChange, settleFixed, usePad } from './store'
import { remove } from '@hissypad/core'
import { log, rowBrief } from './log'
import { refreshHours, startHoursSync, stopHoursSync } from './hours'
import { deliverBoomerangs } from './boomerang'

let engine: SyncEngine | null = null
let detachWindow: (() => void) | null = null

// Platform hook: given `kick` (sync now), attach whatever wakes the app (online, focus,
// visibility on web; AppState on mobile) and return the detach function.
export type SyncTriggers = (kick: () => void) => () => void
let triggers: SyncTriggers = () => () => {}
export function setSyncTriggers(t: SyncTriggers) {
  triggers = t
}

// A device that started with the welcome sample and then signs in to an account that
// already has a pad: the sample rows nobody touched are removed so they do not pile onto
// the real pad. Lines the person edited stay, and so does whatever holds a line that is not
// the sample's (a line typed under the sample's Today): removing a row removes what is under
// it. `raw` is what SEED_KEY held. Returns whether the sample is dealt with.
function dropUntouchedSeed(raw: string | null, incoming: readonly NodeRow[]): boolean {
  if (!raw) return false
  const seed = JSON.parse(raw) as Record<string, string>
  const foreign = incoming.some((r) => !(r.id in seed))
  if (!foreign) return false
  const rows = usePad.getState().all
  const keep = new Set<string>()
  for (const r of Object.values(rows)) {
    if (r.deletedAt !== null || (r.id in seed && r.updatedAt === seed[r.id])) continue
    let cur: string | null = r.id
    while (cur && !keep.has(cur)) {
      keep.add(cur)
      cur = rows[cur]?.parentId ?? null
    }
  }
  const untouched = Object.keys(seed).filter((id) => rows[id]?.deletedAt === null && !keep.has(id))
  if (untouched.length) {
    applyAll((r, ctx) => remove(r, ctx, untouched, true), { label: 'dropSeed' })
    log('seed:dropped', { n: untouched.length })
  }
  return true
}

// One pull's rows, all of them (the engine never hands over part of a pull). The merge, the
// sample's removal and the settling of the fixed pads happen in one step with nothing in
// between: settled before the sample is gone, the sample's Today (first by rank) would take
// the account's lines and then be removed.
async function mergeRemote(incoming: readonly NodeRow[]) {
  log('sync:merge', { n: incoming.length, rows: incoming.slice(0, 8).map(rowBrief) })
  const local = getLocalStore()
  const seed = await local.getMeta(SEED_KEY).catch(() => null)
  const s = usePad.getState()
  const all: Record<string, NodeRow> = { ...s.all }
  for (const r of incoming) {
    const cur = all[r.id]
    // The engine has already chosen these: newer rows, and rows of the same age that a
    // clean local copy had wrong. Only a row edited here since is kept.
    if (!cur || r.updatedAt >= cur.updatedAt) all[r.id] = r
  }
  setAll(all)
  const dropped = dropUntouchedSeed(seed, incoming)
  settleFixed()
  // Keep the selection and the editing line only if they are still in the pad shown
  // (a remote tombstone, or a move to another pad, takes them out).
  const rows = usePad.getState().rows
  const live = (id: string) => id in rows
  usePad.setState({
    selection: s.selection.filter(live),
    editing: s.editing && live(s.editing.id) ? s.editing : null,
    anchorId: s.anchorId && live(s.anchorId) ? s.anchorId : null,
    focusId: s.focusId && live(s.focusId) ? s.focusId : null,
  })
  if (dropped) await local.setMeta(SEED_KEY, '').catch(() => {})
}

export function startSync(remote: Remote, opts: { pageSize?: number } = {}) {
  stopSync()
  engine = createSyncEngine({
    local: getLocalStore(),
    remote,
    clock,
    getRows: () => usePad.getState().all,
    ...(opts.pageSize ? { pageSize: opts.pageSize } : {}),
    applyRemote: mergeRemote,
    onStatus: (status: SyncStatus) => {
      const prev = usePad.getState().sync
      if (!prev || prev.state !== status.state || prev.pending !== status.pending || prev.error !== status.error) log('sync:status', status)
      usePad.setState({ sync: status })
    },
  })
  setOnLocalChange(() => engine?.requestSync())
  detachWindow = triggers(() => {
    void engine?.sync()
    void deliverBoomerangs().catch(() => {})
  })
  engine.start()
}

export function stopSync() {
  engine?.stop()
  engine = null
  detachWindow?.()
  detachWindow = null
  setOnLocalChange(null)
  usePad.setState({ sync: null })
}

export function requestSync() {
  engine?.requestSync()
}

// Cmd+S: nothing to "save" (every edit is already on disk), but sync right now.
export function forceSync() {
  log('sync:force')
  void engine?.sync()
}

// Pull-to-refresh: sync now and resolve once the push and pull are done (so a spinner
// knows when to stop). Resolves at once when the pad is local-only; the engine never
// rejects, a failed sync lands in `sync.state` instead.
export function refresh(): Promise<void> {
  log('sync:refresh', { engine: engine !== null })
  // The hours tables sync beside the pad's rows; one pull refreshes both. Then whatever is
  // due on a boomerang comes back, the day start being one of the settings just pulled.
  return Promise.all([engine?.sync() ?? Promise.resolve(), refreshHours()]).then(() => deliverBoomerangs().catch(() => 0)).then(() => undefined)
}

// Follow auth: a session starts the engine for that user, sign-out stops it.
export function bindAuth(client: SupabaseClient | null) {
  if (!client) return
  const apply = (session: Session | null) => {
    usePad.setState({ session })
    if (session) {
      startSync(createSupabaseRemote(client, session.user.id))
      startHoursSync(client, session.user.id)
    } else {
      stopSync()
      stopHoursSync()
    }
  }
  void client.auth.getSession().then(({ data }) => apply(data.session))
  client.auth.onAuthStateChange((_event, session) => {
    const cur = usePad.getState().session
    if (session?.user.id === cur?.user.id && session?.access_token === cur?.access_token) return
    apply(session)
  })
}

// The one-line sync status both apps print under the pad. `online` is the platform's own
// reading of the network; without one, pass true.
export function syncLine(sync: SyncStatus | null, online = true): string {
  const waiting = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'} waiting.`
  if (!online) return sync && sync.pending > 0 ? `Offline. ${waiting(sync.pending)}` : 'Offline. Changes will sync when you are back.'
  if (!sync || sync.state === 'syncing') return 'Syncing…'
  if (sync.state === 'error') return `Sync failed: ${sync.error ?? 'unknown error'}.`
  if (sync.pending > 0) return waiting(sync.pending)
  if (!sync.lastSyncAt) return 'Synced.'
  return `Synced ${new Date(sync.lastSyncAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`
}
