// Delete my account (Going public, 2026-12-08). The server does the deleting: the
// delete_my_account() function removes the auth user, and every table of theirs goes with it
// (supabase/migrations/20261208010000_delete_my_account.sql). Then this device lets go of
// the session and empties what it keeps, so nothing is pushed again to a new account made
// with the same email. The app reloads after, on an empty pad.
import type { SupabaseClient } from '@supabase/supabase-js'
import { log } from './log'
import { cancelSubscription } from './billing'

let wipeLocal: (() => Promise<void>) | null = null
// The platform's store, emptied (createIdbStore's and createSqliteStore's `wipe`).
export function configureWipe(fn: (() => Promise<void>) | null) {
  wipeLocal = fn
}
// The same, for a device that was signed out from another (devices.ts).
export const emptyDevice = (): Promise<void> => wipeLocal?.() ?? Promise.resolve()

// What has to be typed to confirm: the dialog's button stays off until it is.
export const DELETE_CONFIRM = 'delete'
export const deleteConfirmed = (typed: string) => typed.trim().toLowerCase() === DELETE_CONFIRM

export const CANCEL_FAILED = 'Your subscription could not be cancelled, so nothing was deleted. Try again, or cancel it under Settings > Sync > Manage first.'

export type DeleteOutcome = { ok: true } | { ok: false; error: string }

// `signOut` is the app's own (the phone's also drops the watch's and the share sheet's
// tokens). A sign-out that fails, the user being gone, is not a failure here.
export async function cmdDeleteAccount(client: SupabaseClient | null, signOut: () => Promise<unknown>): Promise<DeleteOutcome> {
  if (!client) return { ok: false, error: 'This build has no server to delete an account from.' }
  // A subscription is cancelled at Paddle first (2026-12-15): the row that knows it goes
  // with the account. If that cannot be done nothing is deleted.
  const cancelled = await cancelSubscription(client)
  if (cancelled === 'failed') {
    log('account:cancel-failed')
    return { ok: false, error: CANCEL_FAILED }
  }
  const { error } = await client.rpc('delete_my_account')
  if (error) {
    log('account:delete-failed', { error: error.message })
    return { ok: false, error: error.message }
  }
  log('account:deleted')
  try {
    await signOut()
  } catch {
    await client.auth.signOut({ scope: 'local' }).catch(() => {})
  }
  await wipeLocal?.()
  return { ok: true }
}
