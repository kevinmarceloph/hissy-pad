// Offline-first sync, per row, last write wins (PLAN.md, "Sync").
//
//   pull: everything whose server-side synced_at is past our cursor, merged by updated_at,
//         all of it at once
//   push: every dirty local row is upserted; the server keeps the newer updated_at
//   nudge: a realtime event, a reconnect, a tab focus, a local edit: all just call requestSync
//
// The engine owns no UI state. It reads and writes the LocalStore, asks the app for the
// rows it holds in memory, and hands back the remote rows that won.
import { sameRow, type NodeRow, type Rows } from '../types'
import type { Clock } from '../clock'
import type { LocalStore } from './store'

export interface PulledRow {
  row: NodeRow
  syncedAt: string // server timestamp; the pull cursor
}

export interface Remote {
  push(rows: readonly NodeRow[]): Promise<void>
  // Rows with synced_at > since, oldest first, at most `limit`.
  pull(since: string | null, limit: number): Promise<PulledRow[]>
  // Realtime: call `nudge` whenever the server says something changed. Returns unsubscribe.
  subscribe(nudge: () => void): () => void
}

export type SyncState = 'idle' | 'syncing' | 'error'

export interface SyncStatus {
  state: SyncState
  pending: number // dirty rows not yet on the server
  lastSyncAt: string | null
  error: string | null
}

export interface SyncEngineOptions {
  local: LocalStore
  remote: Remote
  clock: Clock
  getRows: () => Rows
  // Remote rows that beat the local copy (or were unknown locally). Already persisted.
  // Called once per pull, with all of them; the engine waits for it before it pushes.
  applyRemote: (rows: readonly NodeRow[]) => void | Promise<void>
  onStatus?: (status: SyncStatus) => void
  // Asked before every push. False: nothing is sent, and the rows wait as they are (an
  // account whose sync is not paid for still reads; the server would refuse its writes).
  mayPush?: () => boolean
  // How many rows the pull that is running has read so far, said after each page (a first
  // pull of a large account takes a while, and the apps say how far it is). Only for show.
  onPulled?: (rows: number) => void
  pageSize?: number
  debounceMs?: number
  intervalMs?: number
  // The cursor is moved back this much on every pull so a row committed slightly out of
  // order (synced_at stamped before a longer transaction ahead of it finished) is still
  // seen; duplicates are harmless because the merge compares updated_at.
  cursorSlackMs?: number
  // Timer seams (tests pass fakes). Defaults come from the host runtime.
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (handle: unknown) => void
}

