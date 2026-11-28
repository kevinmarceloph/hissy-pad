// HissyPad in the share sheet (PLAN.md, "Capture").
//
// Android: sharing text or a link to HissyPad opens the app with it (the expo-sharing
// plugin in app.json adds the intent filter). It is sent to the capture function, or added
// here when that cannot be done (cmdCapture), and a toast says which.
//
// iPhone: the share extension (targets/share) sends on its own, without opening the app,
// so it needs a way to sign in that is not the app's session: a capture token, which can
// add lines and nothing else. The app makes one for the signed-in account and leaves it in
// the shared storage:
//   capture.token    {url, token, user} as JSON (written here; the extension reads it, and
//                    removes it when the server refuses it)
//   capture.install  a name for this install, so its token can be found and revoked
// What the extension could not send it queues like Siri does (widget.actions), and the app
// adds it when it is next in front.
import { useEffect } from 'react'
import { AppState, Platform, ToastAndroid } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { ExtensionStorage } from '@bacons/apple-targets'
import { captureSaid, cmdCapture, log, sharedFrom, shareTokenDue, usePad } from '@hissypad/state'
import { supabase } from './supabase'

type Sharing = typeof import('expo-sharing')

const APP_GROUP = 'group.ph.marcelo.hissypad'
const TOKEN_KEY = 'capture.token'
const INSTALL_KEY = 'capture.install'
const RETRY_MS = 60_000

// A build from before expo-sharing was added has no native module for it: nothing is
// taken from the share sheet there (see chimes.ts for the same care).
let loaded: Sharing | null | undefined
function sharing(): Sharing | null {
  if (loaded !== undefined) return loaded
  loaded = null
  if (!requireOptionalNativeModule('ExpoSharing')) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('expo-sharing') as Sharing
  } catch {
    loaded = null
  }
  return loaded
}

let taking = false
async function takeShared() {
  const S = sharing()
  if (!S || taking) return
  taking = true
  try {
    const payloads = S.getSharedPayloads()
    if (payloads.length === 0) return
    // Cleared before the wait, so coming back to the front does not send it twice.
    S.clearSharedPayloads()
    const shared = sharedFrom(payloads)
    const outcome = shared ? await cmdCapture(shared, { url: process.env.EXPO_PUBLIC_SUPABASE_URL }) : 'nothing'
    log('capture:share', { outcome })
    ToastAndroid.show(captureSaid(outcome), ToastAndroid.SHORT)
  } catch (e) {
    log('capture:share', { error: (e as Error).message })
  } finally {
    taking = false
  }
}

// expo-sharing announces a share by opening hissypad://expo-sharing…: that is no sign-in
// link and no widget link, so the app's link handler asks here first. True when it was one.
export function handleShareUrl(url: string): boolean {
  if (!/^[a-z][a-z0-9+.-]*:\/\/expo-sharing/i.test(url)) return false
  if (ready) void takeShared()
  return true
}

let ready = false

// Mount once, after the pad has loaded.
export function useShareIntake(loaded: boolean) {
  useEffect(() => {
    if (!loaded || Platform.OS !== 'android') return
    ready = true
    void takeShared()
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') void takeShared() })
    return () => app.remove()
  }, [loaded])
}

const storage = Platform.OS === 'ios' ? new ExtensionStorage(APP_GROUP) : null
let minting = false
let lastTry = 0

function label(): string {
  let install = storage?.get(INSTALL_KEY) ?? null
  if (!install) {
    install = Math.random().toString(36).slice(2, 10)
    storage?.set(INSTALL_KEY, install)
  }
  return `iPhone share sheet ${install}`
}

async function revokeMine(): Promise<void> {
  if (!supabase) return
  const { data } = await supabase.from('capture_tokens').select('id').eq('label', label()).is('revoked_at', null)
  for (const row of (data ?? []) as { id: string }[]) await supabase.rpc('revoke_capture_token', { token_id: row.id })
}

// Give the share extension a capture token for the signed-in account when it has none, and
// take away one that is another account's. Called when the app comes to the front and
// every few seconds while it is there (useWidgetBridge); a try that failed waits a minute.
export async function syncShareToken() {
  if (!storage || minting) return
  const session = usePad.getState().session
  let stored: string | null = null
  try {
    stored = storage.get(TOKEN_KEY)
  } catch {
    return // no shared storage on this build
  }
  const due = shareTokenDue(stored, session?.user.id ?? null)
  if (due === 'keep') return
  if (due === 'clear') return storage.remove(TOKEN_KEY)
  if (!supabase || !session || Date.now() - lastTry < RETRY_MS) return
  minting = true
  lastTry = Date.now()
  try {
    await revokeMine() // the one a refused or replaced token left behind
    const { data, error } = await supabase.rpc('create_capture_token', { label: label() })
    log('capture:token', { ok: typeof data === 'string', error: error?.message })
    // Still the same account after the wait?
    if (typeof data !== 'string' || usePad.getState().session?.user.id !== session.user.id) return
    storage.set(TOKEN_KEY, JSON.stringify({ url: process.env.EXPO_PUBLIC_SUPABASE_URL, token: data, user: session.user.id }))
  } catch (e) {
    log('capture:token', { ok: false, error: (e as Error).message })
  } finally {
    minting = false
  }
}

// Signing out: the extension forgets the account at once, and the token is revoked while
// there is still a session to revoke it with. Never waits more than a few seconds.
export async function clearShareToken(): Promise<void> {
  if (!storage) return
  try {
    storage.remove(TOKEN_KEY)
  } catch {
    return
  }
  lastTry = 0
  await Promise.race([revokeMine().catch(() => undefined), new Promise((done) => setTimeout(done, 3000))])
}
