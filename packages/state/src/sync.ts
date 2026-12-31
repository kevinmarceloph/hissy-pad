// Wires the core sync engine to the Zustand store and Supabase auth. Local-only until a
// session exists; then every local change, realtime event, reconnect or tab focus asks the
// engine to sync.
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { createSyncEngine, CURSOR_KEY, fromWire, normalizeRow, sameRow, type WireNode, type NodeRow, type Remote, type SyncEngine, type SyncStatus } from '@hissypad/core'
import { createSupabaseRemote } from './remote'
import { clock, forgetSeed, getLocalStore, persist, readSeed, SEED_KEY, setAll, setOnLocalChange, settleFixed, unlooped, usePad } from './store'
import { log, rowBrief } from './log'
import { SAMPLE_TEXTS } from './sample'
import { hoursSynced, refreshHours, rereadHours, startHoursSync, stopHoursSync } from './hours'
import { deliverBoomerangs } from './boomerang'
import { setSyncPlan, syncPaused, syncStatus, type SyncStatus as Plan } from './billing'
import { blocked, bootUpdate, bringUpdate, checkFloor, clearBlock } from './floor'
import { deviceRevoked, leaveDevice, nameDevice } from './devices'
import { isFollower, onPeer, postPeer, reloadSelf, type PeerMessage } from './peers'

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
// already has a pad: the sample rows nobody touched are forgotten, as if they had never been
// (Kevin, 2026-12-12; removed as deleted lines before, which were then pushed, so the sample
// was in the account's Deleted and in its history). The pull comes before the push, so the
// server has never seen them, and only a row that still waits to be pushed is forgotten: one
// the server has is the account's. A sample line is the sample's while it says what it said:
// crossed out, moved or deleted to try the app, it still goes. A line whose words the person
// changed stays, and so does whatever holds a line that is not the sample's (a line typed
// under the sample's Today). `seed` is what SEED_KEY held (the sample's ids). Returns whether the sample is dealt with.
async function dropUntouchedSeed(seed: Record<string, string> | null, incoming: readonly NodeRow[]): Promise<boolean> {
  if (!seed) return false
  const foreign = incoming.some((r) => !(r.id in seed))
  if (!foreign) return false
  const local = getLocalStore()
  const waiting = new Set(await local.dirtyIds())
  const rows = usePad.getState().all
  const untouched = (r: NodeRow | undefined): boolean => r !== undefined && r.id in seed && waiting.has(r.id) && SAMPLE_TEXTS.has(r.text)
  const keep = new Set<string>()
  for (const r of Object.values(rows)) {
    if (untouched(r) || r.deletedAt !== null) continue
    let cur: string | null = r.id
    while (cur && !keep.has(cur)) {
      keep.add(cur)
      cur = rows[cur]?.parentId ?? null
    }
  }
  const gone = Object.keys(seed).filter((id) => untouched(rows[id]) && !keep.has(id))
  if (gone.length) {
    const all = { ...rows }
    for (const id of gone) delete all[id]
    // No undo step may hold one: an undo would write it back as a line of the account.
    setAll(all, { past: [], future: [] })
    await local.forget(gone)
    log('seed:forgotten', { n: gone.length })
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
  const seed = readSeed(await local.getMeta(SEED_KEY).catch(() => null))
  const s = usePad.getState()
  const all: Record<string, NodeRow> = { ...s.all }
  for (const r of incoming) {
    const cur = all[r.id]
    // The engine has already chosen these: newer rows, and rows of the same age that a
    // clean local copy had wrong. Only a row edited here since is kept.
    if (!cur || r.updatedAt >= cur.updatedAt) all[r.id] = r
  }
  // Another device's move and one of this device's can leave a line under itself; such a
  // table is never set (core's loops.ts). The row that is cut is this device's edit, and is sent.
  const merged = unlooped(all)
  setAll(merged)
  if (merged !== all) persist(all, merged)
  const dropped = await dropUntouchedSeed(seed, incoming)
  settleFixed()
  keepLive(s)
  if (dropped) await forgetSeed()
}

// Keep the selection and the editing line only if they are still in the pad shown
// (a remote tombstone, or a move to another pad, takes them out). `s`: the state before.
function keepLive(s: ReturnType<typeof usePad.getState>) {
  const rows = usePad.getState().rows
  const live = (id: string) => id in rows
  usePad.setState({
    selection: s.selection.filter(live),
    editing: s.editing && live(s.editing.id) ? s.editing : null,
    anchorId: s.anchorId && live(s.anchorId) ? s.anchorId : null,
    focusId: s.focusId && live(s.focusId) ? s.focusId : null,
  })
}

// ---- the other windows of this device (peers.ts) ----------------------------------------

// Rows another window wrote to the storage this one shares with it: taken into memory and
// not written again. A row this window has changed since is kept (its own write says so to
// the others); one of the same stamp that differs is taken, as the storage now has it (a
// pull's repair, a column a newer load filled in). Nothing is settled here: the window that
// made the rows settled them, and what that wrote comes the same way.
function mergePeers(incoming: readonly NodeRow[]) {
  const s = usePad.getState()
  let all: Record<string, NodeRow> | null = null
  for (const raw of incoming) {
    if (!raw || typeof raw.id !== 'string' || typeof raw.updatedAt !== 'string') continue
    const r = normalizeRow(raw)
    const cur = (all ?? s.all)[r.id]
    if (cur && (r.updatedAt < cur.updatedAt || sameRow(r, cur))) continue
    all ??= { ...s.all }
    all[r.id] = r
    clock.observe(r.updatedAt)
  }
  if (!all) return
  log('peers:merge', { n: incoming.length })
  const merged = unlooped(all)
  setAll(merged)
  if (merged !== all) persist(all, merged)
  keepLive(s)
}

// Rows another window forgot (the welcome sample, when the account's own rows arrived).
function forgetPeers(ids: readonly string[]) {
  const s = usePad.getState()
  if (!ids.some((id) => id in s.all)) return
  const all = { ...s.all }
  for (const id of ids) delete all[id]
  setAll(all, { past: [], future: [] })
  keepLive(s)
}

// What arrives while this window is still reading its rows is taken once it has them.
let early: PeerMessage[] = []
function takeRows(m: PeerMessage) {
  if (m.kind === 'rows') {
    mergePeers(m.rows)
    // The window that syncs pushes what another one wrote.
    if (m.dirty && !isFollower()) engine?.requestSync()
  } else if (m.kind === 'forget') forgetPeers(m.ids)
}
// The session read again from what is stored: another window signed in or out.
let recheckAuth: (() => void) | null = null
onPeer((m) => {
  switch (m.kind) {
    case 'rows':
    case 'forget':
      if (usePad.getState().load === 'ready') return takeRows(m)
      if (early.length === 0) {
        const stop = usePad.subscribe((st) => {
          if (st.load !== 'ready') return
          stop()
          const list = early
          early = []
          list.forEach(takeRows)
        })
      }
      early.push(m)
      return
    case 'status':
      if (isFollower() && m.sync !== undefined) usePad.setState({ sync: m.sync as SyncStatus | null })
      return
    case 'hello':
      if (!isFollower() && engine) postPeer({ kind: 'status', sync: engine.status() })
      return
    case 'sync':
      if (!isFollower()) void refresh()
      return
    case 'reread':
      if (!isFollower()) void cmdFullRefresh()
      return
    case 'stop':
      stopSync()
      stopHoursSync()
      return
    case 'account':
      if (isFollower()) reloadSelf()
      else recheckAuth?.()
      return
    default:
  }
})

// A captured line as the capture function answered with it (`rows`: the line and its note,
// as the server stored them), put in this device's table as the pull would put it: a clean
// row of the server's, with no sync waited for (Kevin, 2026-12-27: the Chrome extension's
// card waited for the update check, the floor and a pull). The pull that follows finds the
// same rows and takes nothing. Only on a device that has read this account whole, and only
// plain lines whose place is here already; anything else answers false and is left to the
// pull (whenLineHere). True: the rows are here.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CAPTURED_MAX = 4
function capturedLine(w: unknown): w is WireNode & { user_id: string } {
  if (typeof w !== 'object' || w === null) return false
  const r = w as Record<string, unknown>
  return typeof r.id === 'string' && UUID.test(r.id) && typeof r.user_id === 'string' && UUID.test(r.user_id)
    && (r.parent_id === null || typeof r.parent_id === 'string') && typeof r.rank === 'string' && typeof r.text === 'string'
    && typeof r.updated_at === 'string' && !Number.isNaN(Date.parse(r.updated_at)) && r.deleted_at === null
    && r.pad !== true && !r.repeat_plan && !r.repeat_rule && !r.repeat && !r.origin
}
function padLoaded(ms = 10_000): Promise<boolean> {
  if (usePad.getState().load === 'ready') return Promise.resolve(true)
  return new Promise((done) => {
    const end = (ok: boolean) => { clearTimeout(timer); off(); done(ok) }
    const off = usePad.subscribe((st) => { if (st.load !== 'loading') end(st.load === 'ready') })
    const timer = setTimeout(() => end(false), ms)
  })
}
export async function takeCaptured(wire: unknown): Promise<boolean> {
  if (!Array.isArray(wire) || wire.length === 0 || wire.length > CAPTURED_MAX || !wire.every(capturedLine)) return false
  try {
    // The app may still be reading its rows (the capture page starts it as it sends).
    if (!(await padLoaded())) return false
    const local = getLocalStore()
    const user = wire[0]!.user_id
    // The table here is that account's, read whole: not a device on its way in, nor one
    // that holds another account or none.
    if (wire.some((w) => w.user_id !== user) || (await local.getMeta(JOINED_KEY)) !== user) return false
    const s = usePad.getState()
    if (s.load !== 'ready' || s.joining || blocked() || (s.session !== null && s.session.user.id !== user)) return false
    const rows = wire.map((w) => fromWire(w).row)
    const ids = new Set(rows.map((r) => r.id))
    if (rows.some((r) => r.parentId !== null && !ids.has(r.parentId) && !(r.parentId in s.all))) return false
    // A row here that is as new, or was edited since, stays.
    const accepted = rows.filter((r) => { const cur = s.all[r.id]; return !cur || r.updatedAt > cur.updatedAt })
    if (accepted.length === 0) return true
    for (const r of accepted) clock.observe(r.updatedAt)
    await local.upsertMany(accepted, { dirty: false })
    await mergeRemote(accepted)
    log('capture:taken', { n: accepted.length })
    return true
  } catch {
    return false
  }
}

// A sign-in is over once this device has read the account whole, one time (Kevin,
// 2026-12-12: "the initial sync after login to be fully blocking: don't show anything").
// JOINED_KEY holds the user whose account this device has read. Until then `joining` is true
// in the store and each app draws a note in place of everything; a first sync that fails
// keeps it up (the note says why, and the engine tries again when the app wakes).
export const JOINED_KEY = 'sync.joined'

// The line under "Getting your pad…": how many rows have been read so far (`pulled` in the
// store), nothing before the first page is in. Lines, pads and archived ones alike, so "items".
export function joiningCount(pulled: number): string {
  if (pulled <= 0) return ''
  return `${pulled.toLocaleString('en-US')} ${pulled === 1 ? 'item' : 'items'} so far`
}

export async function hasJoined(userId: string): Promise<boolean> {
  try {
    const local = getLocalStore()
    const who = await local.getMeta(JOINED_KEY)
    if (who !== null) return who === userId
    // A device signed in by a build from before has no note of it, but a cursor: it has pulled.
    if ((await local.getMeta(CURSOR_KEY)) === null) return false
    await local.setMeta(JOINED_KEY, userId)
    return true
  } catch {
    return true // storage that cannot say must not shut the app
  }
}

// The first sync went through: the note of it, the sample is dealt with for good (kept by a
// new account, which has it now; it must not be taken away when another device writes), and
// the Hours rows are waited for a little, so the day starts where the account says.
async function joined(userId: string, mine: SyncEngine) {
  const local = getLocalStore()
  await local.setMeta(JOINED_KEY, userId).catch(() => {})
  await forgetSeed()
  await Promise.race([hoursSynced(), new Promise((r) => setTimeout(r, 8000))])
  if (engine !== mine) return
  log('sync:joined')
  usePad.setState({ joining: false })
  // The other windows waited on this one's first sync: they start again from its rows.
  postPeer({ kind: 'account' })
  void deliverBoomerangs().catch(() => {})
}

// The account's plan, read when a session starts, when the app wakes, and when the server
// has refused a push (a trial that ran out while the app was open). One that could not be
// read leaves the last answer standing. When sync is no longer paused, what waited is sent.
let planClient: Pick<SupabaseClient, 'rpc'> | null = null
let planReadAt = 0
export async function refreshPlan(): Promise<void> {
  const client = planClient
  if (!client) return
  planReadAt = Date.now()
  const status = await syncStatus(client)
  // Signed out, or in as someone else, while it was read.
  if (client !== planClient) return
  if (status) planRead(status)
}
// The plan as something else read it (Settings > Sync).
export function planRead(status: Plan) {
  if (!setSyncPlan(status)) return
  log('sync:resumed')
  engine?.requestSync()
  void refreshHours()
}
const PLAN_EVERY = 60_000

// What the server requires of a build (floor.ts), read before a session's first sync, when
// the app wakes, and when the server has refused a push (the floor was raised while the app
// was open). A build under it stops both engines and asks for an update; one that is no
// longer under it starts them again.
const UPDATE_GRACE = 15_000
let floorClient: SupabaseClient | null = null
let floorReadAt = 0
let restart: (() => void) | null = null
export async function refreshFloor(): Promise<void> {
  const client = floorClient
  if (!client) return
  floorReadAt = Date.now()
  const was = blocked()
  const block = await checkFloor(client)
  if (client !== floorClient) return
  if (block) {
    if (!was) {
      stopSync()
      stopHoursSync()
    }
    void bringUpdate()
  } else if (was) restart?.()
}

// Whether this device was signed out from another (devices.ts), asked when a session
// starts or ends, when the app wakes and when a sync fails (the server turns a signed-out
// device's token away). On a yes the engines stop and the device is emptied.
let deviceClient: SupabaseClient | null = null
let deviceReadAt = 0
export async function refreshDevice(): Promise<void> {
  const client = deviceClient
  if (!client) return
  deviceReadAt = Date.now()
  const signedIn = usePad.getState().session !== null
  if (!(await deviceRevoked(client, signedIn))) return
  if (client !== deviceClient) return
  log('device:signed-out')
  stopSync()
  stopHoursSync()
  await leaveDevice(true)
}

// A device's own row in the list of devices: signed out and emptied, as from elsewhere.
export async function cmdLeaveDevice(): Promise<void> {
  stopSync()
  stopHoursSync()
  await leaveDevice(false)
}

export function startSync(remote: Remote, opts: { pageSize?: number; join?: string } = {}) {
  stopSync()
  let join = opts.join ?? null
  const mine = (engine = createSyncEngine({
    local: getLocalStore(),
    remote,
    clock,
    getRows: () => usePad.getState().all,
    ...(opts.pageSize ? { pageSize: opts.pageSize } : {}),
    applyRemote: mergeRemote,
    mayPush: () => !syncPaused(),
    onPulled: (n) => {
      if (join !== null) usePad.setState({ pulled: n })
    },
    onStatus: (status: SyncStatus) => {
      const prev = usePad.getState().sync
      if (!prev || prev.state !== status.state || prev.pending !== status.pending || prev.error !== status.error) log('sync:status', status)
      usePad.setState({ sync: status })
      postPeer({ kind: 'status', sync: status })
      if (status.state === 'error' && !syncPaused() && Date.now() - planReadAt > PLAN_EVERY) void refreshPlan()
      if (status.state === 'error' && Date.now() - floorReadAt > PLAN_EVERY) void refreshFloor()
      if (status.state === 'error' && Date.now() - deviceReadAt > PLAN_EVERY) void refreshDevice()
      if (join !== null && status.state === 'idle' && status.lastSyncAt !== null) {
        const who = join
        join = null
        void joined(who, mine)
      }
    },
  }))
  setOnLocalChange(() => engine?.requestSync())
  detachWindow = triggers(() => {
    void engine?.sync()
    void deliverBoomerangs().catch(() => {})
    void refreshPlan()
    void refreshFloor()
    void refreshDevice()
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

// A window that leaves the syncing to another (peers.ts): what wakes it asks that one to
// sync, and the day's deliveries are still its own to look at.
function followSync() {
  detachWindow?.()
  detachWindow = triggers(() => {
    postPeer({ kind: 'sync' })
    void deliverBoomerangs().catch(() => {})
    void refreshPlan()
    void refreshFloor()
    void refreshDevice()
  })
  postPeer({ kind: 'hello' })
}

// Cmd+S: nothing to "save" (every edit is already on disk), but sync right now.
export function forceSync() {
  log('sync:force')
  if (isFollower()) return postPeer({ kind: 'sync' })
  void engine?.sync()
}

// Pull-to-refresh: sync now and resolve once the push and pull are done (so a spinner
// knows when to stop). Resolves at once when the pad is local-only; the engine never
// rejects, a failed sync lands in `sync.state` instead.
export function refresh(): Promise<void> {
  log('sync:refresh', { engine: engine !== null })
  if (isFollower()) postPeer({ kind: 'sync' })
  // The hours tables sync beside the pad's rows; one pull refreshes both. Then whatever is
  // due on a boomerang comes back, the day start being one of the settings just pulled.
  return Promise.all([engine?.sync() ?? Promise.resolve(), refreshHours()]).then(() => deliverBoomerangs().catch(() => 0)).then(() => undefined)
}

// Settings > Refresh from the server: read the whole account again and take the server's copy
// of whatever this device holds differently without knowing it (Kevin, 2026-12-24: "a full
// refresh button so future users have a remedy", after two Macs kept pads without their icons
// for two weeks). What a new PULL_EPOCH does once for every device, asked for by hand.
// Nothing made here is lost: a change that has not been sent has a later stamp, stays and is
// pushed in the same round. Answers how it went, for the row to say: 'local' with no account.
export async function cmdFullRefresh(): Promise<'done' | 'failed' | 'local'> {
  log('sync:reread', { engine: engine !== null })
  // Another window does the reading: it is asked, and what it finds comes from it.
  if (isFollower() && usePad.getState().session !== null) {
    postPeer({ kind: 'reread' })
    return 'done'
  }
  const mine = engine
  if (!mine) return 'local'
  await Promise.all([mine.reread(), rereadHours()])
  await deliverBoomerangs().catch(() => 0)
  return mine.status().state === 'error' ? 'failed' : 'done'
}

// Follow auth: a session starts the engine for that user, sign-out stops it.
// `arriving`: the app was opened by a sign-in's way back (the link's tokens are in the
// address), so nothing is drawn while the session is read either.
export function bindAuth(client: SupabaseClient | null, arriving = false) {
  if (!client) return
  deviceClient = client
  if (arriving) usePad.setState({ joining: true })
  let turn = 0
  // Who was signed in when this was last asked: undefined before the first answer.
  let who: string | null | undefined
  const apply = async (session: Session | null) => {
    const n = ++turn
    const joining = session !== null && !(await hasJoined(session.user.id))
    if (n !== turn) return
    usePad.setState({ session, joining, pulled: 0 })
    // The account changed under the other windows of this device too: they are told.
    const now = session?.user.id ?? null
    if (who !== undefined && who !== now) postPeer({ kind: 'account' })
    who = now
    planClient = session ? client : null
    floorClient = session ? client : null
    restart = session ? () => void apply(session) : null
    if (!session) {
      setSyncPlan(null)
      clearBlock()
      // Signed out: by hand here, or from another device, which also empties this one.
      void refreshDevice()
    }
    if (session && isFollower()) {
      // Another window of this device syncs (peers.ts). While that one's first sync runs
      // this one waits, drawing the same note, and starts again when it is told.
      void checkFloor(client)
      void refreshPlan()
      followSync()
      return
    }
    if (session) {
      // Nothing is synced by a build that should not: a newer bundle is looked for first,
      // then the server is asked what it requires (floor.ts). While this build is under
      // that, the engines stay stopped and the apps draw the update's screen.
      const coming = await bootUpdate()
      const block = await checkFloor(client)
      if (n !== turn) return
      if (block) {
        stopSync()
        stopHoursSync()
        void bringUpdate()
        return
      }
      // A bundle on its way in starts the app again; should that not happen, sync goes on.
      if (coming) {
        await new Promise((r) => setTimeout(r, UPDATE_GRACE))
        if (n !== turn) return
      }
      void refreshPlan()
      // The session is named for the list of devices, then asked about: it may have been
      // signed out from another device while this one was closed.
      void nameDevice(client).then(refreshDevice)
      startSync(createSupabaseRemote(client, session.user.id), joining ? { join: session.user.id } : {})
      startHoursSync(client, session.user.id)
    } else {
      stopSync()
      stopHoursSync()
    }
  }
  recheckAuth = () => void client.auth.getSession().then(({ data }) => {
    if (data.session?.user.id !== usePad.getState().session?.user.id) void apply(data.session)
  }, () => {})
  void client.auth.getSession().then(({ data }) => apply(data.session), () => apply(null))
  client.auth.onAuthStateChange((_event, session) => {
    const cur = usePad.getState().session
    if (session?.user.id === cur?.user.id && session?.access_token === cur?.access_token) return
    void apply(session)
  })
}

// The one-line sync status both apps print under the pad. `online` is the platform's own
// reading of the network; without one, pass true.
// `paused`: the account's sync is not paid for (syncPaused()), so nothing is sent.
export function syncLine(sync: SyncStatus | null, online = true, paused = false): string {
  const waiting = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'} waiting.`
  if (paused) return sync && sync.pending > 0 ? `Sync is paused: your free days are over. ${waiting(sync.pending)}` : 'Sync is paused: your free days are over.'
  if (!online) return sync && sync.pending > 0 ? `Offline. ${waiting(sync.pending)}` : 'Offline. Changes will sync when you are back.'
  if (!sync || sync.state === 'syncing') return 'Syncing…'
  if (sync.state === 'error') return `Sync failed: ${sync.error ?? 'unknown error'}.`
  if (sync.pending > 0) return waiting(sync.pending)
  if (!sync.lastSyncAt) return 'Synced.'
  return `Synced ${new Date(sync.lastSyncAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`
}
