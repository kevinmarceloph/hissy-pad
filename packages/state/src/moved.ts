// The site moved to another address (core/site.ts), and a browser's storage does not follow
// it: what this device holds stays at the old one. So a page at the old address only sends
// its visitor on when nothing would be left behind.
import type { NodeRow, SyncStatus } from '@hissypad/core'

// Whether a device that is signed out holds nothing of its own: no live line but the welcome
// sample's, as it was written. `seedRaw` is what SEED_KEY holds (the sample's rows and their
// stamps; empty once the sample was dealt with).
export function onlySample(all: Record<string, NodeRow>, seedRaw: string | null): boolean {
  let seed: Record<string, string> = {}
  try {
    if (seedRaw) seed = JSON.parse(seedRaw) as Record<string, string>
  } catch { /* no sample known */ }
  return Object.values(all).every((r) => r.deletedAt !== null || seed[r.id] === r.updatedAt)
}

export type MoveAnswer = 'go' | 'wait' | 'sign-in'

// What a page at the old address does. Signed in: go once the server has every change
// (it has synced, and nothing waits). Signed out: go if there is nothing to carry, else
// ask for a sign-in here first, so the lines are in the account when the new address opens.
export function moveAnswer(o: { signedIn: boolean; sync: SyncStatus | null; all: Record<string, NodeRow>; seedRaw: string | null }): MoveAnswer {
  if (o.signedIn) return o.sync && o.sync.state === 'idle' && o.sync.pending === 0 && o.sync.lastSyncAt !== null ? 'go' : 'wait'
  return onlySample(o.all, o.seedRaw) ? 'go' : 'sign-in'
}

export const MOVED_NOTE = 'HissyPad has moved to hissypad.com. Sign in here first, so the lines in this browser go with you.'
