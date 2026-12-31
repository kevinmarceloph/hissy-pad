// The other windows of this device (state's peers.ts): how one page tells the others what
// it wrote. The Mac app's windows ask the shell, which hands the message to every other
// window (`peers` in main.swift, `window.hissypadPeer` here); a browser's tabs use a
// BroadcastChannel. In the Mac app every window but the first leaves the syncing to it.
import { configurePeers, postPeer, receivePeer, sharedHours, sharedLocal, type PeerMessage } from '@hissypad/state'
import type { LocalStore } from '@hissypad/core'
import type { HoursBackend } from '@hissypad/core/hours'
import { macAsk, macShell } from './os'

const CHANNEL = 'hissypad.peers'
type Peer = Window & { hissypadPeer?: (message: unknown) => void }

// Whether this window is one that leaves the syncing, the chimes and the first run to another.
export const isExtraWindow = (): boolean => macShell()?.windows === true && macShell()?.window === 'extra'

export function bindPeers(): void {
  const viaShell = macShell()?.windows === true
  let channel: BroadcastChannel | null = null
  if (viaShell) (window as Peer).hissypadPeer = receivePeer
  else if (typeof BroadcastChannel === 'function') {
    try {
      channel = new BroadcastChannel(CHANNEL)
      channel.onmessage = (e) => receivePeer(e.data)
    } catch { /* a browser that will not: each tab is on its own, as before */ }
  }
  configurePeers({
    post: (message: PeerMessage) => {
      if (viaShell) void macAsk({ type: 'peers', message })
      else channel?.postMessage(message)
    },
    follower: isExtraWindow(),
    reload: () => window.location.reload(),
  })
}

// The stores as the app is handed them: each write is said to the other windows. Emptying
// the device stops whichever window syncs first and has the others start again after.
export function shared<S extends LocalStore & { hours: HoursBackend; wipe(): Promise<void> }>(store: S): { local: LocalStore; hours: HoursBackend; wipe(): Promise<void> } {
  return {
    local: sharedLocal(store),
    hours: sharedHours(store.hours),
    wipe: async () => {
      postPeer({ kind: 'stop' })
      await store.wipe()
      postPeer({ kind: 'reload' })
    },
  }
}
