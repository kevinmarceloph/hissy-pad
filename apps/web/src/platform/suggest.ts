// The day's own suggestions (packages/state/src/suggest.ts): with the device's setting on,
// the app asks Claude about the Inbox once a day, the first time it is open and in front,
// and says so in a toast. Nothing runs while the page is in the background, and nothing is
// asked without an account.
import { cmdSuggestDaily, loadSuggest, suggestOpen, usePad, useSyncPlan } from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { showToast } from '../app/toast'

// After the start: the first sync and Hours' day have had time to settle.
const START_MS = 20_000

export function bindSuggest(client: SupabaseClient | null): () => void {
  if (!client) return () => {}
  const loaded = loadSuggest()
  let busy = false
  const run = () => {
    if (busy || document.visibilityState !== 'visible' || usePad.getState().session === null) return
    busy = true
    void loaded.then(() => cmdSuggestDaily(client)).then((fresh) => {
      if (!fresh) return
      const n = suggestOpen()
      showToast(`Claude has ${n} ${n === 1 ? 'suggestion' : 'suggestions'} for your Inbox: Settings > ${useSyncPlan.getState().status?.chat ? 'Claude' : 'Suggestions'}…`)
    }).catch(() => {}).finally(() => { busy = false })
  }
  const timer = setTimeout(run, START_MS)
  document.addEventListener('visibilitychange', run)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', run)
  }
}
