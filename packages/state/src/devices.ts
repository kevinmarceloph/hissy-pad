// Settings > Devices…, on the web and the phone (PLAN.md, "Devices"): where the account is
// signed in, and a way to sign any of them out from here, which also empties it. A device
// is one of the auth server's sessions; the server side is the devices migration
// (my_devices(), sign_out_device(), name_device(), session_revoked()).
//
// A device that was signed out from another learns of it by asking (when a session starts,
// when the app wakes, when a sync fails, and when it finds itself signed out), and then
// lets go of its session, empties what it keeps and starts again: `leaveDevice`. Until it
// has asked, the server turns its token away, so it reads and writes nothing meanwhile.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getLocalStore } from './store'
import { emptyDevice } from './account'
import { log } from './log'

type Client = Pick<SupabaseClient, 'rpc'>

export interface Device {
  id: string
  name: string // what the list calls it: the name the person gave it, else its own
  label: string | null // the name the person gave it
  own: string // what its app calls it, or what signed in
  ip: string | null // where it last asked from
  signedIn: number | null // ms
  seen: number | null // ms: when it last got a new token, so within the hour
  here: boolean // the device that asked
}

// What a browser or an app said it was when it signed in, in a few words: "Chrome on Mac".
// The web names itself with it, and a session that never named itself (a build from before,
// the watch, Siri) is listed by it.
export function agentName(agent: string): string {
  const a = agent || ''
  const os = /iPhone|iPod/.test(a) ? 'iPhone'
    : /iPad/.test(a) ? 'iPad'
    : /Android/.test(a) ? 'Android'
    : /CrOS/.test(a) ? 'Chromebook'
    : /Windows/.test(a) ? 'Windows'
    : /Macintosh|Mac OS X/.test(a) ? 'Mac'
    : /Linux|X11/.test(a) ? 'Linux'
    : ''
  const browser = /Edg(e|A|iOS)?\//.test(a) ? 'Edge'
    : /OPR\/|Opera/.test(a) ? 'Opera'
    : /Firefox\/|FxiOS\//.test(a) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(a) ? 'Chrome'
    : /Safari\//.test(a) ? 'Safari'
    : ''
  if (browser && os) return `${browser} on ${os}`
  if (browser || os) return browser || os
  // No browser: one of the apps, which say the system's network library.
  if (/CFNetwork|Darwin/.test(a)) return 'An Apple device'
  if (/okhttp|Dalvik/i.test(a)) return 'An Android device'
  return 'A device'
}

const ms = (v: unknown): number | null => {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}

// my_devices()'s answer, read with nothing taken on trust. Null for what is no answer.
export function readDevices(data: unknown): Device[] | null {
  const list = (data as { devices?: unknown } | null)?.devices
  if (!Array.isArray(list)) return null
  const out: Device[] = []
  for (const d of list as Record<string, unknown>[]) {
    if (!d || typeof d.id !== 'string') continue
    const named = typeof d.name === 'string' ? d.name.trim() : ''
    const own = named || agentName(typeof d.agent === 'string' ? d.agent : '')
    const label = typeof d.label === 'string' && d.label.trim() ? d.label.trim() : null
    out.push({
      id: d.id,
      name: label ?? own,
      label,
      own,
      ip: typeof d.ip === 'string' && d.ip.trim() ? d.ip.trim() : null,
      signedIn: ms(d.signed_in),
      seen: ms(d.seen),
      here: d.here === true,
    })
  }
  return out
}

// Null when the list could not be read (offline, a server from before the migration).
export async function myDevices(client: Client | null): Promise<Device[] | null> {
  if (!client) return null
  try {
    const { data, error } = await client.rpc('my_devices')
    return error ? null : readDevices(data)
  } catch {
    return null
  }
}

// 'gone': it was signed out already. The device itself is emptied when it next asks.
export type SignedOut = 'done' | 'gone' | 'failed'
export async function signOutDevice(client: Client | null, id: string): Promise<SignedOut> {
  if (!client) return 'failed'
  try {
    const { data, error } = await client.rpc('sign_out_device', { device: id })
    if (error) return 'failed'
    log('device:sign-out', { ok: data === true })
    return data === true ? 'done' : 'gone'
  } catch {
    return 'failed'
  }
}

// "today", "yesterday", "12 Dec", "12 Dec 2025": a day is as near as the server knows.
export function deviceDay(at: number | null, now = Date.now()): string {
  if (at === null) return ''
  const day = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }
  const days = Math.round((day(now) - day(at)) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  const d = new Date(at)
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })}${year}`
}

// How long ago, as the list says it: "just now", "5 minutes ago", "3 hours ago", "yesterday",
// "4 days ago", and past a week the day itself. The server knows a device's last new token,
// which it gets about once an hour while it is in use.
export function deviceAgo(at: number | null, now = Date.now()): string {
  if (at === null) return ''
  const mins = Math.floor((now - at) / 60_000)
  if (mins < 2) return 'just now'
  if (mins < 60) return `${mins} minutes ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return deviceDay(at, now)
}

// When a device was last active: "Active now" for this one, "Last active 3 hours ago".
export function deviceActive(d: Device, now = Date.now()): string {
  if (d.here) return 'Active now'
  return d.seen === null ? '' : `Last active ${deviceAgo(d.seen, now)}`
}

