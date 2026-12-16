// The site moved to hissypad.com (core/site.ts) and the old address still serves this build.
// A page opened there goes on to the same page of the new one. A browser keeps what it
// stores per address, so the app itself only goes when nothing would be left behind
// (moveAnswer in state/moved.ts); the pages that hold nothing go at once.
import type { SupabaseClient } from '@supabase/supabase-js'
import { movedUrl } from '@hissypad/core'
import { getLocalStore, MOVED_NOTE, moveAnswer, SEED_KEY, usePad } from '@hissypad/state'

// For the capture and sign-in pages, first thing: true when the page is on its way out.
export function leaveIfMoved(): boolean {
  const to = movedUrl(location.href)
  if (!to) return false
  location.replace(to)
  return true
}

// For the app: asked again whenever the rows, the session or the sync status change.
export function watchMove(client: SupabaseClient | null, say: (text: string) => void) {
  if (!movedUrl(location.href)) return
  let gone = false
  let said = false
  let busy = false
  const check = async () => {
    const s = usePad.getState()
    if (gone || busy || s.load !== 'ready' || !navigator.onLine) return
    busy = true
    try {
      // Waits for a sign-in's way back in the address to be read, so the answer is not "signed out" too early.
      const session = client ? (await client.auth.getSession()).data.session : null
      const seedRaw = session ? null : await getLocalStore().getMeta(SEED_KEY).catch(() => '')
      const now = usePad.getState()
      const answer = moveAnswer({ signedIn: session !== null, sync: now.sync, all: now.all, seedRaw })
      if (answer === 'go') {
        // The address as it is now: the sign-in's tokens are gone from it by this point.
        const to = movedUrl(location.href)
        if (to) {
          gone = true
          location.replace(to)
        }
      } else if (answer === 'sign-in' && !said) {
        said = true
        say(MOVED_NOTE)
      }
    } finally {
      busy = false
    }
  }
  usePad.subscribe((s, was) => {
    if (s.load !== was.load || s.sync !== was.sync || s.session !== was.session) void check()
  })
  window.addEventListener('online', () => void check())
  void check()
}
