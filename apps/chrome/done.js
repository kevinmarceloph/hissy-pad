// Runs on HissyPad's own pages only. The app says when the card of a captured line was
// closed in a capture window (CAPTURE_DONE in apps/web/src/capture/share.ts). In the popup's
// frame the popup hears this and closes itself; a window the extension opened may not
// close itself, so the worker is asked to.
window.addEventListener('hissypad:capture-done', () => {
  try { chrome.runtime.sendMessage({ type: 'capture-done' }) } catch { /* the extension was reloaded */ }
})

// The mark on the button of a page that is already in HissyPad (options.js turns it on,
// background.js draws it). The app is asked for the keys of the links the pads hold: the
// attribute for an app that starts after this, the event for one that is there already.
// What it says (apps/web/src/platform/extension.ts) goes to the worker as it is. Not at the
// site's address of before, whose copy of the pads may be an old one.
const LINKS_HERE = location.hostname !== 'hissypad.marcelo.ph'
function askForLinks() {
  document.documentElement.dataset.hissypadLinks = '1'
  window.dispatchEvent(new Event('hissypad:links-ask'))
}
if (LINKS_HERE) {
  window.addEventListener('hissypad:links', (e) => {
    if (typeof e.detail !== 'string') return
    try { chrome.runtime.sendMessage({ type: 'links', detail: e.detail }) } catch { /* the extension was reloaded */ }
  })
  try {
    chrome.storage.local.get('marks').then(({ marks }) => { if (marks === true) askForLinks() }).catch(() => {})
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.marks?.newValue === true) askForLinks()
    })
  } catch { /* the extension was reloaded */ }
}
