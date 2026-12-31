import { bindSuggest } from './platform/suggest'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './app/App'
import { bindAuth, usePad, onPeer, postPeer, useThemeChoice, configureLocalStore, configureWipe, configureDevice, agentName, initLog, initPrefs, setClipboard, setClipboardReader, setImageSharer, setSamplePlain, setSampleTouch, setSyncTriggers, configureBuild, setUpdater, setCaretReader, setCursorMode } from '@hissypad/state'
import { configureChimes, configureHoursBackend } from '@hissypad/state/hours'
import { createIdbStore } from './platform/idb'
import { quietChimes, webChimes } from './platform/chimes'
import { bindPeers, isExtraWindow, shared } from './platform/peers'
import { supabase } from './platform/supabase'
import { copyText, readClipboard } from './platform/clipboard'
import { shareImage } from './platform/shareImage'
import { isMacApp, macAsk, macShell } from './platform/os'
import { webUpdater } from './platform/update'
import { bindMacCapture, bindMacLinks } from './platform/mac'
import { showToast } from './app/toast'
import { watchMove } from './platform/moved'
import { bindExtension } from './platform/extension'
import { setReportsOn, startReports } from './platform/report'
import { caretNow, watchCaret } from './pad/caretNow'
import { watchDialogs } from './pad/giveBack'
import { watchAreas } from './app/areas'
import { watchDialogKeys } from './app/dialogKeys'
import { readTheme } from './app/theme'
import './styles.css'

// First, so that what breaks while the app starts is heard of.
startReports()
initLog(
  {
    get: () => localStorage.getItem('hissypad.debug'),
    set: (v) => (v === null ? localStorage.removeItem('hissypad.debug') : localStorage.setItem('hissypad.debug', v)),
  },
  new URLSearchParams(location.search).get('debug'),
)
initPrefs({
  get: (k) => localStorage.getItem(k),
  set: (k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)),
})
// A first visit's welcome is worded for a finger where the pointer is one.
setSampleTouch(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
// The browser tests start from the welcome's plain lines (playwright.config.ts).
setSamplePlain(localStorage.getItem('hissypad.sample') === 'plain')
setClipboard(copyText)
setClipboardReader(readClipboard)
setCaretReader(caretNow)
watchCaret()
watchDialogs()
watchAreas()
watchDialogKeys()
// Normal mode: the keyboard has a cursor among the lines. It is drawn once a key is pressed
// and put away again by a touch, so a phone's browser never shows it.
setCursorMode(true)
window.addEventListener('keydown', () => document.documentElement.classList.add('has-keys'), true)
window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.documentElement.classList.remove('has-keys') }, true)
setImageSharer(shareImage)
setSyncTriggers((kick) => {
  window.addEventListener('online', kick)
  window.addEventListener('focus', kick)
  const onVis = () => {
    if (document.visibilityState === 'visible') kick()
  }
  document.addEventListener('visibilitychange', onVis)
  return () => {
    window.removeEventListener('online', kick)
    window.removeEventListener('focus', kick)
    document.removeEventListener('visibilitychange', onVis)
  }
})
// The other windows of this device (the Mac app's windows, a browser's tabs) are told what
// this one writes, and this one takes what they say (platform/peers.ts).
bindPeers()
const idb = shared(createIdbStore())
configureLocalStore(idb.local)
configureWipe(idb.wipe)
// This device in Settings > Devices, and what it does when it is signed out from another:
// lets go of its session, is emptied (the wipe above) and starts again on an empty pad. A
// browser goes to a path, so it is not taken for a first visit and shown the lander.
configureDevice({
  name: () => (isMacApp() ? 'HissyPad for Mac' : agentName(navigator.userAgent)),
  signOut: async () => { await supabase?.auth.signOut({ scope: 'local' }) },
  restart: () => window.location.replace(isMacApp() ? window.location.pathname : '/pad'),
})
configureHoursBackend(idb.hours)
// One window rings: the Mac app's first.
configureChimes(isExtraWindow() ? quietChimes : webChimes)
// Which build this is and how it gets a newer one, for what the server requires (floor.ts).
configureBuild({ platform: isMacApp() ? 'mac' : 'web', native: macShell()?.version ?? null })
setUpdater(webUpdater)
// A sign-in's way back carries its tokens in the address: nothing is drawn while they are read.
bindAuth(supabase, /[#&?](access_token|code)=/.test(location.hash + location.search))
// The day's own suggestions, when this device's setting is on (platform/suggest.ts).
bindSuggest(supabase)
// The theme is the device's: picked in one window, it is drawn in the others.
let themeTold = false
useThemeChoice.subscribe(() => { if (!themeTold) postPeer({ kind: 'theme' }) })
onPeer((m) => {
  if (m.kind !== 'theme') return
  themeTold = true
  try { readTheme() } finally { themeTold = false }
})
// Crash reports go only from a device that is signed in.
setReportsOn(usePad.getState().session !== null)
usePad.subscribe((st, was) => { if (st.session !== was.session) setReportsOn(st.session !== null) })
// The Mac app serves the page from its own folder and keeps it current itself.
if (isMacApp()) {
  bindMacLinks(supabase, showToast)
  bindMacCapture(import.meta.env.VITE_SUPABASE_URL as string | undefined)
  // The shell opens its other windows once this one has its rows (a first run's welcome is
  // made once, by the first window).
  const up = usePad.subscribe((st) => {
    if (st.load !== 'ready') return
    up()
    void macAsk({ type: 'ready' })
  })
}
else {
  registerSW({ immediate: true })
  // At the address of before: on to hissypad.com once nothing would be left behind here.
  watchMove(supabase, showToast)
  // The Chrome extension's list of the links the pads hold, when it asks for one.
  bindExtension()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
