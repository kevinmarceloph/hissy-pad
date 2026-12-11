// Runs on HissyPad's own pages only. The app says when the card of a captured line was
// closed in a capture window (CAPTURE_DONE in apps/web/src/capture/share.ts); a window
// the extension opened may not close itself, so the extension is asked to.
window.addEventListener('hissypad:capture-done', () => {
  try { chrome.runtime.sendMessage({ type: 'capture-done' }) } catch { /* the extension was reloaded */ }
})