// Core has no DOM or Node lib; every host has these two.
const host = globalThis as unknown as {
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

export interface SyncEngine {
  sync(): Promise<void>
  // Read every row of the account again, as a new PULL_EPOCH would have this device do, and
  // take the server's copy of whatever this device holds differently under the same stamp.
  // Nothing made here is lost: a row changed here since has a later stamp and is pushed.
  reread(): Promise<void>
  requestSync(): void
  start(): void
  stop(): void
  status(): SyncStatus
}

export const CURSOR_KEY = 'sync.cursor'

// Raised when devices may hold rows that differ from the server's without knowing it. A
// device that has not pulled under this number forgets its cursor once and reads every row
// again; the merge takes what is newer, or what a clean local row got wrong.
// 2: 2026-11-23. A build from before the `slot` column pulled rows that carried one, kept
// them without it and moved its cursor past them: the phone showed no hour on lines that
// had one on the web.
// 3: 2026-11-24. The `category` column, for the same reason.
// 4: 2026-11-24. The `doing` column (a line's middle state), again the same.
// 5: 2026-11-25. The `pinned` column (a line kept at the top of its pad), the same again.
// 6: 2026-11-25. The `count_hidden` column (a pad's tab without its count), the same again.
// 7: 2026-11-25. The `due` and `fresh` columns (Boomerang), the same again.
// 8: 2026-11-27. The `divider` column (a section divider), the same again.
// 9: 2026-11-27. The `repeat` and `origin` columns (recurring items), the same again.
// 10: 2026-11-29. `due` and `repeat` moved to the `out_until` and `repeat_rule` columns: a
// build from before reads neither, so it holds lines that are out as lines that are not.
// 11: 2026-12-01. The `cancelled` column (a line done as dropped), the same as 3-9.
// 12: 2026-12-01. The `trashed` column (a line deleted, not archived), the same again.
// 13: 2026-12-09. The `icon`, `color` and `hidden` columns (a pad carries its own look and
// can be left out of the list of pads), the same again.
// 14: 2026-12-09. The day and the rule moved again, to `later_until` and `repeat_plan`, with
// `later_rank` beside them (a reminder stays in its pad): the same as 10.
// 15: 2026-12-10. The `slot_rank` column (an hour and Today keep their own order), the same as 3-9.
// 16: 2026-12-23. The `checkbox` column (a bullet with a box to tick), the same again.
// 17: 2026-12-24. No column: the re-reads of 13 to 16 repaired nothing in a browser or the
// Mac app. A build that learned a column wrote every stored row back as dirty when it loaded
// (the store's loadPad), in the very sync that read everything again, and a dirty row of the
// server's stamp is left alone here: two Macs kept pads without the icons a script gave them
// on 2026-12-09. The load no longer marks those rows dirty, so this re-read is the first that
// can repair them.
// 18: 2026-12-27. The `pad_type` column (a pad is a Project, a List or a Habit), the same as 3-9.
// 19: 2026-12-27. The `home` column (a sub item's own pad), the same as 3-9.
// 20: 2026-12-31. The `listed` column (whether a row is shown in the lists of pads), the same as 3-9.
export const PULL_EPOCH = '20'
export const EPOCH_KEY = 'sync.epoch'

export function createSyncEngine(o: SyncEngineOptions): SyncEngine {
  const pageSize = o.pageSize ?? 500
  const debounceMs = o.debounceMs ?? 800
  const intervalMs = o.intervalMs ?? 60_000
  const slack = o.cursorSlackMs ?? 10_000
  const setT = o.setTimeout ?? ((fn, ms) => host.setTimeout(fn, ms))
  const clearT = o.clearTimeout ?? ((h) => host.clearTimeout(h))

  let status: SyncStatus = { state: 'idle', pending: 0, lastSyncAt: null, error: null }
  let running: Promise<void> | null = null
  let again = false
  let debounce: unknown = null
  let interval: unknown = null
  let stopped = true
  // Asked for by reread(): the next pull reads everything, as under a new epoch. Kept until
  // a pull has gone through, so one that fails is read whole again.
  let whole = false

  // A periodic sync as a safety net for a missed realtime event or a long sleep.
  function schedulePeriodic() {
    if (stopped) return
    interval = setT(() => {
      interval = null
      void sync().finally(schedulePeriodic)
    }, intervalMs)
  }
  let unsubscribe: (() => void) | null = null

  function emit(patch: Partial<SyncStatus>) {
    status = { ...status, ...patch }
    o.onStatus?.(status)
  }

  async function pushDirty(): Promise<void> {
    const dirtyIds = await o.local.dirtyIds()
    emit({ pending: dirtyIds.length })
    if (dirtyIds.length === 0 || o.mayPush?.() === false) return
    const all = new Map((await o.local.getAll()).map((r) => [r.id, r]))
    const rows = dirtyIds.map((id) => all.get(id)).filter((r): r is NodeRow => r !== undefined)
    const stamped = new Map(rows.map((r) => [r.id, r.updatedAt]))
    for (let i = 0; i < rows.length; i += pageSize) {
      await o.remote.push(rows.slice(i, i + pageSize))
    }
    // Only rows untouched during the push become clean; a keystroke mid-flight stays dirty.
    const after = new Map((await o.local.getAll()).map((r) => [r.id, r]))
    const clean = rows.filter((r) => after.get(r.id)?.updatedAt === stamped.get(r.id)).map((r) => r.id)
    await o.local.markClean(clean)
    emit({ pending: (await o.local.dirtyIds()).length })
  }

  async function pullNew(): Promise<void> {
    const asked = whole
    const repull = asked || (await o.local.getMeta(EPOCH_KEY)) !== PULL_EPOCH
    const stored = repull ? null : await o.local.getMeta(CURSOR_KEY)
    let since = stored === null ? null : new Date(Date.parse(stored) - slack).toISOString()
    let newest = stored
    // Every page is read before a single row is taken. A table that holds half of a pull is
    // not one the app may act on: a line is there before its pad, a pad before its lines,
    // and whatever tidies the table then (the fixed pads, the boomerangs) writes rows that
    // win everywhere (2026-11-29: a first sign-in on a phone folded the account's Today and
    // Later away between two pages). A pull that fails or is cut short leaves nothing behind
    // and starts over from the same cursor.
    const latest = new Map<string, NodeRow>()
    for (;;) {
      const page = await o.remote.pull(since, pageSize)
      for (const { row, syncedAt } of page) {
        latest.set(row.id, row)
        if (newest === null || syncedAt > newest) newest = syncedAt
      }
      if (page.length) o.onPulled?.(latest.size)
      if (page.length < pageSize) break
      since = page.at(-1)!.syncedAt
    }
    if (latest.size) {
      const mine = o.getRows()
      const dirty = new Set(await o.local.dirtyIds())
      const accepted: NodeRow[] = []
      for (const row of latest.values()) {
        o.clock.observe(row.updatedAt)
        const local = mine[row.id]
        // Remote wins when it is strictly newer. Equal timestamps are normally our own
        // echo, and then the two rows are the same. A clean local row with the same
        // timestamp that differs gives way: it claims to be the server's row, and the
        // server's is what the other devices have (a build that did not know a column
        // stored the row without it). A local row that is newer is dirty and will be
        // pushed on the next pass.
        const stale = local !== undefined && row.updatedAt === local.updatedAt && !dirty.has(row.id) && !sameRow(row, local)
        if (!local || row.updatedAt > local.updatedAt || stale) accepted.push(row)
      }
      if (accepted.length) {
        await o.local.upsertMany(accepted, { dirty: false })
        await o.applyRemote(accepted)
      }
    }
    if (newest !== null && newest !== stored) await o.local.setMeta(CURSOR_KEY, newest)
    if (repull) await o.local.setMeta(EPOCH_KEY, PULL_EPOCH)
    if (asked) whole = false
  }

  async function runOnce(): Promise<void> {
    emit({ state: 'syncing' })
    try {
      // Pull, then push. A device that signs in holds rows the account has never seen (the
      // welcome sample, with a Today and a Later of its own); pushed first, they reach the
      // other devices before this one has learned they are not wanted.
      await pullNew()
      await pushDirty()
      emit({ state: 'idle', lastSyncAt: new Date().toISOString(), error: null })
    } catch (e) {
      emit({ state: 'error', error: (e as Error).message, pending: (await o.local.dirtyIds().catch(() => [])).length })
    }
  }

  // One sync at a time; a request during a run schedules exactly one more.
  function sync(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        await runOnce()
      } while (again)
    })().finally(() => {
      running = null
    })
    return running
  }

  function requestSync() {
    if (debounce !== null) clearT(debounce)
    debounce = setT(() => {
      debounce = null
      void sync()
    }, debounceMs)
  }

  return {
    sync,
    reread() {
      whole = true
      return sync()
    },
    requestSync,
    start() {
      stopped = false
      unsubscribe?.()
      unsubscribe = o.remote.subscribe(() => requestSync())
      if (interval !== null) clearT(interval)
      schedulePeriodic()
      void sync()
    },
    stop() {
      stopped = true
      unsubscribe?.()
      unsubscribe = null
      if (debounce !== null) clearT(debounce)
      if (interval !== null) clearT(interval)
      debounce = interval = null
    },
    status: () => status,
  }
}
