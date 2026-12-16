// Old builds leave new data alone, the apps' side (PLAN.md, "Old builds leave new data
// alone"; core's version.ts has the rules). Before a session's first sync, and whenever the
// app wakes, the device asks the server what it requires of a build (sync_floor()). A build
// below that syncs nothing and draws one screen in place of everything (`block` here, each
// app's UpdateNeeded): it would read the account's rows wrongly and write that back. What
// was typed on the device stays, and is sent once the build is current.
//
// Two ways a build is too old. Its bundle is ('data'): the platform's updater is asked for a
// newer one, and the screen is only there until it comes. The app around the bundle is
// ('native'): nothing but a new build installed by hand ends that.
import type { SupabaseClient } from '@supabase/supabase-js'
import { create } from 'zustand'
import { blockFor, readFloor, type Block, type ClientBuild, type Floor } from '@hissypad/core'
import { getLocalStore } from './store'
import { log } from './log'

// What this device last heard, kept so that a build that was told it is too old stays shut
// with no network.
export const FLOOR_KEY = 'floor'

let build: ClientBuild = { platform: 'web', native: null }
export function configureBuild(b: ClientBuild) {
  build = b
}
export const clientBuild = (): ClientBuild => build

// The platform's way to a newer bundle (expo-updates on the phone, the service worker on
// the web). Answers true when one is on its way in and the app is about to start again.
// `must`: this build may not go on, so nothing is waited for (a line being typed, the
// seconds since the app started).
export type Updater = (o: { must: boolean }) => Promise<boolean>
let updater: Updater = async () => false
export function setUpdater(u: Updater) {
  updater = u
  booted = null
}

export const useGate = create<{ block: Block | null; updating: boolean }>(() => ({ block: null, updating: false }))
export const blocked = (): boolean => useGate.getState().block !== null

const within = <T>(p: Promise<T>, ms: number, otherwise: T): Promise<T> =>
  new Promise((resolve) => {
    const t = setTimeout(() => resolve(otherwise), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, () => { clearTimeout(t); resolve(otherwise) })
  })

type Client = Pick<SupabaseClient, 'rpc'>

// Null when it could not be read (offline, a server from before the function).
export async function syncFloor(client: Client): Promise<Floor | null> {
  try {
    const { data, error } = await client.rpc('sync_floor')
    return error ? null : readFloor(data)
  } catch {
    return null
  }
}

async function kept(): Promise<Floor | null> {
  try {
    const raw = await getLocalStore().getMeta(FLOOR_KEY)
    return raw ? readFloor(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

// The floor as the server says it now, or as it last said it, and whether this build is
// under it. A floor that was never read holds nobody back: the app is offline-first.
export const FLOOR_WAIT = 5000
export async function checkFloor(client: Client, wait = FLOOR_WAIT): Promise<Block | null> {
  const read = await within(syncFloor(client), wait, null)
  if (read) await getLocalStore().setMeta(FLOOR_KEY, JSON.stringify({ data: read.data, ...read.native })).catch(() => {})
  const block = blockFor(read ?? (await kept()), build)
  const was = useGate.getState().block
  if (block?.why !== was?.why || (block?.why === 'native' && was?.why === 'native' && block.needs !== was.needs)) {
    log('floor', { block: block?.why ?? null })
    useGate.setState({ block })
  }
  return block
}

export function clearBlock() {
  useGate.setState({ block: null, updating: false })
}

// Once per run of the app, before its first sync: a newer bundle is looked for, for a few
// seconds at most (Kevin, 2026-12-15: "checking for app updates on boot first before any
// sync"). True: one is coming in, and the app starts again with it.
export const BOOT_WAIT = 4000
let booted: Promise<boolean> | null = null
export function bootUpdate(wait = BOOT_WAIT): Promise<boolean> {
  return (booted ??= within(updater({ must: false }), wait, false))
}

// A build that may not go on asks for a newer bundle. The screen says so while it does.
export async function bringUpdate(): Promise<boolean> {
  if (useGate.getState().updating) return false
  useGate.setState({ updating: true })
  const coming = await updater({ must: true }).catch(() => false)
  if (!coming) useGate.setState({ updating: false })
  return coming
}