// The quiet line under it: when it signed in, then its address.
export function deviceDetail(d: Device, now = Date.now()): string {
  return [d.signedIn === null ? '' : `Signed in ${deviceDay(d.signedIn, now)}`, deviceWhere(d)].filter(Boolean).join(' · ')
}

// The two in one line, for where there is only one.
export function deviceSays(d: Device, now = Date.now()): string {
  const parts = [deviceActive(d, now)].filter(Boolean)
  if (d.signedIn !== null) parts.push(`${parts.length ? 'signed in' : 'Signed in'} ${deviceDay(d.signedIn, now)}`)
  return parts.join(', ')
}

// The list in its two groups: this device, then the others.
export function deviceGroups(list: Device[]): { title: string; devices: Device[] }[] {
  return [
    { title: 'This device', devices: list.filter((d) => d.here) },
    { title: 'Other devices', devices: list.filter((d) => !d.here) },
  ].filter((g) => g.devices.length > 0)
}

// Where a device last asked from: its IP address, '' when it is not known. No place is
// worked out from it (Kevin, 2026-12-31: no location).
export function deviceWhere(d: Device): string {
  return d.ip ?? ''
}

// The person names a device; nothing typed takes the name off, back to the device's own.
export const DEVICE_NAME_MAX = 80
export type Renamed = 'done' | 'gone' | 'failed'
export async function renameDevice(client: Client | null, id: string, label: string): Promise<Renamed> {
  if (!client) return 'failed'
  try {
    const { data, error } = await client.rpc('rename_device', { device: id, label: label.trim().slice(0, DEVICE_NAME_MAX) })
    if (error) return 'failed'
    return data === true ? 'done' : 'gone'
  } catch {
    return 'failed'
  }
}
export const RENAME_FAILED = 'Could not rename it. Are you online?'

// What the list says over itself, and what a sign-out asks first.
export const DEVICES_SAY = 'Everywhere this account is signed in. Signing a device out also empties it: your lines stay in your account and on your other devices.'
export const signOutAsks = (d: Device): string =>
  d.here
    ? 'Sign out here and empty this device? Changes that have not synced yet are lost.'
    : `Sign out ${d.name} and empty it? Changes it has not synced yet are lost.`
export function signedOutSaid(how: SignedOut, d: Device): string {
  if (how === 'failed') return 'Could not sign it out. Are you online?'
  return `${d.name} is signed out. It is emptied the next time it is opened.`
}
// What a device says once, after it was signed out from another and emptied.
export const LEFT_SAYS = 'This device was signed out from another device, and emptied. Your lines are still in your account: sign in to get them back.'

// ---- this device ----------------------------------------------------------------------

// The platform's part: what this device calls itself, its own sign-out (this device only;
// the phone's also drops the watch's and the share sheet's sign-ins) and a start from
// nothing (a reload).
export interface DevicePlatform {
  name(): string
  signOut(): Promise<unknown>
  restart(): void
}
let platform: DevicePlatform | null = null
export function configureDevice(p: DevicePlatform | null) {
  platform = p
}

// The id of the session this device last had, kept so it can ask what became of it once it
// has no token. '' once it has been asked about and was not signed out from elsewhere.
export const DEVICE_KEY = 'device.session'
// Set after a device was emptied from elsewhere, so the app that starts again can say why.
export const LEFT_KEY = 'device.left'

// The session gets its name, and this device the session's id.
export async function nameDevice(client: Client): Promise<void> {
  if (!platform) return
  try {
    const { data, error } = await client.rpc('name_device', { name: platform.name().slice(0, 80) })
    if (!error && typeof data === 'string') await getLocalStore().setMeta(DEVICE_KEY, data)
  } catch { /* a server from before the migration: nothing is named */ }
}

// Whether this device was signed out from another. Signed in, the server reads the session
// off the token; signed out, it is asked by the id that was kept. False for whatever is no
// plain yes: nothing is emptied on a doubt.
export async function deviceRevoked(client: Client, signedIn: boolean): Promise<boolean> {
  try {
    if (signedIn) {
      const { data, error } = await client.rpc('session_revoked')
      return !error && data === true
    }
    const local = getLocalStore()
    const kept = await local.getMeta(DEVICE_KEY)
    if (!kept) return false
    const { data, error } = await client.rpc('session_revoked', { device: kept })
    if (error) return false
    // An ordinary sign-out: the session is over and nothing more is asked of it.
    if (data === false) await local.setMeta(DEVICE_KEY, '')
    return data === true
  } catch {
    return false
  }
}

// Lets go of the session, empties what the device keeps and starts the app again. `note`:
// it was signed out from elsewhere, so the app says so when it is next up. The caller has
// stopped the sync engines.
let leaving = false
export async function leaveDevice(note: boolean): Promise<void> {
  if (leaving || !platform) return
  leaving = true
  log('device:leave', { note })
  try {
    await platform.signOut().catch(() => {})
    await emptyDevice()
    if (note) await getLocalStore().setMeta(LEFT_KEY, '1').catch(() => {})
  } finally {
    leaving = false
  }
  platform.restart()
}

// Whether this device was just emptied from elsewhere: true once, then forgotten.
export async function takeLeftNote(): Promise<boolean> {
  try {
    const local = getLocalStore()
    if ((await local.getMeta(LEFT_KEY)) !== '1') return false
    await local.setMeta(LEFT_KEY, '')
    return true
  } catch {
    return false
  }
}
